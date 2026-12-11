const db = require("../config/database");
const { getRoleDefinition, getHierarchyLevel } = require("../config/rbacConfig");

const ALLOWED_CODES = new Set(["LEVEL_1_DEKAN", "LEVEL_2_WAKIL_DEKAN"]);

function isDekanOrWadek(user) {
    const def = getRoleDefinition(user);
    return Boolean(def && ALLOWED_CODES.has(def.code));
}

// Middleware otorisasi ketat: HANYA Dekan, Wakil Dekan I, dan Wakil Dekan II
function authorizeDekanWadek(req, res, next) {
    if (!req.user) {
        return res.status(401).json({ message: "Autentikasi diperlukan." });
    }
    if (!isDekanOrWadek(req.user)) {
        return res.status(403).json({
            message: "Akses ditolak. Fitur Catatan Disiplin (Read-Only) hanya dapat diakses oleh Dekan dan Wakil Dekan.",
        });
    }
    return next();
}

function toDateOnlyStr(val) {
    if (!val) return null;
    if (val instanceof Date) {
        const y = val.getFullYear();
        const m = String(val.getMonth() + 1).padStart(2, "0");
        const d = String(val.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }
    return String(val).slice(0, 10);
}

function diffDays(laterDateStr, earlierDateStr) {
    if (!laterDateStr || !earlierDateStr) return 0;
    const a = new Date(`${laterDateStr}T00:00:00`);
    const b = new Date(`${earlierDateStr}T00:00:00`);
    if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
    return Math.floor((a.getTime() - b.getTime()) / (1000 * 60 * 60 * 24));
}

function getTodayStr() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(new Date());
}

/**
 * Menentukan daftar ID pegawai yang termasuk dalam cakupan hierarki viewer:
 * - Dekan (Level 1): seluruh pegawai di bawahnya (Level 2..5 + Dosen)
 * - Wakil Dekan I & II (Level 2): seluruh bawahan langsung via id_atasan (rekursif)
 *   serta garis koordinasi operasional Level 3 (Kepala Kantor), Level 4 (Kasi), Level 5 (Staff/Tendik).
 */
async function getSubordinateUserIds(connection, viewer) {
    const [allUsers] = await connection.execute(
        `SELECT p.id_pengguna, p.id_atasan, p.nama, j.nama_jabatan, r.nama_role, u.nama_unit
         FROM pengguna p
         LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         LEFT JOIN \`role\` r ON r.id_role = p.id_role
         LEFT JOIN unit_kerja u ON u.id_unit = p.id_unit
         WHERE p.status_akun = 'aktif'`
    );

    const viewerDef = getRoleDefinition(viewer);
    const viewerId = Number(viewer.id_pengguna);
    const allowedIds = new Set();

    if (viewerDef?.code === "LEVEL_1_DEKAN") {
        for (const u of allUsers) {
            if (Number(u.id_pengguna) === viewerId) continue;
            if (u.nama_role === "Superadmin") continue;
            allowedIds.add(Number(u.id_pengguna));
        }
        return allowedIds;
    }

    // Level 2 (Wakil Dekan I / II):
    // 1. Telusuri seluruh descendant langsung berdasarkan id_atasan (BFS)
    const childrenBySupervisor = new Map();
    for (const u of allUsers) {
        if (u.id_atasan) {
            const supId = Number(u.id_atasan);
            if (!childrenBySupervisor.has(supId)) childrenBySupervisor.set(supId, []);
            childrenBySupervisor.get(supId).push(Number(u.id_pengguna));
        }
    }
    const queue = [viewerId];
    while (queue.length > 0) {
        const curr = queue.shift();
        for (const childId of childrenBySupervisor.get(curr) || []) {
            if (!allowedIds.has(childId) && childId !== viewerId) {
                allowedIds.add(childId);
                queue.push(childId);
            }
        }
    }

    // 2. Tambahkan garis koordinasi operasional FTI di bawah Wadek (Level 3 Kepala Kantor, Level 4 Kasi, Level 5 Staff/Tendik)
    for (const u of allUsers) {
        const uid = Number(u.id_pengguna);
        if (uid === viewerId || u.nama_role === "Superadmin") continue;
        const lvl = getHierarchyLevel(u);
        if (lvl !== null && lvl >= 3) {
            allowedIds.add(uid);
        }
    }

    return allowedIds;
}

