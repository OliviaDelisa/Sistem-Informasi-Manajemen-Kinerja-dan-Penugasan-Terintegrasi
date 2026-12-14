const db = require("../config/database");
const { appCache } = require("../utils/memoryCache");
const { catatAudit } = require("../services/auditService");
const { syncCompletedCommitteeTaskToLogbook } = require("./logbookModel");
const path = require("path");
const fs = require("fs/promises");

const EXCLUDED_ROLES = ["Superadmin", "Dekan / Wakil Dekan"];

async function findAll() {
    const [rows] = await db.execute("SELECT * FROM kepanitiaan ORDER BY periode_mulai DESC, id_kepanitiaan DESC");
    return rows;
}

async function create({ namaKegiatan, periodeMulai, periodeSelesai, dasarPenugasan, idPembuat }) {
    const [result] = await db.execute(
        `INSERT INTO kepanitiaan
            (nama_kegiatan, periode_mulai, periode_selesai, dasar_penugasan, id_pembuat)
         VALUES (?, ?, ?, ?, ?)`,
        [namaKegiatan, periodeMulai, periodeSelesai, dasarPenugasan || null, idPembuat],
    );
    return result.insertId;
}

async function findAllWithSummary() {
    const [rows] = await db.execute(
        `SELECT k.id_kepanitiaan AS id,
                k.nama_kegiatan AS namaKegiatan,
                DATE_FORMAT(k.periode_mulai, '%Y-%m-%d') AS periodeMulai,
                DATE_FORMAT(k.periode_selesai, '%Y-%m-%d') AS periodeSelesai,
                k.dasar_penugasan AS dasarPenugasan,
                COALESCE(k.jenis_dokumen, 'SK') AS jenisDokumen,
                k.nomor_sk AS nomorSk,
                k.konsideran,
                k.status_kepanitiaan AS statusKepanitiaan,
                (k.berkas_path IS NOT NULL) AS adaBerkas,
                pembuat.nama AS namaPembuat,
                (SELECT pk.nama FROM anggota_kepanitiaan ak
                   JOIN pengguna pk ON pk.id_pengguna = ak.id_pengguna
                  WHERE ak.id_kepanitiaan = k.id_kepanitiaan AND ak.peran = 'Ketua' LIMIT 1) AS namaKetua,
                COUNT(CASE WHEN a.status_respons <> 'ditolak' THEN 1 END) AS jumlahAnggota,
                COALESCE(SUM(a.status_respons = 'diterima'), 0) AS diterima,
                COALESCE(SUM(a.status_respons = 'menunggu'), 0) AS menunggu,
                COALESCE(SUM(a.status_respons = 'ditolak'), 0) AS ditolak
         FROM kepanitiaan k
         JOIN pengguna pembuat ON pembuat.id_pengguna = k.id_pembuat
         LEFT JOIN anggota_kepanitiaan a ON a.id_kepanitiaan = k.id_kepanitiaan
         GROUP BY k.id_kepanitiaan, pembuat.nama
         ORDER BY k.periode_mulai DESC, k.id_kepanitiaan DESC`,
    );
    return rows.map((row) => ({
        ...row,
        adaBerkas: Boolean(Number(row.adaBerkas)),
        jumlahAnggota: Number(row.jumlahAnggota),
        diterima: Number(row.diterima),
        menunggu: Number(row.menunggu),
        ditolak: Number(row.ditolak),
    }));
}

async function findDetail(idKepanitiaan) {
    const [[kepanitiaan]] = await db.execute(
        `SELECT k.id_kepanitiaan AS id,
                k.nama_kegiatan AS namaKegiatan,
                DATE_FORMAT(k.periode_mulai, '%Y-%m-%d') AS periodeMulai,
                DATE_FORMAT(k.periode_selesai, '%Y-%m-%d') AS periodeSelesai,
                k.dasar_penugasan AS dasarPenugasan,
                COALESCE(k.jenis_dokumen, 'SK') AS jenisDokumen,
                k.nomor_sk AS nomorSk,
                k.konsideran,
                k.status_kepanitiaan AS statusKepanitiaan,
                k.berkas_nama_asli AS berkasNama,
                k.sk_mime_type AS skMimeType,
                (k.berkas_path IS NOT NULL) AS adaBerkas,
                pembuat.nama AS namaPembuat
         FROM kepanitiaan k
         JOIN pengguna pembuat ON pembuat.id_pengguna = k.id_pembuat
         WHERE k.id_kepanitiaan = ?`,
        [idKepanitiaan],
    );
    if (!kepanitiaan) return null;
    const [anggota] = await db.execute(
        `SELECT a.id_anggota AS id,
                a.id_pengguna AS idPengguna,
                p.nama,
                COALESCE(j.nama_jabatan, '-') AS jabatan,
                COALESCE(u.nama_unit, '-') AS unit,
                a.peran,
                a.status_respons AS statusRespons,
                a.alasan_penolakan AS alasanPenolakan,
                DATE_FORMAT(a.tgl_respons, '%d %b %Y %H:%i') AS tglRespons
         FROM anggota_kepanitiaan a
         JOIN pengguna p ON p.id_pengguna = a.id_pengguna
         LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         LEFT JOIN unit_kerja u ON u.id_unit = p.id_unit
         WHERE a.id_kepanitiaan = ?
         ORDER BY (a.peran = 'Ketua') DESC, a.id_anggota`,
        [idKepanitiaan],
    );
    const tugas = await findTugas(idKepanitiaan);
    return { ...kepanitiaan, adaBerkas: Boolean(Number(kepanitiaan.adaBerkas)), anggota, tugas };
}

