const fs = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");
const ExcelJS = require("exceljs");
const db = require("../config/database");
const { collectRecursiveSubordinates, getScopedEmployees, parseAndValidatePeriod } = require("../services/rbacScopeService");
const { catatAudit } = require("../services/auditService");

const LOGO_UNAND_PATH = path.resolve(__dirname, "..", "..", "image", "Logo_Unand_PTNBH.png");
const LOGO_FTI_PATH = path.resolve(__dirname, "..", "..", "image", "logo fti.jpg");

const ALLOWED_SCOPES_BY_ROLE = {
    dekan: ["fakultas", "unit", "pribadi"],
    kepalaKantor: ["unit", "seksi", "pribadi"],
    kasi: ["seksi", "pribadi"],
    tendik: ["pribadi"],
    dosen: ["pribadi"],
};

function normalizeLogbookStatus(status) {
    const s = String(status || "").toLowerCase();
    if (s === "draf" || s === "draft") return "Draft";
    if (s === "diajukan" || s === "direview") return "Diajukan";
    if (s === "perlu_revisi" || s === "dikembalikan" || s === "perlu perbaikan") return "Perlu Perbaikan";
    if (s === "divalidasi" || s === "tervalidasi") return "Tervalidasi";
    return "Draft";
}

function buildInClause(ids) {
    if (!ids.length) return { clause: "(0)", params: [] };
    return { clause: `(${ids.map(() => "?").join(",")})`, params: ids };
}

function formatDateTimeId(val) {
    if (!val) return "-";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    });
}

function formatTanggalFormalId(val) {
    const d = val ? new Date(val) : new Date();
    if (Number.isNaN(d.getTime())) return "-";
    return d.toLocaleDateString("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "numeric",
        month: "long",
        year: "numeric",
    });
}

const reportDateFormatter = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
});

function formatReportDate(value) {
    if (!value) return "-";
    if (typeof value === "string") return value.slice(0, 10);
    return reportDateFormatter.format(value);
}

function reportUnits(employees) {
    return Array.from(new Map(employees.filter((e) => e.kode_unit !== "fakultas_fti").map((e) => [
        e.id_unit, { id_unit: e.id_unit, nama_unit: e.nama_unit },
    ])).values());
}

function reportSections(actor, employees) {
    if (actor.roleKey !== "kepalaKantor") return [];
    return employees.filter((employee) => employee.nama_role === "Kasi").map((chief) => ({
        id_seksi: chief.id_pengguna,
        label: chief.nama_jabatan,
        nama_kasi: chief.nama,
        pegawai: [chief.id_pengguna, ...collectRecursiveSubordinates(employees, chief.id_pengguna).map((e) => e.id_pengguna)],
    }));
}

function optionalId(value) {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string" && typeof value !== "number") return NaN;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : NaN;
}

function isCalendarDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * GET /api/laporan/opsi
 * Mengembalikan pilihan lingkup, unit, dan pegawai sesuai RBAC aktor.
 */
async function getOpsiLaporan(req, res) {
    try {
        const actor = req.user;
        const allowedScopes = ALLOWED_SCOPES_BY_ROLE[actor.roleKey] || ["pribadi"];
        const scopedEmployees = await getScopedEmployees(actor, { includeSelf: true });

        const scopeLabels = {
            fakultas: "Seluruh Fakultas (FTI UNAND)",
            unit: actor.roleKey === "dekan" ? "Satu Unit Kerja" : `Lingkup Unit / Bawahan (${actor.nama_unit})`,
            seksi: actor.roleKey === "kepalaKantor" ? "Satu Seksi" : `Lingkup Seksi (${actor.nama_jabatan})`,
            pribadi: `Data Pribadi (${actor.nama})`,
        };

        return res.json({
            roleKey: actor.roleKey,
            lingkupOptions: allowedScopes.map((kode) => ({
                value: kode,
                label: scopeLabels[kode] || kode,
            })),
            units: reportUnits(scopedEmployees),
            sections: reportSections(actor, scopedEmployees),
            pegawai: scopedEmployees.map((e) => ({
                id_pengguna: e.id_pengguna,
                id_unit: e.id_unit,
                nama: e.nama,
                nama_jabatan: e.nama_jabatan,
                nama_unit: e.nama_unit,
            })),
        });
    } catch (error) {
        console.error("[laporanController] Gagal memuat opsi laporan:", error);
        return res.status(500).json({ message: "Gagal memuat opsi laporan." });
    }
}

/**
 * POST /api/laporan/unduh
 * Body: { periode, startDate, endDate, lingkup, id_unit, id_seksi, id_pegawai, format: 'pdf' | 'xlsx' }
 */