/**
 * Mengagregasi seluruh Catatan Disiplin (otomatis & read-only) dari:
 * 1. tugas_lewat_tenggat: tugas aktif (belum Selesai & bukan Dibatalkan/Ditolak) dengan tenggat < hari ini
 * 2. tugas_selesai_terlambat: tugas Selesai dengan tgl_selesai > tenggat
 * 3. presensi_terlambat: data presensi dengan jam_mulai melewati pukul 08:00 pada tgl_sesi (jika ada)
 */
async function collectDisciplineRecords(connection, viewer) {
    const allowedUserIds = await getSubordinateUserIds(connection, viewer);
    if (allowedUserIds.size === 0) return [];

    const todayStr = getTodayStr();
    const records = [];

    // 1 & 2. Ambil seluruh penugasan untuk menentukan pelaksana terakhir (leaf task pada rantai delegasi)
    const [tasks] = await connection.execute(
        `SELECT pg.id_penugasan, pg.id_pemberi, pg.id_penerima, pg.id_penugasan_asal,
                pg.deskripsi, pg.prioritas, pg.tenggat, pg.status, pg.persen_progres,
                pg.catatan_progres, pg.tgl_penugasan, pg.tgl_selesai,
                penerima.nama AS nama_pegawai,
                jpenerima.nama_jabatan AS nama_jabatan,
                rpenerima.nama_role AS nama_role,
                upenerima.nama_unit AS nama_unit,
                pemberi.nama AS nama_pemberi,
                jpemberi.nama_jabatan AS jabatan_pemberi
         FROM penugasan pg
         INNER JOIN pengguna penerima ON penerima.id_pengguna = pg.id_penerima
         INNER JOIN jabatan jpenerima ON jpenerima.id_jabatan = penerima.id_jabatan
         INNER JOIN \`role\` rpenerima ON rpenerima.id_role = penerima.id_role
         INNER JOIN unit_kerja upenerima ON upenerima.id_unit = penerima.id_unit
         INNER JOIN pengguna pemberi ON pemberi.id_pengguna = pg.id_pemberi
         INNER JOIN jabatan jpemberi ON jpemberi.id_jabatan = pemberi.id_jabatan
         WHERE pg.tenggat IS NOT NULL`
    );

    // Identifikasi tugas induk yang memiliki anak delegasi aktif (non-batal, non-tolak)
    // Agar keterlambatan rantai delegasi hanya dicatat sekali pada pelaksana terakhir (leaf)
    const parentsWithActiveChild = new Set();
    for (const t of tasks) {
        if (t.id_penugasan_asal && !["Dibatalkan", "Ditolak"].includes(t.status)) {
            parentsWithActiveChild.add(Number(t.id_penugasan_asal));
        }
    }

    for (const t of tasks) {
        if (parentsWithActiveChild.has(Number(t.id_penugasan))) continue;
        if (!allowedUserIds.has(Number(t.id_penerima))) continue;

        const tenggatStr = toDateOnlyStr(t.tenggat);
        if (!tenggatStr) continue;

        // A. Tugas Lewat Tenggat (belum selesai & bukan dibatalkan/ditolak, tenggat < hari ini)
        if (!["Selesai", "Dibatalkan", "Ditolak"].includes(t.status)) {
            const lateDays = diffDays(todayStr, tenggatStr);
            if (lateDays > 0) {
                records.push({
                    id: `task-overdue-${t.id_penugasan}`,
                    source_type: "penugasan",
                    source_id: t.id_penugasan,
                    kategori: "tugas_lewat_tenggat",
                    kategori_label: "Tugas Lewat Tenggat",
                    tanggal: tenggatStr,
                    tenggat: tenggatStr,
                    tgl_selesai: null,
                    id_pegawai: Number(t.id_penerima),
                    nama_pegawai: t.nama_pegawai,
                    nama_jabatan: t.nama_jabatan,
                    nama_role: t.nama_role,
                    nama_unit: t.nama_unit,
                    keterangan: t.deskripsi,
                    durasi_nilai: lateDays,
                    durasi_satuan: "hari",
                    durasi_label: `Terlambat ${lateDays} hari`,
                    detail: {
                        id_penugasan: t.id_penugasan,
                        status_tugas: t.status,
                        prioritas: t.prioritas,
                        persen_progres: Number(t.persen_progres || 0),
                        catatan_progres: t.catatan_progres || null,
                        tgl_penugasan: toDateOnlyStr(t.tgl_penugasan),
                        tenggat: tenggatStr,
                        nama_pemberi: t.nama_pemberi,
                        jabatan_pemberi: t.jabatan_pemberi,
                    },
                });
            }
        }

        // B. Tugas Selesai Terlambat (status Selesai & tgl_selesai > tenggat)
        if (t.status === "Selesai" && t.tgl_selesai) {
            const selesaiStr = toDateOnlyStr(t.tgl_selesai);
            const lateDays = diffDays(selesaiStr, tenggatStr);
            if (lateDays > 0) {
                records.push({
                    id: `task-late-done-${t.id_penugasan}`,
                    source_type: "penugasan",
                    source_id: t.id_penugasan,
                    kategori: "tugas_selesai_terlambat",
                    kategori_label: "Tugas Selesai Terlambat",
                    tanggal: selesaiStr,
                    tenggat: tenggatStr,
                    tgl_selesai: selesaiStr,
                    id_pegawai: Number(t.id_penerima),
                    nama_pegawai: t.nama_pegawai,
                    nama_jabatan: t.nama_jabatan,
                    nama_role: t.nama_role,
                    nama_unit: t.nama_unit,
                    keterangan: t.deskripsi,
                    durasi_nilai: lateDays,
                    durasi_satuan: "hari",
                    durasi_label: `Terlambat ${lateDays} hari`,
                    detail: {
                        id_penugasan: t.id_penugasan,
                        status_tugas: t.status,
                        prioritas: t.prioritas,
                        persen_progres: 100,
                        catatan_progres: t.catatan_progres || null,
                        tgl_penugasan: toDateOnlyStr(t.tgl_penugasan),
                        tenggat: tenggatStr,
                        tgl_selesai: selesaiStr,
                        nama_pemberi: t.nama_pemberi,
                        jabatan_pemberi: t.jabatan_pemberi,
                    },
                });
            }
        }
    }

    // 3. Keterlambatan Presensi (opsional & fault-tolerant jika tabel presensi kosong/belum terisi)
    try {
        const [presensiRows] = await connection.execute(
            `SELECT pr.id_presensi, pr.id_pengguna, pr.tgl_sesi, pr.nama_pegawai, pr.unit,
                    pr.shift, pr.mode_kerja, pr.jam_mulai, pr.jam_akhir,
                    TIMESTAMPDIFF(MINUTE, CONCAT(pr.tgl_sesi, ' 08:00:00'), pr.jam_mulai) AS menit_terlambat,
                    p.nama AS nama_user,
                    j.nama_jabatan,
                    r.nama_role,
                    u.nama_unit
             FROM presensi pr
             INNER JOIN pengguna p ON p.id_pengguna = pr.id_pengguna
             INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             INNER JOIN \`role\` r ON r.id_role = p.id_role
             INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
             WHERE pr.id_pengguna IS NOT NULL
               AND pr.jam_mulai IS NOT NULL
               AND TIMESTAMPDIFF(MINUTE, CONCAT(pr.tgl_sesi, ' 08:00:00'), pr.jam_mulai) > 0`
        );

        for (const pr of presensiRows) {
            if (!allowedUserIds.has(Number(pr.id_pengguna))) continue;
            const lateMinutes = Number(pr.menit_terlambat || 0);
            if (lateMinutes <= 0) continue;

            const tglSesi = toDateOnlyStr(pr.tgl_sesi);
            const jamMulaiStr = pr.jam_mulai ? String(pr.jam_mulai).replace("T", " ").slice(11, 16) : "-";

            records.push({
                id: `presensi-late-${pr.id_presensi}`,
                source_type: "presensi",
                source_id: pr.id_presensi,
                kategori: "presensi_terlambat",
                kategori_label: "Terlambat Presensi",
                tanggal: tglSesi,
                tenggat: tglSesi,
                tgl_selesai: null,
                id_pegawai: Number(pr.id_pengguna),
                nama_pegawai: pr.nama_user || pr.nama_pegawai,
                nama_jabatan: pr.nama_jabatan,
                nama_role: pr.nama_role,
                nama_unit: pr.nama_unit || pr.unit,
                keterangan: `Presensi masuk pukul ${jamMulaiStr} WIB (${pr.mode_kerja || "WFO"}${pr.shift ? ` · ${pr.shift}` : ""})`,
                durasi_nilai: lateMinutes,
                durasi_satuan: "menit",
                durasi_label: `Terlambat ${lateMinutes} menit`,
                detail: {
                    id_presensi: pr.id_presensi,
                    tgl_sesi: tglSesi,
                    jam_mulai: jamMulaiStr,
                    jam_akhir: pr.jam_akhir ? String(pr.jam_akhir).replace("T", " ").slice(11, 16) : "-",
                    shift: pr.shift || "Normal (08:00 WIB)",
                    mode_kerja: pr.mode_kerja || "WFO",
                    menit_terlambat: lateMinutes,
                },
            });
        }
    } catch (presensiErr) {
        // Jangan gagalkan endpoint jika tabel/kolom presensi belum tersedia
        console.warn("Info presensi tidak dapat dimuat untuk catatan disiplin:", presensiErr.message);
    }

    // 4. Pelanggaran Logbook Kesalahan Fatal (FR-04 Tahap 7C — otomatis dari validasi logbook)
    try {
        const [fatalRows] = await connection.execute(
            `SELECT d.id, d.user_id, d.source_type, d.source_id, d.category, d.description,
                    d.reported_by, d.event_date, d.created_at,
                    p.nama AS nama_pegawai,
                    j.nama_jabatan,
                    r.nama_role,
                    u.nama_unit,
                    rep.nama AS nama_pelapor,
                    jrep.nama_jabatan AS jabatan_pelapor
             FROM discipline_records d
             INNER JOIN pengguna p ON p.id_pengguna = d.user_id
             INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             INNER JOIN \`role\` r ON r.id_role = p.id_role
             INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
             LEFT JOIN pengguna rep ON rep.id_pengguna = d.reported_by
             LEFT JOIN jabatan jrep ON jrep.id_jabatan = rep.id_jabatan
             WHERE d.category = 'pelanggaran_logbook_fatal'`
        );

        for (const fr of fatalRows) {
            if (!allowedUserIds.has(Number(fr.user_id))) continue;
            const eventDateStr = toDateOnlyStr(fr.event_date || fr.created_at);
            records.push({
                id: `logbook-fatal-${fr.id}`,
                source_type: fr.source_type || "logbook",
                source_id: fr.source_id,
                kategori: "pelanggaran_logbook_fatal",
                kategori_label: "Pelanggaran Logbook Fatal",
                tanggal: eventDateStr,
                tenggat: eventDateStr,
                tgl_selesai: null,
                id_pegawai: Number(fr.user_id),
                nama_pegawai: fr.nama_pegawai,
                nama_jabatan: fr.nama_jabatan,
                nama_role: fr.nama_role,
                nama_unit: fr.nama_unit,
                keterangan: fr.description,
                durasi_nilai: 999,
                durasi_satuan: "fatal",
                durasi_label: "Kesalahan Fatal",
                detail: {
                    id_logbook: fr.source_id,
                    tanggal_kejadian: eventDateStr,
                    uraian_pelanggaran: fr.description,
                    nama_pelapor: fr.nama_pelapor || "Atasan Validator",
                    jabatan_pelapor: fr.jabatan_pelapor || "-",
                },
            });
        }
    } catch (fatalErr) {
        console.warn("Info discipline_records tidak dapat dimuat:", fatalErr.message);
    }

    // Urutkan dari yang paling terbaru
    records.sort((a, b) => {
        const cmp = (b.tanggal || "").localeCompare(a.tanggal || "");
        if (cmp !== 0) return cmp;
        return Number(b.durasi_nilai || 0) - Number(a.durasi_nilai || 0);
    });

    return records;
}