async function findBerkas(idKepanitiaan) {
    const [[row]] = await db.execute(
        "SELECT berkas_nama_asli, berkas_path, sk_mime_type, berkas_data FROM kepanitiaan WHERE id_kepanitiaan = ?",
        [idKepanitiaan],
    );
    return row || null;
}

async function findCandidates() {
    const [rows] = await db.execute(
        `SELECT p.id_pengguna AS id, p.nama,
                COALESCE(j.nama_jabatan, '-') AS jabatan,
                COALESCE(u.nama_unit, '-') AS unit,
                r.nama_role AS role
         FROM pengguna p
         JOIN \`role\` r ON r.id_role = p.id_role
         LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         LEFT JOIN unit_kerja u ON u.id_unit = p.id_unit
         WHERE p.status_akun = 'aktif' AND r.nama_role NOT IN (?, ?)
         ORDER BY p.nama`,
        EXCLUDED_ROLES,
    );
    return rows;
}

async function findEligibleUserIds(ids) {
    if (!ids.length) return [];
    const marks = ids.map(() => "?").join(", ");
    const [rows] = await db.execute(
        `SELECT p.id_pengguna
         FROM pengguna p JOIN \`role\` r ON r.id_role = p.id_role
         WHERE p.status_akun = 'aktif' AND r.nama_role NOT IN (?, ?)
           AND p.id_pengguna IN (${marks})`,
        [...EXCLUDED_ROLES, ...ids],
    );
    return rows.map((row) => Number(row.id_pengguna));
}

