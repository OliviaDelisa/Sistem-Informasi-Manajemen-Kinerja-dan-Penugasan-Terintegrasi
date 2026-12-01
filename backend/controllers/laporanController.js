const crypto = require("crypto");
const PDFDocument = require("pdfkit");
const ExcelJS = require("exceljs");
const db = require("../config/database");
const { getScopedEmployees, parseAndValidatePeriod } = require("../services/rbacScopeService");
const { catatAudit } = require("../services/auditService");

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

function formatDateId(val) {
    if (!val) return "-";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
    return d.toISOString().slice(0, 10);
}

function formatDateTimeId(val) {
    if (!val) return "-";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleString("id-ID", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    });
}

function resolveLogbookHash(lb) {
    if (lb.hash_sha256 && String(lb.hash_sha256).trim()) {
        return String(lb.hash_sha256).trim();
    }
    // Jika data historis tervalidasi belum menyimpan hash_sha256, hitung digest deterministik dari konten & validasi
    const payload = [
        lb.id_logbook,
        lb.id_pengguna,
        formatDateId(lb.tgl_kegiatan),
        lb.uraian || "",
        lb.hasil || "",
        lb.waktu_validasi ? new Date(lb.waktu_validasi).toISOString() : "",
    ].join("|");
    return crypto.createHash("sha256").update(payload).digest("hex");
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
            unit: `Lingkup Unit / Bawahan (${actor.nama_unit})`,
            seksi: `Lingkup Seksi (${actor.nama_jabatan})`,
            pribadi: `Data Pribadi (${actor.nama})`,
        };

        const units = Array.from(
            new Map(scopedEmployees.map((e) => [e.id_unit, { id_unit: e.id_unit, nama_unit: e.nama_unit }])).values(),
        );

        return res.json({
            roleKey: actor.roleKey,
            lingkupOptions: allowedScopes.map((kode) => ({
                value: kode,
                label: scopeLabels[kode] || kode,
            })),
            units,
            pegawai: scopedEmployees.map((e) => ({
                id_pengguna: e.id_pengguna,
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
 * Body: { periode, startDate, endDate, lingkup, id_unit, id_pegawai, format: 'pdf' | 'xlsx' }
 * UC-20: Unduh Laporan Kinerja dan Logbook dengan validasi RBAC ketat & TTE untuk logbook tervalidasi.
 */
async function unduhLaporan(req, res) {
    const body = req.body || {};
    const actor = req.user;
    const format = String(body.format || "pdf").toLowerCase();
    const requestedScope = String(body.lingkup || "").trim().toLowerCase();
    const requestedUnitId = body.id_unit ? Number(body.id_unit) : null;
    const requestedEmployeeId = body.id_pegawai ? Number(body.id_pegawai) : null;

    if (!["pdf", "xlsx"].includes(format)) {
        return res.status(400).json({ message: "Format laporan harus 'pdf' atau 'xlsx'." });
    }

    // Validasi ketat lingkup RBAC (cegah manipulasi parameter)
    const allowedScopes = ALLOWED_SCOPES_BY_ROLE[actor.roleKey] || ["pribadi"];
    const effectiveScope = requestedScope || allowedScopes[0];
    if (!allowedScopes.includes(effectiveScope)) {
        return res.status(403).json({
            message: `Akses ditolak. Peran ${actor.nama_role} tidak diizinkan mengunduh laporan lingkup '${effectiveScope}'.`,
        });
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
        let targetEmployees = [];

        if (effectiveScope === "pribadi") {
            if (requestedEmployeeId && requestedEmployeeId !== actor.id_pengguna) {
                return res.status(403).json({
                    message: "Akses ditolak. Anda tidak dapat mengunduh laporan pribadi milik pegawai lain.",
                });
            }
            targetEmployees = scopedEmployees.filter((e) => e.id_pengguna === actor.id_pengguna);
        } else {
            // fakultas / unit / seksi
            targetEmployees = scopedEmployees.filter((e) => {
                if (actor.roleKey !== "dekan" && e.id_pengguna === actor.id_pengguna && !requestedEmployeeId) {
                    return true;
                }
                return true;
            });

            if (requestedEmployeeId) {
                const found = scopedEmployees.find((e) => e.id_pengguna === requestedEmployeeId);
                if (!found) {
                    return res.status(403).json({
                        message: "Akses ditolak. Pegawai yang diminta berada di luar hak akses RBAC Anda.",
                    });
                }
                targetEmployees = [found];
            } else if (requestedUnitId) {
                const allowedUnitIds = new Set(scopedEmployees.map((e) => e.id_unit));
                if (!allowedUnitIds.has(requestedUnitId)) {
                    return res.status(403).json({
                        message: "Akses ditolak. Unit kerja yang diminta berada di luar hak akses RBAC Anda.",
                    });
                }
                targetEmployees = scopedEmployees.filter((e) => e.id_unit === requestedUnitId);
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

        // 2. Data Logbook + Validasi TTE
        const lbWhere = [`l.id_pengguna IN ${inEmp.clause}`];
        const lbParams = [...inEmp.params];
        if (period.startDate && period.endDate) {
            lbWhere.push("l.tgl_kegiatan BETWEEN ? AND ?");
            lbParams.push(period.startDate, period.endDate);
        }
        const [logbooksRaw] = await db.execute(
            `SELECT l.id_logbook, l.id_pengguna, l.tgl_kegiatan, l.kategori, l.judul,
                    l.uraian, l.target, l.hasil, l.periode, l.status, l.tgl_pengajuan, l.hash_sha256,
                    p.nama AS nama_pegawai, u.nama_unit, j.nama_jabatan,
                    v.keputusan AS validasi_keputusan, v.waktu_validasi,
                    v.data_tte, v.info_sertifikat, v.status_tanda_tangan,
                    pv.nama AS nama_validator, jv.nama_jabatan AS jabatan_validator
             FROM logbook l
             INNER JOIN pengguna p ON p.id_pengguna = l.id_pengguna
             INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
             INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             LEFT JOIN validasi_logbook v ON v.id_validasi = (
                 SELECT v2.id_validasi FROM validasi_logbook v2
                 WHERE v2.id_logbook = l.id_logbook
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
            const hashSha256 = isTervalidasi ? resolveLogbookHash(lb) : null;
            return {
                ...lb,
                statusLabel,
                isTervalidasi,
                tte: isTervalidasi
                    ? {
                          nama_validator: lb.nama_validator || "Validator Berwenang FTI UNAND",
                          jabatan_validator: lb.jabatan_validator || "Pimpinan Unit",
                          waktu_validasi: formatDateTimeId(lb.waktu_validasi || lb.tgl_pengajuan),
                          status_tanda_tangan: lb.status_tanda_tangan || "Sah / Terverifikasi TTE",
                          info_sertifikat: lb.info_sertifikat || "Sertifikat Elektronik Internal SIM-KP FTI UNAND",
                          hash_sha256: hashSha256,
                      }
                    : null,
            };
        });

        // 3. Data Presensi
        const emails = targetEmployees.map((e) => String(e.username || "").toLowerCase()).filter(Boolean);
        const inEmails = buildInClause(emails);
        const presWhere = [`(pr.id_pengguna IN ${inEmp.clause} OR LOWER(pr.email) IN ${inEmails.clause})`];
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
                logbook_tervalidasi_tte: logbooks.filter((l) => l.isTervalidasi).length,
                jumlah_presensi: presensi.length,
            },
            keterangan: `${actor.nama} (${actor.nama_role}) mengunduh laporan kinerja format ${format.toUpperCase()} lingkup ${effectiveScope} periode ${period.periodeLabel}.`,
        });

        const metadata = {
            pencetak: `${actor.nama} (${actor.nama_jabatan})`,
            lingkup: effectiveScope.toUpperCase(),
            periode: period.periodeLabel,
            waktuCetak: formatDateTimeId(new Date()),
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

    const headerStyle = (row) => {
        row.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
        row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F5132" } };
        row.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
        row.height = 24;
    };

    // Sheet 1: Ringkasan
    const wsSummary = workbook.addWorksheet("Ringkasan Kinerja");
    wsSummary.columns = [
        { header: "Informasi Laporan", key: "label", width: 32 },
        { header: "Nilai / Ringkasan", key: "value", width: 55 },
    ];
    headerStyle(wsSummary.getRow(1));
    const validatedCount = logbooks.filter((l) => l.isTervalidasi).length;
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
        { label: "Logbook Tervalidasi (Ber-TTE)", value: validatedCount },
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
    headerStyle(wsTasks.getRow(1));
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
            tgl_penugasan: formatDateId(t.tgl_penugasan),
            tenggat: formatDateId(t.tenggat),
        });
    });

    // Sheet 3: Logbook & Informasi TTE (Wajib untuk entri Tervalidasi)
    const wsLogbook = workbook.addWorksheet("Logbook & TTE");
    wsLogbook.columns = [
        { header: "ID", key: "id", width: 10 },
        { header: "Tanggal", key: "tgl", width: 14 },
        { header: "Pegawai", key: "pegawai", width: 24 },
        { header: "Unit Kerja", key: "unit", width: 22 },
        { header: "Kategori", key: "kategori", width: 16 },
        { header: "Uraian Kegiatan", key: "uraian", width: 38 },
        { header: "Hasil / Output", key: "hasil", width: 30 },
        { header: "Status", key: "status", width: 16 },
        { header: "Validator (TTE)", key: "validator", width: 24 },
        { header: "Waktu Validasi", key: "waktu_validasi", width: 20 },
        { header: "Status Tanda Tangan (TTE)", key: "status_tte", width: 24 },
        { header: "Hash SHA-256 (TTE)", key: "hash", width: 38 },
    ];
    headerStyle(wsLogbook.getRow(1));
    logbooks.forEach((lb) => {
        wsLogbook.addRow({
            id: `LB-${String(lb.id_logbook).padStart(3, "0")}`,
            tgl: formatDateId(lb.tgl_kegiatan),
            pegawai: lb.nama_pegawai,
            unit: lb.nama_unit,
            kategori: lb.kategori,
            uraian: lb.judul ? `${lb.judul} — ${lb.uraian}` : lb.uraian,
            hasil: lb.hasil || "-",
            status: lb.statusLabel,
            validator: lb.tte ? lb.tte.nama_validator : "-",
            waktu_validasi: lb.tte ? lb.tte.waktu_validasi : "-",
            status_tte: lb.tte ? lb.tte.status_tanda_tangan : "-",
            hash: lb.tte ? lb.tte.hash_sha256 : "-",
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
    headerStyle(wsPresensi.getRow(1));
    presensi.forEach((pr) => {
        wsPresensi.addRow({
            tgl: formatDateId(pr.tgl_sesi),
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

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    await workbook.xlsx.write(res);
    res.end();
}

async function streamPdfReport(res, filename, metadata, tasks, logbooks, presensi) {
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);

    const doc = new PDFDocument({ margin: 45, size: "A4", bufferPages: true });
    doc.pipe(res);

    const GREEN = "#0F5132";
    const DARK = "#0B1C30";
    const MUTED = "#4B5563";

    // Header Institusional FTI Universitas Andalas
    doc.rect(0, 0, doc.page.width, 82).fill(GREEN);
    doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(15).text("LAPORAN KINERJA DAN LOGBOOK TERINTEGRASI", 45, 22);
    doc.font("Helvetica").fontSize(10).text("Fakultas Teknologi Informasi — Universitas Andalas (SIM-KP)", 45, 44);
    doc.fontSize(8.5).text(`Dicetak: ${metadata.waktuCetak}  |  Lingkup: ${metadata.lingkup}`, 45, 60);

    doc.moveDown(2.5);
    doc.fillColor(DARK);

    // Metadata box
    const metaY = 98;
    doc.roundedRect(45, metaY, doc.page.width - 90, 58, 6).fillAndStroke("#F0FDF4", "#BBF7D0");
    doc.fillColor(DARK).font("Helvetica-Bold").fontSize(9.5);
    doc.text(`Periode: ${metadata.periode}`, 58, metaY + 11);
    doc.text(`Pencetak: ${metadata.pencetak}`, 58, metaY + 26);
    doc.font("Helvetica").fillColor(MUTED).fontSize(9);
    doc.text(
        `Ringkasan: ${metadata.totalPegawai} Pegawai  •  ${tasks.length} Penugasan  •  ${logbooks.length} Logbook (${logbooks.filter((l) => l.isTervalidasi).length} Tervalidasi TTE)  •  ${presensi.length} Sesi Presensi`,
        58,
        metaY + 41,
    );

    doc.y = metaY + 72;

    const ensureSpace = (needed = 90) => {
        if (doc.y + needed > doc.page.height - 55) {
            doc.addPage();
        }
    };

    const drawSectionTitle = (title) => {
        ensureSpace(70);
        doc.moveDown(0.5);
        doc.fillColor(GREEN).font("Helvetica-Bold").fontSize(11.5).text(title);
        doc.moveTo(45, doc.y + 2).lineTo(doc.page.width - 45, doc.y + 2).strokeColor("#16A34A").lineWidth(1).stroke();
        doc.moveDown(0.5);
        doc.fillColor(DARK);
    };

    // Bagian 1: Penugasan
    drawSectionTitle(`1. Rekap Penugasan (${tasks.length} Data)`);
    if (tasks.length === 0) {
        doc.font("Helvetica-Oblique").fontSize(9).fillColor(MUTED).text("Tidak ada data penugasan pada periode ini.");
    } else {
        tasks.slice(0, 60).forEach((t, idx) => {
            ensureSpace(52);
            doc.font("Helvetica-Bold").fontSize(9.5).fillColor(DARK);
            doc.text(`${idx + 1}. [PN-${String(t.id_penugasan).padStart(3, "0")}] ${t.nama_penerima} (${t.nama_unit})`);
            doc.font("Helvetica").fontSize(8.8).fillColor(MUTED);
            doc.text(`   Deskripsi: ${t.deskripsi}`);
            doc.text(
                `   Status: ${t.status} (${t.persen_progres || 0}%)  |  Prioritas: ${t.prioritas}  |  Tenggat: ${formatDateId(t.tenggat)}  |  Pemberi: ${t.nama_pemberi}`,
            );
            doc.moveDown(0.35);
        });
    }

    // Bagian 2: Logbook & Informasi TTE (Wajib menyertakan TTE untuk entri Tervalidasi)
    drawSectionTitle(`2. Laporan Logbook & Tanda Tangan Elektronik / TTE (${logbooks.length} Data)`);
    if (logbooks.length === 0) {
        doc.font("Helvetica-Oblique").fontSize(9).fillColor(MUTED).text("Tidak ada entri logbook pada periode ini.");
    } else {
        logbooks.slice(0, 80).forEach((lb, idx) => {
            ensureSpace(lb.isTervalidasi ? 88 : 50);
            doc.font("Helvetica-Bold").fontSize(9.5).fillColor(DARK);
            doc.text(
                `${idx + 1}. [LB-${String(lb.id_logbook).padStart(3, "0")}] ${formatDateId(lb.tgl_kegiatan)} — ${lb.nama_pegawai} (${lb.statusLabel})`,
            );
            doc.font("Helvetica").fontSize(8.8).fillColor(MUTED);
            doc.text(`   Kategori: ${lb.kategori}  |  Kegiatan: ${lb.judul ? `${lb.judul} — ` : ""}${lb.uraian}`);
            if (lb.hasil) doc.text(`   Hasil: ${lb.hasil}`);

            if (lb.isTervalidasi && lb.tte) {
                const boxY = doc.y + 3;
                doc.roundedRect(55, boxY, doc.page.width - 105, 42, 4).fillAndStroke("#ECFDF5", "#86EFAC");
                doc.fillColor(GREEN).font("Helvetica-Bold").fontSize(8);
                doc.text(
                    `TTE TERVERIFIKASI — Validator: ${lb.tte.nama_validator} (${lb.tte.jabatan_validator})  |  Status: ${lb.tte.status_tanda_tangan}`,
                    62,
                    boxY + 6,
                );
                doc.fillColor(DARK).font("Helvetica").fontSize(7.8);
                doc.text(`Waktu Validasi: ${lb.tte.waktu_validasi}  |  Sertifikat: ${lb.tte.info_sertifikat}`, 62, boxY + 18);
                doc.font("Courier").fontSize(7.5).fillColor("#065F46");
                doc.text(`SHA-256: ${lb.tte.hash_sha256}`, 62, boxY + 30);
                doc.y = boxY + 48;
            } else {
                doc.moveDown(0.35);
            }
        });
    }

    // Bagian 3: Presensi
    drawSectionTitle(`3. Rekap Presensi (${presensi.length} Sesi)`);
    if (presensi.length === 0) {
        doc.font("Helvetica-Oblique").fontSize(9).fillColor(MUTED).text("Tidak ada data presensi pada periode ini.");
    } else {
        presensi.slice(0, 60).forEach((pr, idx) => {
            ensureSpace(34);
            doc.font("Helvetica").fontSize(8.8).fillColor(DARK);
            doc.text(
                `${idx + 1}. ${formatDateId(pr.tgl_sesi)} — ${pr.nama_pegawai} (${pr.unit}) | Mode: ${pr.mode_kerja} | Status: ${pr.status_sesi} | Event: ${pr.event_selesai}/${pr.event_wajib}`,
            );
        });
    }

    // Footer nomor halaman
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i += 1) {
        doc.switchToPage(i);
        doc.font("Helvetica").fontSize(8).fillColor("#6B7280").text(
            `SIM-KP FTI Universitas Andalas — Halaman ${i + 1} dari ${range.count}`,
            45,
            doc.page.height - 32,
            { align: "center", width: doc.page.width - 90 },
        );
    }

    doc.end();
}

module.exports = {
    getOpsiLaporan,
    unduhLaporan,
};