function applyFilters(records, query = {}) {
    const search = (query.search || "").trim().toLowerCase();
    const type = (query.type || "").trim().toLowerCase();
    const role = (query.role || "").trim().toLowerCase();
    const startDate = (query.start_date || "").trim();
    const endDate = (query.end_date || "").trim();

    return records.filter((item) => {
        if (type && type !== "semua" && type !== "all") {
            if (item.kategori.toLowerCase() !== type) return false;
        }
        if (role && role !== "semua" && role !== "all") {
            const matchRole =
                (item.nama_jabatan || "").toLowerCase().includes(role) ||
                (item.nama_role || "").toLowerCase().includes(role);
            if (!matchRole) return false;
        }
        if (startDate && item.tanggal && item.tanggal < startDate) {
            return false;
        }
        if (endDate && item.tanggal && item.tanggal > endDate) {
            return false;
        }
        if (search) {
            const hay = `${item.nama_pegawai || ""} ${item.nama_jabatan || ""} ${item.keterangan || ""} ${item.kategori_label || ""}`.toLowerCase();
            if (!hay.includes(search)) return false;
        }
        return true;
    });
}

// GET /api/catatan-disiplin (Pure Read-Only untuk Dekan & Wakil Dekan)
async function listCatatanDisiplin(req, res) {
    const connection = await db.getConnection();
    try {
        const allRecords = await collectDisciplineRecords(connection, req.user);
        const filtered = applyFilters(allRecords, req.query);

        // Daftar unik jabatan/role untuk mengisi dropdown filter di frontend
        const availableRoles = Array.from(
            new Set(allRecords.map((r) => r.nama_jabatan).filter(Boolean))
        ).sort();

        return res.json({
            data: filtered,
            total: filtered.length,
            available_roles: availableRoles,
            read_only: true,
        });
    } catch (error) {
        console.error("Gagal memuat catatan disiplin pegawai:", error);
        return res.status(500).json({ message: "Gagal memuat catatan disiplin pegawai." });
    } finally {
        connection.release();
    }
}