async function createWithMembers({
    namaKegiatan,
    periodeMulai,
    periodeSelesai,
    dasarPenugasan,
    jenisDokumen = "SK",
    nomorSk = null,
    konsideran = null,
    idPembuat,
    berkas,
    anggota,
    submissionId = null,
}) {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const effectiveNomorSk = nomorSk || dasarPenugasan || null;
        const effectiveDasar = dasarPenugasan || nomorSk || null;
        const [result] = await connection.execute(
            `INSERT INTO kepanitiaan
                (nama_kegiatan, periode_mulai, periode_selesai, dasar_penugasan, jenis_dokumen, nomor_sk, konsideran,
                 berkas_nama_asli, berkas_path, berkas_ukuran, sk_mime_type, berkas_data, id_pembuat)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                namaKegiatan,
                periodeMulai,
                periodeSelesai,
                effectiveDasar,
                jenisDokumen || "SK",
                effectiveNomorSk,
                konsideran || null,
                berkas?.namaAsli || null,
                berkas?.path || null,
                berkas?.ukuran || null,
                berkas?.mimeType || null,
                berkas?.buffer || null,
                idPembuat,
            ],
        );
        const idKepanitiaan = result.insertId;
        for (const member of anggota) {
            await connection.execute(
                `INSERT INTO anggota_kepanitiaan (id_kepanitiaan, id_pengguna, peran)
                 VALUES (?, ?, ?)`,
                [idKepanitiaan, member.idPengguna, member.peran],
            );
        }
        if (submissionId) {
            await connection.execute(
                `UPDATE pengajuan_sk_kepanitiaan
                 SET status = 'processed',
                     id_kepanitiaan = ?,
                     processed_at = NOW()
                 WHERE id_pengajuan = ?`,
                [idKepanitiaan, submissionId],
            );
        }
        await catatAudit({
            id_pengguna: idPembuat, jenis_aktivitas: "TAMBAH_KEPANITIAAN",
            objek_diubah: "kepanitiaan", id_objek: idKepanitiaan,
            data_sesudah: {
                nama_kegiatan: namaKegiatan, periode_mulai: periodeMulai, periode_selesai: periodeSelesai,
                jenis_dokumen: jenisDokumen || "SK", dasar_penugasan: effectiveDasar, nomor_sk: effectiveNomorSk,
                konsideran: konsideran || null, jumlah_anggota: anggota.length, nama_berkas: berkas?.namaAsli || null,
            },
            keterangan: `Membuat kepanitiaan ${namaKegiatan} (${jenisDokumen || "SK"}) dengan ${anggota.length} anggota.`,
        }, connection);
        await connection.commit();
        return idKepanitiaan;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

// Tahap 6 (#51) & Tahap 7D: Model Pengajuan Kepanitiaan oleh Dekan ke Kepala Kantor (dokumen opsional)
async function createPengajuanSk({
    namaKepanitiaan = null,
    jenisDokumen = "SK",
    konsideran = null,
    tanggalMulai = null,
    tanggalSelesai = null,
    skFilePath = null,
    skFileName = null,
    skMimeType = null,
    skFileSize = null,
    catatanDekan = null,
    submittedBy,
}) {
    const [result] = await db.execute(
        `INSERT INTO pengajuan_sk_kepanitiaan
            (nama_kepanitiaan, jenis_dokumen, konsideran, tanggal_mulai, tanggal_selesai,
             sk_file_path, sk_file_name, sk_mime_type, sk_file_size, catatan_dekan, submitted_by, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'menunggu_penyusunan_anggota')`,
        [
            namaKepanitiaan || null,
            jenisDokumen || "SK",
            konsideran || null,
            tanggalMulai || null,
            tanggalSelesai || null,
            skFilePath || null,
            skFileName || null,
            skMimeType || null,
            skFileSize || null,
            catatanDekan || null,
            submittedBy,
        ],
    );
    return result.insertId;
}

async function listPengajuanSk({ submittedBy = null, status = null } = {}) {
    const conditions = [];
    const params = [];
    if (submittedBy) {
        conditions.push("ps.submitted_by = ?");
        params.push(submittedBy);
    }
    if (status && status !== "all" && status !== "semua") {
        if (status === "pending_admin" || status === "menunggu_penyusunan_anggota") {
            conditions.push("ps.status IN ('pending_admin', 'menunggu_penyusunan_anggota')");
        } else {
            conditions.push("ps.status = ?");
            params.push(status);
        }
    }
    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows] = await db.execute(
        `SELECT ps.id_pengajuan AS id,
                ps.nama_kepanitiaan AS namaPengajuan,
                COALESCE(ps.jenis_dokumen, 'SK') AS jenisDokumen,
                ps.konsideran,
                DATE_FORMAT(ps.tanggal_mulai, '%Y-%m-%d') AS tanggalMulai,
                DATE_FORMAT(ps.tanggal_selesai, '%Y-%m-%d') AS tanggalSelesai,
                ps.sk_file_path AS skFilePath,
                ps.sk_file_name AS skFileName,
                ps.sk_mime_type AS skMimeType,
                ps.sk_file_size AS skFileSize,
                ps.catatan_dekan AS catatanDekan,
                ps.submitted_by AS submittedBy,
                ps.status,
                ps.id_kepanitiaan AS idKepanitiaan,
                DATE_FORMAT(ps.created_at, '%Y-%m-%d %H:%i') AS createdAt,
                DATE_FORMAT(ps.processed_at, '%Y-%m-%d %H:%i') AS processedAt,
                p.nama AS namaPengaju,
                COALESCE(j.nama_jabatan, 'Dekan') AS jabatanPengaju,
                COALESCE(k.nama_kegiatan, ps.nama_kepanitiaan) AS namaKepanitiaan
         FROM pengajuan_sk_kepanitiaan ps
         JOIN pengguna p ON p.id_pengguna = ps.submitted_by
         LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         LEFT JOIN kepanitiaan k ON k.id_kepanitiaan = ps.id_kepanitiaan
         ${whereClause}
         ORDER BY (ps.status IN ('pending_admin', 'menunggu_penyusunan_anggota')) DESC, ps.created_at DESC, ps.id_pengajuan DESC`,
        params,
    );
    return rows;
}

async function findPengajuanSkById(idPengajuan) {
    const [[row]] = await db.execute(
        `SELECT ps.id_pengajuan AS id,
                ps.nama_kepanitiaan AS namaKepanitiaan,
                COALESCE(ps.jenis_dokumen, 'SK') AS jenisDokumen,
                ps.konsideran,
                DATE_FORMAT(ps.tanggal_mulai, '%Y-%m-%d') AS tanggalMulai,
                DATE_FORMAT(ps.tanggal_selesai, '%Y-%m-%d') AS tanggalSelesai,
                ps.sk_file_path AS skFilePath,
                ps.sk_file_name AS skFileName,
                ps.sk_mime_type AS skMimeType,
                ps.sk_file_size AS skFileSize,
                ps.catatan_dekan AS catatanDekan,
                ps.submitted_by AS submittedBy,
                ps.status,
                ps.id_kepanitiaan AS idKepanitiaan,
                DATE_FORMAT(ps.created_at, '%Y-%m-%d %H:%i') AS createdAt,
                p.nama AS namaPengaju
         FROM pengajuan_sk_kepanitiaan ps
         JOIN pengguna p ON p.id_pengguna = ps.submitted_by
         WHERE ps.id_pengajuan = ?
         LIMIT 1`,
        [idPengajuan],
    );
    return row || null;
}

async function findForUser(idPengguna) {
    const [rows] = await db.execute(
        `SELECT k.id_kepanitiaan AS id,
                k.nama_kegiatan AS namaKegiatan,
                DATE_FORMAT(k.periode_mulai, '%Y-%m-%d') AS periodeMulai,
                DATE_FORMAT(k.periode_selesai, '%Y-%m-%d') AS periodeSelesai,
                k.dasar_penugasan AS dasarPenugasan,
                COALESCE(k.jenis_dokumen, 'SK') AS jenisDokumen,
                k.nomor_sk AS nomorSk,
                k.konsideran,
                k.status_kepanitiaan AS statusKepanitiaan,
                (k.berkas_path IS NOT NULL) AS adaBerkas,
                pembuat.nama AS namaPembuat,
                (SELECT pk.nama FROM anggota_kepanitiaan ak
                   JOIN pengguna pk ON pk.id_pengguna = ak.id_pengguna
                  WHERE ak.id_kepanitiaan = k.id_kepanitiaan AND ak.peran = 'Ketua' LIMIT 1) AS namaKetua,
                (SELECT COUNT(*) FROM anggota_kepanitiaan x
                  WHERE x.id_kepanitiaan = k.id_kepanitiaan
                    AND x.status_respons <> 'ditolak') AS jumlahAnggota,
                me.peran,
                me.status_respons AS statusRespons,
                me.alasan_penolakan AS alasanPenolakan,
                DATE_FORMAT(me.tgl_respons, '%d %b %Y %H:%i') AS tglRespons
         FROM anggota_kepanitiaan me
         JOIN kepanitiaan k ON k.id_kepanitiaan = me.id_kepanitiaan
         JOIN pengguna pembuat ON pembuat.id_pengguna = k.id_pembuat
         WHERE me.id_pengguna = ?
         ORDER BY (me.status_respons = 'menunggu') DESC, k.periode_mulai DESC, k.id_kepanitiaan DESC`,
        [idPengguna],
    );
    return rows.map((row) => ({
        ...row,
        adaBerkas: Boolean(Number(row.adaBerkas)),
        jumlahAnggota: Number(row.jumlahAnggota),
    }));
}

async function findMember(idKepanitiaan, idPengguna) {
    const [[row]] = await db.execute(
        `SELECT peran, status_respons AS statusRespons
         FROM anggota_kepanitiaan
         WHERE id_kepanitiaan = ? AND id_pengguna = ?`,
        [idKepanitiaan, idPengguna],
    );
    return row || null;
}

async function countPending(idPengguna) {
    const [[row]] = await db.execute(
        `SELECT COUNT(*) AS jumlah FROM anggota_kepanitiaan
         WHERE id_pengguna = ? AND status_respons = 'menunggu'`,
        [idPengguna],
    );
    return Number(row.jumlah);
}

async function respond({ idKepanitiaan, idPengguna, status, alasan }) {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [result] = await connection.execute(
            `UPDATE anggota_kepanitiaan
                SET status_respons = ?, alasan_penolakan = ?, tgl_respons = NOW()
              WHERE id_kepanitiaan = ? AND id_pengguna = ? AND status_respons = 'menunggu'`,
            [status, status === "ditolak" ? alasan : null, idKepanitiaan, idPengguna],
        );
        if (result.affectedRows) {
            await catatAudit({
                id_pengguna: idPengguna, jenis_aktivitas: "RESPONS_KEPANITIAAN",
                objek_diubah: "kepanitiaan", id_objek: idKepanitiaan,
                data_sebelum: { status_respons: "menunggu" },
                data_sesudah: { status_respons: status, alasan_penolakan: status === "ditolak" ? alasan : null },
                keterangan: `${status === "diterima" ? "Menerima" : "Menolak"} penugasan kepanitiaan #${idKepanitiaan}.`,
            }, connection);
        }
        await connection.commit();
        return result.affectedRows;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