async function unduhLaporan(req, res) {
    const body = req.body || {};
    const actor = req.user;
    const format = String(body.format || "pdf").toLowerCase();
    const requestedScope = String(body.lingkup || "").trim().toLowerCase();
    const requestedUnitId = optionalId(body.id_unit);
    const requestedEmployeeId = optionalId(body.id_pegawai);
    const requestedSectionId = optionalId(body.id_seksi);

    if (!["pdf", "xlsx"].includes(format)) {
        return res.status(400).json({ message: "Format laporan harus 'pdf' atau 'xlsx'." });
    }
    if ([requestedUnitId, requestedEmployeeId, requestedSectionId].some(Number.isNaN)) {
        return res.status(400).json({ message: "Pilihan unit, seksi, atau pegawai tidak valid." });
    }

    // Validasi ketat lingkup RBAC (cegah manipulasi parameter)
    const allowedScopes = ALLOWED_SCOPES_BY_ROLE[actor.roleKey] || ["pribadi"];
    const effectiveScope = requestedScope || allowedScopes[0];
    if (!allowedScopes.includes(effectiveScope)) {
        return res.status(403).json({
            message: `Akses ditolak. Peran ${actor.nama_role} tidak diizinkan mengunduh laporan lingkup '${effectiveScope}'.`,
        });
    }

    if ((body.startDate || body.endDate) && (!isCalendarDate(body.startDate) || !isCalendarDate(body.endDate))) {
        return res.status(400).json({ message: "Tanggal awal dan akhir harus merupakan tanggal kalender yang valid." });
    }
    if (body.periode != null && typeof body.periode !== "string") {
        return res.status(400).json({ message: "Periode laporan tidak valid." });
    }
    const period = parseAndValidatePeriod({
        periode: body.periode,
        startDate: body.startDate,
        endDate: body.endDate,
    });
    if (!period.valid) {
        return res.status(400).json({ message: period.error });
    }

    try {
        const scopedEmployees = await getScopedEmployees(actor, { includeSelf: true });
        let targetEmployees = scopedEmployees;
        const chooseSection = effectiveScope === "seksi" && actor.roleKey === "kepalaKantor";
        let section = null;

        if (requestedSectionId && !chooseSection) {
            return res.status(400).json({ message: "Filter seksi hanya tersedia untuk lingkup Satu Seksi." });
        }
        if (chooseSection) {
            if (!requestedSectionId) return res.status(400).json({ message: "Pilih seksi yang akan dilaporkan." });
            section = reportSections(actor, scopedEmployees).find((item) => item.id_seksi === requestedSectionId);
            if (!section) return res.status(403).json({ message: "Seksi yang dipilih berada di luar lingkup laporan Anda." });
            const members = new Set(section.pegawai);
            targetEmployees = targetEmployees.filter((employee) => members.has(employee.id_pengguna));
        }

        if (effectiveScope === "pribadi") {
            if (requestedEmployeeId && requestedEmployeeId !== actor.id_pengguna) {
                return res.status(403).json({
                    message: "Akses ditolak. Anda tidak dapat mengunduh laporan pribadi milik pegawai lain.",
                });
            }
            if (requestedUnitId) return res.status(400).json({ message: "Filter unit tidak tersedia untuk laporan pribadi." });
            targetEmployees = targetEmployees.filter((e) => e.id_pengguna === actor.id_pengguna);
        } else {
            if (effectiveScope === "unit" && actor.roleKey === "dekan" && !requestedUnitId) {
                return res.status(400).json({ message: "Pilih unit kerja untuk lingkup Satu Unit Kerja." });
            }
            if (requestedUnitId) {
                if (!reportUnits(targetEmployees).some((unit) => unit.id_unit === requestedUnitId)) {
                    return res.status(403).json({ message: "Unit kerja yang dipilih berada di luar lingkup laporan Anda." });
                }
                targetEmployees = targetEmployees.filter((e) => e.id_unit === requestedUnitId);
            }

            if (requestedEmployeeId) {
                const found = targetEmployees.find((e) => e.id_pengguna === requestedEmployeeId);
                if (!found) {
                    return res.status(403).json({
                        message: "Pegawai yang dipilih tidak termasuk dalam lingkup atau unit laporan ini.",
                    });
                }
                targetEmployees = [found];
            }
        }

        const empIds = targetEmployees.map((e) => e.id_pengguna);
        if (empIds.length === 0) {
            return res.status(404).json({
                message: "Tidak ada data pada periode dan lingkup terpilih",
            });
        }

        const inEmp = buildInClause(empIds);

        // 1. Data Penugasan
        const taskWhere = [`pg.id_penerima IN ${inEmp.clause}`];
        const taskParams = [...inEmp.params];
        if (period.startDate && period.endDate) {
            taskWhere.push("(pg.tgl_penugasan BETWEEN ? AND ? OR pg.tenggat BETWEEN ? AND ?)");
            taskParams.push(period.startDate, period.endDate, period.startDate, period.endDate);
        }
        const [tasks] = await db.execute(
            `SELECT pg.id_penugasan, pg.deskripsi, pg.prioritas, pg.tenggat, pg.status,
                    pg.persen_progres, pg.tgl_penugasan, pg.tgl_selesai,
                    p_terima.nama AS nama_penerima, u.nama_unit,
                    p_beri.nama AS nama_pemberi
             FROM penugasan pg
             INNER JOIN pengguna p_terima ON p_terima.id_pengguna = pg.id_penerima
             INNER JOIN unit_kerja u ON u.id_unit = p_terima.id_unit
             INNER JOIN pengguna p_beri ON p_beri.id_pengguna = pg.id_pemberi
             WHERE ${taskWhere.join(" AND ")}
             ORDER BY pg.tgl_penugasan DESC, pg.id_penugasan DESC`,
            taskParams,
        );

        // 2. Data Logbook dan persetujuan yang tercatat
        const lbWhere = [`l.id_pengguna IN ${inEmp.clause}`];
        const lbParams = [...inEmp.params];
        if (period.startDate && period.endDate) {
            lbWhere.push("l.tgl_kegiatan BETWEEN ? AND ?");
            lbParams.push(period.startDate, period.endDate);
        }
        const [logbooksRaw] = await db.execute(
            `SELECT l.id_logbook, l.id_pengguna, l.tgl_kegiatan, l.kategori, l.judul,
                    l.uraian, l.target, l.hasil, l.periode, l.status,
                    p.nama AS nama_pegawai, u.nama_unit, j.nama_jabatan,
                    v.id_validasi, v.waktu_validasi,
                    pv.nama AS nama_validator, jv.nama_jabatan AS jabatan_validator
             FROM logbook l
             INNER JOIN pengguna p ON p.id_pengguna = l.id_pengguna
             INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
             INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             LEFT JOIN validasi_logbook v ON v.id_validasi = (
                 SELECT v2.id_validasi FROM validasi_logbook v2
                 WHERE v2.id_logbook = l.id_logbook AND v2.keputusan = 'divalidasi'
                 ORDER BY v2.waktu_validasi DESC, v2.id_validasi DESC LIMIT 1
             )
             LEFT JOIN pengguna pv ON pv.id_pengguna = v.id_validator
             LEFT JOIN jabatan jv ON jv.id_jabatan = pv.id_jabatan
             WHERE ${lbWhere.join(" AND ")}
             ORDER BY l.tgl_kegiatan DESC, l.id_logbook DESC`,
            lbParams,
        );

        const logbooks = logbooksRaw.map((lb) => {
            const statusLabel = normalizeLogbookStatus(lb.status);
            const isTervalidasi = statusLabel === "Tervalidasi";
            return {
                ...lb,
                statusLabel,
                approval: isTervalidasi && lb.id_validasi
                    ? {
                          nama_validator: lb.nama_validator,
                          jabatan_validator: lb.jabatan_validator,
                          waktu_validasi: formatDateTimeId(lb.waktu_validasi),
                      }
                    : null,
            };
        });

        // 3. Data Presensi
        const emails = targetEmployees.map((e) => String(e.username || "").toLowerCase()).filter(Boolean);
        const inEmails = buildInClause(emails);
        const presWhere = [`(pr.id_pengguna IN ${inEmp.clause} OR
            (pr.id_pengguna IS NULL AND LOWER(pr.email) IN ${inEmails.clause}))`];
        const presParams = [...inEmp.params, ...inEmails.params];
        if (period.startDate && period.endDate) {
            presWhere.push("pr.tgl_sesi BETWEEN ? AND ?");
            presParams.push(period.startDate, period.endDate);
        }
        const [presensi] = await db.execute(
            `SELECT pr.id_presensi, pr.tgl_sesi, pr.nomor_pegawai, pr.nama_pegawai,
                    pr.unit, pr.mode_kerja, pr.status_sesi, pr.event_wajib, pr.event_selesai,
                    pr.jam_mulai, pr.jam_akhir
             FROM presensi pr
             WHERE ${presWhere.join(" AND ")}
             ORDER BY pr.tgl_sesi DESC, pr.nama_pegawai ASC`,
            presParams,
        );

        // Exception Flow UC-20: Jika data kosong pada periode dan lingkup terpilih -> HTTP 404
        if (tasks.length === 0 && logbooks.length === 0 && presensi.length === 0) {
            return res.status(404).json({
                message: "Tidak ada data pada periode dan lingkup terpilih",
            });
        }

        const safePeriodFile = period.periodeLabel.replace(/[^a-zA-Z0-9_-]/g, "_");
        const baseFilename = `Laporan_Kinerja_SIMKP_${effectiveScope}_${safePeriodFile}`;

        // Catat ke Audit Trail
        await catatAudit({
            id_pengguna: actor.id_pengguna,
            jenis_aktivitas: "UNDUH_LAPORAN",
            objek_diubah: "laporan_kinerja",
            id_objek: null,
            data_sebelum: null,
            data_sesudah: {
                format: format.toUpperCase(),
                lingkup: effectiveScope,
                periode: period.periodeLabel,
                jumlah_pegawai: targetEmployees.length,
                jumlah_penugasan: tasks.length,
                jumlah_logbook: logbooks.length,
                logbook_dengan_approval: logbooks.filter((l) => l.approval).length,
                jumlah_presensi: presensi.length,
            },
            keterangan: `${actor.nama} (${actor.nama_role}) mengunduh laporan kinerja format ${format.toUpperCase()} lingkup ${effectiveScope} periode ${period.periodeLabel}.`,
        });

        const metadata = {
            pencetak: `${actor.nama} (${actor.nama_jabatan})`,
            namaPencetak: actor.nama || "-",
            jabatanPencetak: actor.nama_jabatan || actor.nama_role || "-",
            nipPencetak: actor.nip || null,
            lingkup: [
                effectiveScope[0].toUpperCase() + effectiveScope.slice(1),
                section?.label,
                requestedUnitId ? targetEmployees[0].nama_unit : null,
                requestedEmployeeId ? targetEmployees[0].nama : null,
            ].filter(Boolean).join(" / "),
            periode: period.periodeLabel,
            waktuCetak: formatDateTimeId(new Date()),
            tanggalCetakFormal: formatTanggalFormalId(new Date()),
            totalPegawai: targetEmployees.length,
        };

        if (format === "xlsx") {
            return await streamExcelReport(res, `${baseFilename}.xlsx`, metadata, tasks, logbooks, presensi);
        }
        return await streamPdfReport(res, `${baseFilename}.pdf`, metadata, tasks, logbooks, presensi);
    } catch (error) {
        console.error("[laporanController] Gagal membuat laporan:", error);
        return res.status(500).json({ message: "Gagal memproses pengunduhan laporan." });
    }
}