// GET /api/catatan-disiplin/summary (Ringkasan Kartu KPI Read-Only)
async function getCatatanDisiplinSummary(req, res) {
    const connection = await db.getConnection();
    try {
        const allRecords = await collectDisciplineRecords(connection, req.user);
        const filtered = applyFilters(allRecords, req.query);

        const tugasLewatTenggat = filtered.filter((r) => r.kategori === "tugas_lewat_tenggat").length;
        const tugasSelesaiTerlambat = filtered.filter((r) => r.kategori === "tugas_selesai_terlambat").length;
        const presensiTerlambat = filtered.filter((r) => r.kategori === "presensi_terlambat").length;
        const pelanggaranLogbookFatal = filtered.filter((r) => r.kategori === "pelanggaran_logbook_fatal").length;
        const pegawaiTerdampak = new Set(filtered.map((r) => r.id_pegawai)).size;

        return res.json({
            total_catatan: filtered.length,
            tugas_lewat_tenggat: tugasLewatTenggat,
            tugas_selesai_terlambat: tugasSelesaiTerlambat,
            presensi_terlambat: presensiTerlambat,
            pelanggaran_logbook_fatal: pelanggaranLogbookFatal,
            total_pelanggaran_logbook_fatal: pelanggaranLogbookFatal,
            pegawai_terdampak: pegawaiTerdampak,
            read_only: true,
        });
    } catch (error) {
        console.error("Gagal memuat ringkasan catatan disiplin:", error);
        return res.status(500).json({ message: "Gagal memuat ringkasan catatan disiplin." });
    } finally {
        connection.release();
    }
}

module.exports = {
    authorizeDekanWadek,
    listCatatanDisiplin,
    getCatatanDisiplinSummary,
};