function statusError(statusCode, message) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
}

async function addMember({ idKepanitiaan, idPengguna, peran, idPengundang }) {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [[kepanitiaan]] = await connection.execute(
            "SELECT status_kepanitiaan FROM kepanitiaan WHERE id_kepanitiaan = ? FOR UPDATE",
            [idKepanitiaan],
        );
        if (!kepanitiaan) throw statusError(404, "Kepanitiaan tidak ditemukan.");
        if (kepanitiaan.status_kepanitiaan === "selesai") {
            throw statusError(409, "Anggota tidak dapat ditambahkan ke kepanitiaan yang sudah selesai.");
        }

        const [[existing]] = await connection.execute(
            `SELECT peran, status_respons AS statusRespons
             FROM anggota_kepanitiaan
             WHERE id_kepanitiaan = ? AND id_pengguna = ?
             FOR UPDATE`,
            [idKepanitiaan, idPengguna],
        );
        if (existing && existing.statusRespons !== "ditolak") {
            throw statusError(409, "Pengguna ini sudah menjadi anggota atau sedang menunggu respons.");
        }

        if (["Ketua", "Wakil Ketua", "Sekretaris", "Bendahara"].includes(peran)) {
            const [[peranAktif]] = await connection.execute(
                `SELECT id_anggota
                 FROM anggota_kepanitiaan
                 WHERE id_kepanitiaan = ? AND peran = ? AND status_respons <> 'ditolak'
                 LIMIT 1
                 FOR UPDATE`,
                [idKepanitiaan, peran],
            );
            if (peranAktif) {
                throw statusError(
                    409,
                    `Peran ${peran} sudah terisi (diterima atau masih menunggu respons) dan hanya boleh diisi oleh satu orang.`,
                );
            }
        }

        if (existing) {
            await connection.execute(
                `UPDATE anggota_kepanitiaan
                 SET peran = ?, status_respons = 'menunggu', alasan_penolakan = NULL, tgl_respons = NULL
                 WHERE id_kepanitiaan = ? AND id_pengguna = ?`,
                [peran, idKepanitiaan, idPengguna],
            );
        } else {
            await connection.execute(
                `INSERT INTO anggota_kepanitiaan (id_kepanitiaan, id_pengguna, peran)
                 VALUES (?, ?, ?)`,
                [idKepanitiaan, idPengguna, peran],
            );
        }

        await catatAudit({
            id_pengguna: idPengundang, jenis_aktivitas: existing ? "UNDANG_ULANG_ANGGOTA" : "TAMBAH_ANGGOTA_KEPANITIAAN",
            objek_diubah: "kepanitiaan", id_objek: idKepanitiaan,
            data_sebelum: existing ? { id_pengguna: idPengguna, peran: existing.peran, status_respons: existing.statusRespons } : null,
            data_sesudah: { id_pengguna: idPengguna, peran, status_respons: "menunggu" },
            keterangan: `${existing ? "Mengundang ulang" : "Mengundang"} pengguna #${idPengguna} sebagai ${peran} pada kepanitiaan #${idKepanitiaan}.`,
        }, connection);
        await connection.commit();
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

async function findAcceptedMembers(idKepanitiaan) {
    const [rows] = await db.execute(
        `SELECT a.id_pengguna AS idPengguna, p.nama,
                COALESCE(j.nama_jabatan, '-') AS jabatan, a.peran
         FROM anggota_kepanitiaan a
         JOIN pengguna p ON p.id_pengguna = a.id_pengguna
         LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         WHERE a.id_kepanitiaan = ? AND a.status_respons = 'diterima' AND p.status_akun = 'aktif'
         ORDER BY (a.peran = 'Ketua') DESC, p.nama`,
        [idKepanitiaan],
    );
    return rows.map((row) => ({ ...row, idPengguna: Number(row.idPengguna) }));
}

async function findTugas(idKepanitiaan, idPenerima = null) {
    const params = [idKepanitiaan];
    let filter = "";
    if (idPenerima) {
        filter = " AND pg.id_penerima = ?";
        params.push(idPenerima);
    }
    const [rows] = await db.execute(
        `SELECT pg.id_penugasan AS id,
                pg.id_penerima AS idPenerima,
                penerima.nama AS namaPenerima,
                pemberi.nama AS namaPemberi,
                pg.deskripsi,
                pg.rincian_tugas AS rincianTugasRaw,
                pg.prioritas,
                DATE_FORMAT(pg.tenggat, '%Y-%m-%d') AS tenggat,
                DATE_FORMAT(pg.tgl_penugasan, '%Y-%m-%d') AS tglPenugasan,
                pg.status,
                pg.persen_progres AS persenProgres,
                pg.catatan_progres AS catatanProgres
         FROM penugasan pg
         JOIN pengguna penerima ON penerima.id_pengguna = pg.id_penerima
         JOIN pengguna pemberi ON pemberi.id_pengguna = pg.id_pemberi
         WHERE pg.id_kepanitiaan = ?${filter}
         ORDER BY pg.id_penugasan DESC`,
        params,
    );
    return rows.map((row) => {
        let rincianTugas = [];
        if (row.rincianTugasRaw) {
            try {
                const parsed =
                    typeof row.rincianTugasRaw === "string"
                        ? JSON.parse(row.rincianTugasRaw)
                        : row.rincianTugasRaw;
                if (Array.isArray(parsed)) {
                    rincianTugas = parsed.map((x) => String(x || "").trim()).filter(Boolean);
                }
            } catch (_) {
                rincianTugas = [];
            }
        }
        const { rincianTugasRaw, ...rest } = row;
        return {
            ...rest,
            rincianTugas,
            task_items: rincianTugas,
            idPenerima: Number(row.idPenerima),
            persenProgres: Number(row.persenProgres),
        };
    });
}

async function findTugasById(idPenugasan) {
    const [[row]] = await db.execute(
        "SELECT id_penerima, id_kepanitiaan FROM penugasan WHERE id_penugasan = ?",
        [idPenugasan],
    );
    if (!row) return null;
    return {
        idPenerima: Number(row.id_penerima),
        idKepanitiaan: row.id_kepanitiaan === null ? null : Number(row.id_kepanitiaan),
    };
}

async function createTugas({ idKepanitiaan, idPemberi, namaPemberi, idPenerima, deskripsi, rincianTugas = null, prioritas, tenggat }) {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [[kepanitiaan]] = await connection.execute(
            "SELECT nama_kegiatan FROM kepanitiaan WHERE id_kepanitiaan = ?",
            [idKepanitiaan],
        );
        if (!kepanitiaan) throw statusError(404, "Kepanitiaan tidak ditemukan.");

        const rincianJson = Array.isArray(rincianTugas) && rincianTugas.length > 0
            ? JSON.stringify(rincianTugas)
            : null;

        const [result] = await connection.execute(
            `INSERT INTO penugasan
                (id_pemberi, id_penerima, id_kepanitiaan, deskripsi, rincian_tugas, prioritas, tenggat,
                 status, persen_progres, tgl_respons, tgl_penugasan)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'Diterima', 0, NOW(), CURRENT_DATE)`,
            [idPemberi, idPenerima, idKepanitiaan, deskripsi, rincianJson, prioritas, tenggat],
        );
        const idPenugasan = result.insertId;

        await connection.execute(
            `INSERT INTO riwayat_penugasan
                (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
             VALUES (?, ?, NULL, 'Diterima', 0, ?, NOW())`,
            [idPenugasan, idPemberi, `Tugas kepanitiaan "${kepanitiaan.nama_kegiatan}" diberikan oleh Ketua ${namaPemberi}`],
        );

        await connection.execute(
            `INSERT INTO audit_trail
                (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sesudah, keterangan)
             VALUES (?, 'CREATE_TUGAS_KEPANITIAAN', 'PENUGASAN', ?, ?, ?)`,
            [
                idPemberi,
                idPenugasan,
                JSON.stringify({ idKepanitiaan, idPenerima, deskripsi, prioritas, tenggat, status: "Diterima" }),
                `Ketua memberi tugas kepanitiaan #${idPenugasan}`,
            ],
        );

        await connection.commit();
        return idPenugasan;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

async function updateProgresTugas({ idPenugasan, idKepanitiaan, idPengguna, persen, catatan, bukti }) {
    const connection = await db.getConnection();
    let syncedLogbook = null;
    let savedProof = null;
    try {
        await connection.beginTransaction();
        const [[task]] = await connection.execute(
            "SELECT status, persen_progres FROM penugasan WHERE id_penugasan = ? FOR UPDATE",
            [idPenugasan],
        );
        if (!task || !["Diterima", "Dikerjakan"].includes(task.status)) {
            throw statusError(409, "Hanya tugas berstatus 'Diterima' atau 'Dikerjakan' yang dapat diperbarui progresnya.");
        }
        const currentProgres = Number(task.persen_progres || 0);
        if (persen < currentProgres) {
            throw statusError(400, `Progres tidak dapat diturunkan dari ${currentProgres}% menjadi ${persen}%.`);
        }
        const statusBaru = persen === 100 ? "Selesai" : "Dikerjakan";

        if (bukti?.berkasDataBase64 && bukti?.jenisBerkas) {
            const mimeMap = {
                "application/pdf": ".pdf",
                "image/jpeg": ".jpg",
                "image/jpg": ".jpg",
                "image/png": ".png",
                "image/webp": ".webp",
                "application/msword": ".doc",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
            };
            const ext = mimeMap[String(bukti.jenisBerkas).toLowerCase().trim()];
            if (!ext) {
                throw statusError(400, "Format bukti progres harus berupa PDF, DOC, DOCX, JPG, PNG, atau WEBP.");
            }
            const rawBase64 = String(bukti.berkasDataBase64).replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
            const buf = Buffer.from(rawBase64, "base64");
            if (!buf.length || buf.length > 5 * 1024 * 1024) {
                throw statusError(400, "Ukuran bukti progres maksimal 5 MB.");
            }
            const originalName = String(bukti.berkasNama || `bukti-progres-${idPenugasan}${ext}`)
                .replace(/[\r\n"]/g, "_")
                .slice(0, 200);
            const safeBase = path
                .basename(originalName, path.extname(originalName))
                .replace(/[^a-zA-Z0-9_-]/g, "_")
                .slice(0, 40) || `progres-${idPenugasan}`;
            const filename = `${Date.now()}-${idPenugasan}-${safeBase}${ext}`;
            const dir = path.join(__dirname, "..", "uploads", "progres");
            await fs.mkdir(dir, { recursive: true });
            const diskPath = path.join(dir, filename);
            await fs.writeFile(diskPath, buf);
            savedProof = { buktiUrl: `/uploads/progres/${filename}`, buktiNama: originalName, diskPath, buffer: buf };
        }

        if (statusBaru === "Selesai") {
            await connection.execute(
                `UPDATE penugasan
                 SET persen_progres = 100, catatan_progres = ?, status = 'Selesai', tgl_selesai = CURRENT_DATE
                 WHERE id_penugasan = ?`,
                [catatan || null, idPenugasan],
            );
        } else {
            await connection.execute(
                `UPDATE penugasan
                 SET persen_progres = ?, catatan_progres = ?, status = 'Dikerjakan'
                 WHERE id_penugasan = ?`,
                [persen, catatan || null, idPenugasan],
            );
        }

        await connection.execute(
            `INSERT INTO riwayat_penugasan
                (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, bukti_url, bukti_nama, bukti_data, waktu_perubahan)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
            [
                idPenugasan,
                idPengguna,
                task.status,
                statusBaru,
                persen,
                catatan || `Pembaruan progres ke ${persen}%`,
                savedProof?.buktiUrl || null,
                savedProof?.buktiNama || null,
                savedProof?.buffer || null,
            ],
        );

        await connection.execute(
            `INSERT INTO audit_trail
                (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sebelum, data_sesudah, keterangan)
             VALUES (?, 'UPDATE_PROGRES_TUGAS_KEPANITIAAN', 'PENUGASAN', ?, ?, ?, ?)`,
            [
                idPengguna,
                idPenugasan,
                JSON.stringify({ status: task.status, persen_progres: task.persen_progres }),
                JSON.stringify({ status: statusBaru, persen_progres: persen, catatan, bukti_nama: savedProof?.buktiNama || null }),
                `Memperbarui progres tugas kepanitiaan #${idPenugasan} menjadi ${persen}% (${statusBaru})`,
            ],
        );

        if (statusBaru === "Selesai") {
            const rawMime = String(bukti?.jenisBerkas || "").toLowerCase().trim();
            const normalizedMime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
            const logbookBukti =
                bukti &&
                ["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(normalizedMime)
                    ? { ...bukti, jenisBerkas: normalizedMime }
                    : null;
            syncedLogbook = await syncCompletedCommitteeTaskToLogbook(connection, {
                idKepanitiaan, idTugas: idPenugasan, idPengguna, catatanProgres: catatan, bukti: logbookBukti,
            });
            if (!syncedLogbook.synced) throw statusError(409, "Tugas tidak dapat dicatat ke Logbook Kepanitiaan.");
        }

        await connection.commit();
        appCache.invalidatePrefix("penugasan:user:");
        return { status: statusBaru, persenProgres: persen, syncedLogbookId: syncedLogbook?.idLogbook ?? null };
    } catch (error) {
        await connection.rollback();
        if (syncedLogbook?.savedImagePath) await fs.unlink(syncedLogbook.savedImagePath).catch(() => {});
        if (savedProof?.diskPath) await fs.unlink(savedProof.diskPath).catch(() => {});
        throw error;
    } finally {
        connection.release();
    }
}

async function isSelesai(idKepanitiaan) {
    const [[row]] = await db.execute(
        "SELECT status_kepanitiaan FROM kepanitiaan WHERE id_kepanitiaan = ?",
        [idKepanitiaan],
    );
    return row ? row.status_kepanitiaan === "selesai" : null;
}

async function countUnvalidatedLogbooks(idKepanitiaan) {
    const [[row]] = await db.execute(
        `SELECT COUNT(*) AS jumlah FROM logbook
         WHERE id_kepanitiaan = ? AND status <> 'divalidasi'`,
        [idKepanitiaan],
    );
    return Number(row?.jumlah || 0);
}

async function tutup({ idKepanitiaan, idPengguna, namaPenutup }) {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [[row]] = await connection.execute(
            "SELECT status_kepanitiaan FROM kepanitiaan WHERE id_kepanitiaan = ? FOR UPDATE",
            [idKepanitiaan],
        );
        if (!row) throw statusError(404, "Kepanitiaan tidak ditemukan.");
        if (row.status_kepanitiaan === "selesai") throw statusError(409, "Kepanitiaan ini sudah diselesaikan.");

        const [[hitung]] = await connection.execute(
            `SELECT COUNT(*) AS jumlah FROM penugasan
             WHERE id_kepanitiaan = ? AND status NOT IN ('Selesai', 'Dibatalkan')`,
            [idKepanitiaan],
        );
        const belum = Number(hitung.jumlah);
        if (belum > 0) {
            throw statusError(409, `Masih ada ${belum} tugas yang belum selesai. Selesaikan semua tugas terlebih dahulu.`);
        }

        const [[hitungLogbook]] = await connection.execute(
            `SELECT COUNT(*) AS jumlah FROM logbook
             WHERE id_kepanitiaan = ? AND status <> 'divalidasi'`,
            [idKepanitiaan],
        );
        const logbookBelumValidasi = Number(hitungLogbook.jumlah);
        if (logbookBelumValidasi > 0) {
            throw statusError(
                409,
                `Masih ada ${logbookBelumValidasi} logbook kepanitiaan yang belum divalidasi atau masih dalam proses revisi. Selesaikan validasi seluruh logbook terlebih dahulu.`,
            );
        }

        await connection.execute(
            `UPDATE kepanitiaan
             SET status_kepanitiaan = 'selesai', tgl_ditutup = NOW(), id_penutup = ?
             WHERE id_kepanitiaan = ?`,
            [idPengguna, idKepanitiaan],
        );
        await connection.execute(
            `INSERT INTO audit_trail (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sesudah, keterangan)
             VALUES (?, 'TUTUP_KEPANITIAAN', 'KEPANITIAAN', ?, ?, ?)`,
            [
                idPengguna,
                idKepanitiaan,
                JSON.stringify({ status_kepanitiaan: "selesai" }),
                `Kepanitiaan #${idKepanitiaan} diselesaikan oleh ${namaPenutup}`,
            ],
        );
        await connection.commit();
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

async function updatePengajuanSk(idPengajuan, { skFilePath = null, skFileName = null, skMimeType = null, skFileSize = null, catatanDekan = null }) {
    if (skFilePath) {
        await db.execute(
            `UPDATE pengajuan_sk_kepanitiaan
             SET sk_file_path = ?,
                 sk_file_name = ?,
                 sk_mime_type = ?,
                 sk_file_size = ?,
                 catatan_dekan = ?
             WHERE id_pengajuan = ? AND status IN ('pending_admin', 'menunggu_penyusunan_anggota')`,
            [skFilePath, skFileName, skMimeType, skFileSize || null, catatanDekan || null, idPengajuan],
        );
    } else {
        await db.execute(
            `UPDATE pengajuan_sk_kepanitiaan
             SET catatan_dekan = ?
             WHERE id_pengajuan = ? AND status IN ('pending_admin', 'menunggu_penyusunan_anggota')`,
            [catatanDekan || null, idPengajuan],
        );
    }
}

async function deletePengajuanSk(idPengajuan) {
    const [result] = await db.execute(
        `DELETE FROM pengajuan_sk_kepanitiaan WHERE id_pengajuan = ? AND status IN ('pending_admin', 'menunggu_penyusunan_anggota')`,
        [idPengajuan],
    );
    return result.affectedRows;
}

module.exports = {
    findAll, create, findAllWithSummary, findDetail, findBerkas,
    findCandidates, findEligibleUserIds, createWithMembers,
    createPengajuanSk, listPengajuanSk, findPengajuanSkById, updatePengajuanSk, deletePengajuanSk,
    findForUser, findMember, countPending, respond,
    addMember, findAcceptedMembers, findTugas, findTugasById, createTugas, updateProgresTugas,
    isSelesai, countUnvalidatedLogbooks, tutup,
};