async function streamExcelReport(res, filename, metadata, tasks, logbooks, presensi) {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "SIM-KP FTI Universitas Andalas";
    workbook.created = new Date();

    // Sheet 1: Ringkasan
    const wsSummary = workbook.addWorksheet("Ringkasan Kinerja");
    wsSummary.columns = [
        { header: "Informasi Laporan", key: "label", width: 32 },
        { header: "Nilai / Ringkasan", key: "value", width: 55 },
    ];
    const approvedCount = logbooks.filter((l) => l.approval).length;
    const summaryRows = [
        { label: "Institusi", value: "Fakultas Teknologi Informasi — Universitas Andalas" },
        { label: "Sistem", value: "SIM-KP (Sistem Informasi Manajemen Kinerja & Penugasan Terintegrasi)" },
        { label: "Periode Laporan", value: metadata.periode },
        { label: "Lingkup Data", value: metadata.lingkup },
        { label: "Dicetak Oleh", value: metadata.pencetak },
        { label: "Waktu Cetak", value: metadata.waktuCetak },
        { label: "Jumlah Pegawai Tercakup", value: metadata.totalPegawai },
        { label: "Total Penugasan", value: tasks.length },
        { label: "Total Entri Logbook", value: logbooks.length },
        { label: "Logbook dengan Approval", value: approvedCount },
        { label: "Total Sesi Presensi", value: presensi.length },
    ];
    summaryRows.forEach((r) => wsSummary.addRow(r));

    // Sheet 2: Daftar Penugasan
    const wsTasks = workbook.addWorksheet("Penugasan");
    wsTasks.columns = [
        { header: "ID", key: "id", width: 10 },
        { header: "Penerima", key: "penerima", width: 24 },
        { header: "Unit Kerja", key: "unit", width: 24 },
        { header: "Pemberi Tugas", key: "pemberi", width: 24 },
        { header: "Deskripsi Penugasan", key: "deskripsi", width: 42 },
        { header: "Prioritas", key: "prioritas", width: 12 },
        { header: "Status", key: "status", width: 15 },
        { header: "Progres (%)", key: "progres", width: 13 },
        { header: "Tgl Penugasan", key: "tgl_penugasan", width: 15 },
        { header: "Tenggat", key: "tenggat", width: 15 },
    ];
    tasks.forEach((t) => {
        wsTasks.addRow({
            id: `PN-${String(t.id_penugasan).padStart(3, "0")}`,
            penerima: t.nama_penerima,
            unit: t.nama_unit,
            pemberi: t.nama_pemberi,
            deskripsi: t.deskripsi,
            prioritas: t.prioritas,
            status: t.status,
            progres: Number(t.persen_progres || 0),
            tgl_penugasan: formatReportDate(t.tgl_penugasan),
            tenggat: formatReportDate(t.tenggat),
        });
    });

    // Sheet 3: Logbook dan Approval
    const wsLogbook = workbook.addWorksheet("Logbook & Approval");
    wsLogbook.columns = [
        { header: "ID", key: "id", width: 10 },
        { header: "Tanggal", key: "tgl", width: 14 },
        { header: "Pegawai", key: "pegawai", width: 24 },
        { header: "Unit Kerja", key: "unit", width: 22 },
        { header: "Kategori", key: "kategori", width: 16 },
        { header: "Uraian Kegiatan", key: "uraian", width: 38 },
        { header: "Hasil / Output", key: "hasil", width: 30 },
        { header: "Status", key: "status", width: 16 },
        { header: "Disetujui Oleh", key: "validator", width: 24 },
        { header: "Waktu Persetujuan", key: "waktu_validasi", width: 20 },
        { header: "Approval", key: "approval", width: 16 },
    ];
    logbooks.forEach((lb) => {
        wsLogbook.addRow({
            id: `LB-${String(lb.id_logbook).padStart(3, "0")}`,
            tgl: formatReportDate(lb.tgl_kegiatan),
            pegawai: lb.nama_pegawai,
            unit: lb.nama_unit,
            kategori: lb.kategori,
            uraian: lb.judul ? `${lb.judul} — ${lb.uraian}` : lb.uraian,
            hasil: lb.hasil || "-",
            status: lb.statusLabel,
            validator: lb.approval?.nama_validator || "-",
            waktu_validasi: lb.approval?.waktu_validasi || "-",
            approval: lb.approval ? "Disetujui" : "-",
        });
    });

    // Sheet 4: Presensi
    const wsPresensi = workbook.addWorksheet("Presensi");
    wsPresensi.columns = [
        { header: "Tanggal Sesi", key: "tgl", width: 14 },
        { header: "Nomor Pegawai", key: "nomor", width: 18 },
        { header: "Nama Pegawai", key: "nama", width: 26 },
        { header: "Unit", key: "unit", width: 24 },
        { header: "Mode Kerja", key: "mode", width: 14 },
        { header: "Status Sesi", key: "status", width: 14 },
        { header: "Event Selesai/Wajib", key: "event", width: 20 },
        { header: "Jam Mulai", key: "mulai", width: 20 },
        { header: "Jam Akhir", key: "akhir", width: 20 },
    ];
    presensi.forEach((pr) => {
        wsPresensi.addRow({
            tgl: formatReportDate(pr.tgl_sesi),
            nomor: pr.nomor_pegawai,
            nama: pr.nama_pegawai,
            unit: pr.unit,
            mode: pr.mode_kerja,
            status: pr.status_sesi,
            event: `${pr.event_selesai}/${pr.event_wajib}`,
            mulai: formatDateTimeId(pr.jam_mulai),
            akhir: formatDateTimeId(pr.jam_akhir),
        });
    });

    const edge = { style: "thin", color: { argb: "FF000000" } };
    const border = { top: edge, bottom: edge, left: edge, right: edge };
    workbook.eachSheet((sheet) => {
        const header = sheet.getRow(1);
        header.font = { bold: true, color: { argb: "FF000000" }, size: 11 };
        header.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
        header.height = 24;
        const columnCount = sheet.columns.length;
        sheet.eachRow((row) => {
            for (let column = 1; column <= columnCount; column += 1) {
                row.getCell(column).border = border;
            }
        });
    });

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    await workbook.xlsx.write(res);
    res.end();
}

async function streamPdfReport(res, filename, metadata, tasks, logbooks, presensi) {
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'attachment; filename="' + filename + '"');

    const margin = 42;
    const doc = new PDFDocument({
        size: "A4",
        margins: { top: margin, bottom: 52, left: margin, right: margin },
        bufferPages: true,
        info: {
            Title: "Laporan Kinerja dan Logbook Pegawai - FTI Universitas Andalas",
            Author: "Fakultas Teknologi Informasi Universitas Andalas",
        },
    });
    doc.pipe(res);

    const width = doc.page.width - 2 * margin;
    const ink = "#111827";
    const muted = "#4B5563";
    const brandGreen = "#0B4F3A";
    const hairline = "#CBD5E1";
    const text = (value, x, y, options = {}) => doc.text(value, x, y, { width, ...options });
    const bodyStyle = () => doc.font("Helvetica").fontSize(9).fillColor(ink);
    const line = (y) => doc.moveTo(margin, y).lineTo(margin + width, y).strokeColor(hairline).lineWidth(0.5).stroke();
    const pageBottom = () => doc.page.maxY() - 2;
    const lineGap = 1;
    const pad = 6;

    // ─── KOP SURAT RESMI (Logo Unand Kiri | Identitas FTI Tengah | Logo FTI Kanan) ───
    const headerTop = margin;
    const logoSize = 54;
    const sideGap = 10;

    if (fs.existsSync(LOGO_UNAND_PATH)) {
        try {
            doc.image(LOGO_UNAND_PATH, margin, headerTop + 2, {
                fit: [logoSize, logoSize],
                align: "center",
                valign: "center",
            });
        } catch (err) {
            console.warn("[laporanController] Gagal memuat Logo Unand:", err.message);
        }
    }

    if (fs.existsSync(LOGO_FTI_PATH)) {
        try {
            doc.image(LOGO_FTI_PATH, margin + width - logoSize, headerTop + 2, {
                fit: [logoSize, logoSize],
                align: "center",
                valign: "center",
            });
        } catch (err) {
            console.warn("[laporanController] Gagal memuat Logo FTI:", err.message);
        }
    }

    const centerX = margin + logoSize + sideGap;
    const centerWidth = width - (logoSize + sideGap) * 2;
    let kopY = headerTop;

    doc.font("Helvetica").fontSize(8.5).fillColor("#1F2937");
    doc.text("KEMENTERIAN PENDIDIKAN TINGGI, SAINS, DAN TEKNOLOGI", centerX, kopY, {
        width: centerWidth,
        align: "center",
    });
    kopY = doc.y + 1;

    doc.font("Helvetica-Bold").fontSize(12).fillColor(ink);
    doc.text("UNIVERSITAS ANDALAS", centerX, kopY, {
        width: centerWidth,
        align: "center",
    });
    kopY = doc.y + 1;

    doc.font("Helvetica-Bold").fontSize(12.5).fillColor(brandGreen);
    doc.text("FAKULTAS TEKNOLOGI INFORMASI", centerX, kopY, {
        width: centerWidth,
        align: "center",
    });
    kopY = doc.y + 2;

    doc.font("Helvetica").fontSize(7.5).fillColor(muted);
    doc.text("Kampus Universitas Andalas Limau Manis, Padang 25163", centerX, kopY, {
        width: centerWidth,
        align: "center",
    });
    kopY = doc.y + 0.5;
    doc.text("Laman: https://fti.unand.ac.id  •  Surel: fti@unand.ac.id", centerX, kopY, {
        width: centerWidth,
        align: "center",
    });

    // Garis ganda pemisah Kop Surat (tebal + tipis)
    const ruleY = Math.max(headerTop + logoSize + 8, doc.y + 7);
    doc.moveTo(margin, ruleY).lineTo(margin + width, ruleY).strokeColor(ink).lineWidth(1.8).stroke();
    doc.moveTo(margin, ruleY + 3).lineTo(margin + width, ruleY + 3).strokeColor(ink).lineWidth(0.6).stroke();

    // ─── JUDUL LAPORAN FORMAL ───
    doc.y = ruleY + 14;
    doc.font("Helvetica-Bold").fontSize(13).fillColor(ink);
    text("LAPORAN KINERJA DAN LOGBOOK PEGAWAI", margin, doc.y, { align: "center" });
    doc.font("Helvetica").fontSize(9.5).fillColor(muted);
    text("Periode: " + metadata.periode, margin, doc.y + 2, { align: "center" });
    doc.y += 10;

    // ─── BLOK METADATA RESMI ───
    const infoRows = [
        ["Lingkup Laporan", metadata.lingkup],
        ["Periode", metadata.periode],
        ["Dicetak Oleh", metadata.pencetak],
        ["Waktu Cetak", metadata.waktuCetak + " WIB"],
    ];
    const metaStartY = doc.y;
    const metaPadX = 10;
    const metaPadY = 7;
    const metaLabelW = 92;
    const metaValW = width - metaPadX * 2 - metaLabelW - 10;

    let calcMetaH = metaPadY * 2;
    doc.font("Helvetica").fontSize(9);
    for (const [, value] of infoRows) {
        const h = Math.max(12, doc.heightOfString(String(value ?? "-"), { width: metaValW }));
        calcMetaH += h + 3;
    }

    doc.save();
    doc.roundedRect(margin, metaStartY, width, calcMetaH, 4).fillAndStroke("#F8FAFC", hairline);
    doc.restore();

    let curMetaY = metaStartY + metaPadY;
    for (const [label, value] of infoRows) {
        doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#334155");
        doc.text(label, margin + metaPadX, curMetaY, { width: metaLabelW });
        doc.text(":", margin + metaPadX + metaLabelW, curMetaY, { width: 8 });
        doc.font("Helvetica").fontSize(8.5).fillColor(ink);
        const valText = String(value ?? "-");
        doc.text(valText, margin + metaPadX + metaLabelW + 10, curMetaY, { width: metaValW });
        const rowH = Math.max(12, doc.heightOfString(valText, { width: metaValW }));
        curMetaY += rowH + 3;
    }

    // ─── RINGKASAN STATISTIK 4 KOLOM ───
    const summaryY = metaStartY + calcMetaH + 8;
    const summaryH = 34;
    const stats = [
        { label: "Pegawai Tercakup", value: String(metadata.totalPegawai) },
        { label: "Penugasan", value: String(tasks.length) },
        { label: "Entri Logbook", value: String(logbooks.length) },
        { label: "Sesi Presensi", value: String(presensi.length) },
    ];
    const statW = width / stats.length;
    doc.save();
    doc.roundedRect(margin, summaryY, width, summaryH, 4).fillAndStroke("#F0FDF4", "#BBF7D0");
    doc.restore();
    stats.forEach((item, idx) => {
        const sx = margin + idx * statW;
        if (idx > 0) {
            doc.moveTo(sx, summaryY + 6).lineTo(sx, summaryY + summaryH - 6).strokeColor("#BBF7D0").lineWidth(0.6).stroke();
        }
        doc.font("Helvetica-Bold").fontSize(11).fillColor(brandGreen);
        doc.text(item.value, sx, summaryY + 5, { width: statW, align: "center" });
        doc.font("Helvetica").fontSize(7.5).fillColor("#374151");
        doc.text(item.label, sx, summaryY + 20, { width: statW, align: "center" });
    });

    doc.y = summaryY + summaryH + 14;

    const cellOptions = (columnWidth, align) => ({ width: columnWidth - 2 * pad, align, lineGap });
    const cellHeight = (value, columnWidth, align) => doc.heightOfString(value, cellOptions(columnWidth, align));
    function fitCell(value, columnWidth, align, available) {
        if (cellHeight(value, columnWidth, align) <= available) return [value, ""];
        let low = 1;
        let high = value.length;
        while (low < high) {
            const middle = Math.ceil((low + high) / 2);
            if (cellHeight(value.slice(0, middle), columnWidth, align) <= available) low = middle;
            else high = middle - 1;
        }
        const separator = value.slice(0, low + 1).search(/[\s]+[^\s]*$/);
        const split = separator > low / 2 ? separator : low;
        return [value.slice(0, split).trimEnd(), value.slice(split).trimStart()];
    }

    function table(title, labels, fractions, rows) {
        const columns = fractions.map((fraction) => width * fraction);
        const alignment = columns.map((_, index) => index === 0 ? "right" : "left");
        const headerHeight = 24;
        const drawGrid = (y, height, topBorder = false) => {
            const bottom = y + height;
            const right = margin + width;
            doc.strokeColor("#334155").lineWidth(0.5);
            if (topBorder) doc.moveTo(margin, y).lineTo(right, y);
            doc.moveTo(margin, bottom).lineTo(right, bottom);
            let x = margin;
            for (const column of columns) {
                doc.moveTo(x, y).lineTo(x, bottom);
                x += column;
            }
            doc.moveTo(right, y).lineTo(right, bottom).stroke();
        };
        const writeHeading = (continued) => {
            doc.font("Helvetica-Bold").fontSize(10.5).fillColor(brandGreen);
            text(continued ? title + " (lanjutan)" : title, margin, doc.y);
            doc.y += 5;
            if (!rows.length) return;
            const y = doc.y;
            doc.save();
            doc.rect(margin, y, width, headerHeight).fill("#F1F5F9");
            doc.restore();
            drawGrid(y, headerHeight, true);
            doc.font("Helvetica-Bold").fontSize(8.5).fillColor(ink);
            let x = margin;
            labels.forEach((label, index) => {
                text(label, x + pad, y + pad, cellOptions(columns[index], alignment[index]));
                x += columns[index];
            });
            doc.y = y + headerHeight;
        };

        if (pageBottom() - doc.y < 88) doc.addPage();
        writeHeading(false);
        if (!rows.length) {
            bodyStyle().fillColor(muted);
            text("Tidak ada data pada periode ini.", margin, doc.y);
            doc.y += 13;
            return;
        }

        rows.forEach((row, index) => {
            let remaining = [String(index + 1), ...row].map((value) => String(value ?? "-"));
            do {
                bodyStyle();
                const desiredHeight = Math.max(...remaining.map((value, i) => cellHeight(value, columns[i], alignment[i])));
                const availableNow = pageBottom() - doc.y - 2 * pad;
                if (availableNow < 29 || (desiredHeight > availableNow && desiredHeight < pageBottom() - margin - 70)) {
                    doc.addPage();
                    writeHeading(true);
                    bodyStyle();
                }

                const y = doc.y;
                const available = pageBottom() - y - 2 * pad;
                const segments = remaining.map((value, i) => fitCell(value, columns[i], alignment[i], available));
                const height = Math.max(...segments.map(([value], i) => cellHeight(value, columns[i], alignment[i]))) + 2 * pad;
                let x = margin;
                segments.forEach(([value], i) => {
                    if (value) text(value, x + pad, y + pad, cellOptions(columns[i], alignment[i]));
                    x += columns[i];
                });
                drawGrid(y, height);
                doc.y = y + height;
                remaining = segments.map(([, rest]) => rest);
            } while (remaining.some(Boolean));
        });
        doc.y += 14;
    }

    const lines = (...parts) => parts.filter(Boolean).join("\n");
    table("1. Penugasan (" + tasks.length + ")", ["No.", "Penerima", "Penugasan", "Tenggat", "Status"], [0.055, 0.23, 0.335, 0.135, 0.245],
        tasks.map((task) => [
            lines(task.nama_penerima, task.nama_unit),
            lines("PN-" + String(task.id_penugasan).padStart(3, "0"), task.deskripsi, "Pemberi: " + task.nama_pemberi),
            formatReportDate(task.tenggat),
            lines(task.status + " (" + (task.persen_progres ?? 0) + "%)", "Prioritas: " + task.prioritas),
        ]),
    );
    table("2. Logbook (" + logbooks.length + ")", ["No.", "Pegawai", "Tanggal", "Kegiatan", "Status dan Approval"], [0.055, 0.19, 0.13, 0.37, 0.255],
        logbooks.map((entry) => [
            lines(entry.nama_pegawai, entry.nama_unit),
            formatReportDate(entry.tgl_kegiatan),
            lines(
                "LB-" + String(entry.id_logbook).padStart(3, "0"), entry.kategori, entry.judul,
                entry.uraian !== entry.judul ? entry.uraian : null, entry.hasil ? "Hasil: " + entry.hasil : null,
            ),
            lines(
                entry.statusLabel,
                entry.approval?.nama_validator ? "Disetujui oleh: " + entry.approval.nama_validator : null,
                entry.approval?.jabatan_validator,
                entry.approval?.waktu_validasi,
            ),
        ]),
    );
    table("3. Presensi (" + presensi.length + " sesi)", ["No.", "Tanggal", "Pegawai", "Mode", "Status", "Event"], [0.055, 0.145, 0.4, 0.13, 0.15, 0.12],
        presensi.map((entry) => [
            formatReportDate(entry.tgl_sesi),
            lines(entry.nama_pegawai, entry.unit),
            entry.mode_kerja,
            entry.status_sesi,
            entry.event_selesai + "/" + entry.event_wajib,
        ]),
    );

    // ─── BLOK PENGESAHAN / TANDA TANGAN RESMI ───
    if (pageBottom() - doc.y < 120) {
        doc.addPage();
    }
    const sigWidth = 220;
    const sigX = margin + width - sigWidth;
    let sigY = doc.y + 8;

    doc.font("Helvetica").fontSize(9).fillColor(ink);
    doc.text("Padang, " + (metadata.tanggalCetakFormal || formatTanggalFormalId(new Date())), sigX, sigY, {
        width: sigWidth,
        align: "left",
    });
    sigY = doc.y + 2;
    doc.text((metadata.jabatanPencetak || "Pimpinan / Pencetak") + ",", sigX, sigY, {
        width: sigWidth,
        align: "left",
    });

    // Ruang tanda tangan
    sigY = doc.y + 44;
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor(ink);
    doc.text(metadata.namaPencetak || metadata.pencetak || "-", sigX, sigY, {
        width: sigWidth,
        align: "left",
        underline: true,
    });
    if (metadata.nipPencetak) {
        doc.font("Helvetica").fontSize(8.5).fillColor(muted);
        doc.text("NIP. " + metadata.nipPencetak, sigX, doc.y + 2, {
            width: sigWidth,
            align: "left",
        });
    }

    // ─── FOOTER HALAMAN RESMI ───
    const pages = doc.bufferedPageRange();
    for (let page = pages.start; page < pages.start + pages.count; page += 1) {
        doc.switchToPage(page);
        const bottomMargin = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        line(doc.page.height - 38);
        doc.font("Helvetica").fontSize(8).fillColor(muted);
        text("Dokumen Resmi — SIM-KP FTI Universitas Andalas", margin, doc.page.height - 30);
        text("Halaman " + (page - pages.start + 1) + " dari " + pages.count, margin, doc.page.height - 30, { align: "right" });
        doc.page.margins.bottom = bottomMargin;
    }
    doc.end();
}

module.exports = {
    getOpsiLaporan,
    unduhLaporan,
};
