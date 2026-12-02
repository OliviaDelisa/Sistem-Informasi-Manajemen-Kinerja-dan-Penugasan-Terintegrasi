const db = require("../config/database");
const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

const uploadRoot = path.resolve(__dirname, "..", "uploads");
const logbookImageDirectory = path.join(uploadRoot, "logbook");
const maxEvidenceBytes = 5 * 1024 * 1024;

function decodeLogbookImage(data, mimeType) {
    const allowedMimeTypes = new Set(["image/jpeg", "image/png", "application/pdf"]);
    if (!allowedMimeTypes.has(mimeType)) {
        const error = new Error("Bukti logbook harus berformat JPG, JPEG, PNG, atau PDF.");
        error.statusCode = 400;
        throw error;
    }
    if (typeof data !== "string" || !data || data.length > Math.ceil(maxEvidenceBytes * 4 / 3) + 8) {
        const error = new Error("Berkas bukti wajib diisi dan ukurannya maksimal 5 MB.");
        error.statusCode = 400;
        throw error;
    }

    const base64 = data.replace(/^data:(?:image\/(?:jpeg|png)|application\/pdf);base64,/i, "");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
        const error = new Error("Data gambar tidak valid.");
        error.statusCode = 400;
        throw error;
    }
    const buffer = Buffer.from(base64, "base64");
    const isJpeg = mimeType === "image/jpeg" && buffer.length >= 3 &&
        buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isPng = mimeType === "image/png" && buffer.length >= 8 &&
        buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isPdf = mimeType === "application/pdf" && buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-";
    if ((!isJpeg && !isPng && !isPdf) || buffer.length > maxEvidenceBytes) {
        const error = new Error("Isi berkas bukan gambar JPG/PNG atau PDF yang valid, atau ukurannya melebihi 5 MB.");
        error.statusCode = 400;
        throw error;
    }
    return buffer;
}

function resolveEvidenceDiskPath(location) {
    if (typeof location !== "string" || !location.trim()) return null;
    const normalized = location.trim().replace(/\\/g, "/");
    const root = path.resolve(uploadRoot);
    let absolutePath;

    if (/^\/?uploads\//i.test(normalized)) {
        absolutePath = path.resolve(root, normalized.replace(/^\/?uploads\//i, ""));
    } else if (/^(logbook|eviden)\//i.test(normalized)) {
        absolutePath = path.resolve(root, normalized);
    } else if (path.isAbsolute(location)) {
        absolutePath = path.resolve(location);
    } else {
        return null;
    }

    const relativeToRoot = path.relative(root, absolutePath);
    if (!relativeToRoot || relativeToRoot === ".." || relativeToRoot.startsWith(`..${path.sep}`) || path.isAbsolute(relativeToRoot)) return null;
    return absolutePath;
}

async function getEvidenceContentType(diskPath, evidence) {
    const handle = await fs.open(diskPath, "r");
    const signature = Buffer.alloc(16);
    let signatureLength = 0;
    try {
        const result = await handle.read(signature, 0, signature.length, 0);
        signatureLength = result.bytesRead;
    } finally {
        await handle.close();
    }

    const header = signature.subarray(0, signatureLength);
    if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return "image/jpeg";
    if (header.length >= 8 && header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
    if (header.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
    if (header.subarray(0, 3).toString("ascii") === "GIF") return "image/gif";
    if (header.subarray(0, 2).toString("ascii") === "BM") return "image/bmp";
    if (header.subarray(0, 4).toString("ascii") === "RIFF" && header.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";

    const storedMime = String(evidence.jenis_berkas || "").toLowerCase();
    const ext = path.extname(evidence.nama_berkas || diskPath).toLowerCase();
    const knownTypes = {
        ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif",
        ".bmp": "image/bmp", ".webp": "image/webp", ".pdf": "application/pdf",
    };
    if (storedMime.startsWith("image/") || storedMime === "application/pdf") return storedMime;
    return knownTypes[ext] || "application/octet-stream";
}

function normalizePeriode(p) {
    if (!p) return null;
    const str = String(p).trim();
    if (!str || str.toLowerCase() === "semua" || str.toLowerCase().includes("semua periode")) {
        return null;
    }
    // Jika format sudah YYYY-MM
    if (/^\d{4}-\d{2}$/.test(str)) {
        return str;
    }
    // Jika format YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        return str.substring(0, 7);
    }
    // Jika format nama bulan tahun seperti "November 2024" atau "November 2026"
    const months = {
        januari: "01", jan: "01", january: "01",
        februari: "02", feb: "02", february: "02",
        maret: "03", mar: "03", march: "03",
        april: "04", apr: "04",
        mei: "05", may: "05",
        juni: "06", jun: "06", june: "06",
        juli: "07", jul: "07", july: "07",
        agustus: "08", agu: "08", ags: "08", august: "08",
        september: "09", sep: "09", sept: "09",
        oktober: "10", okt: "10", oct: "10", october: "10",
        november: "11", nov: "11",
        desember: "12", des: "12", dec: "12", december: "12"
    };
    const parts = str.toLowerCase().split(/\s+/);
    if (parts.length === 2) {
        const [monthName, year] = parts;
        if (months[monthName] && /^\d{4}$/.test(year)) {
            return `${year}-${months[monthName]}`;
        }
        if (/^\d{4}$/.test(monthName) && months[year]) {
            return `${monthName}-${months[year]}`;
        }
    }
    return null;
}

async function findByUserId(idPengguna, filters = {}) {
    let sql = `
        SELECT 
            l.id_logbook AS id,
            l.id_pengguna,
            pemilik.nama AS namaBawahan,
            DATE_FORMAT(l.tgl_kegiatan, '%d %b %Y') AS tanggal,
            DATE_FORMAT(l.tgl_kegiatan, '%Y-%m-%d') AS tglRaw,
            COALESCE(l.waktu, '08:00 - 11:00') AS waktu,
            l.kategori,
            COALESCE(l.judul, l.kategori) AS judul,
            COALESCE(l.nomor_sk, 'Mandiri / Tupoksi') AS nomorSk,
            l.uraian,
            COALESCE(l.target, 'Terlaksana') AS targetOutput,
            CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(l.hasil), l.hasil, '{}'), '$.__logbookRevisionFields')) = '1'
                 THEN JSON_UNQUOTE(JSON_EXTRACT(l.hasil, '$.hasil'))
                 ELSE COALESCE(l.hasil, l.target, 'Terlaksana') END AS outputShort,
            CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(l.hasil), l.hasil, '{}'), '$.__logbookRevisionFields')) = '1'
                 THEN JSON_UNQUOTE(JSON_EXTRACT(l.hasil, '$.kuantitas')) ELSE NULL END AS kuantitas,
            CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(l.hasil), l.hasil, '{}'), '$.__logbookRevisionFields')) = '1'
                 THEN JSON_UNQUOTE(JSON_EXTRACT(l.hasil, '$.satuan')) ELSE NULL END AS satuan,
            l.id_tupoksi,
            l.id_penugasan,
            l.id_kepanitiaan,
            l.periode,
            l.status,
            CASE 
                WHEN l.status = 'divalidasi' THEN 'sah'
                WHEN l.status = 'perlu_revisi' THEN 'revisi'
                ELSE 'review'
            END AS statusKey,
            CASE 
                WHEN l.status = 'divalidasi' THEN 'Tervalidasi'
                WHEN l.status = 'perlu_revisi' THEN 'Revisi'
                ELSE 'Menunggu Validasi'
            END AS statusLabel,
            b.id_bukti AS berkasId,
            b.jenis_berkas AS berkasJenis,
            b.nama_berkas AS berkasNama,
            b.keterangan AS keteranganEviden,
            COALESCE(b.ukuran_berkas, '1.5 MB') AS berkasUkuran,
            COALESCE(r.catatan_revisi, r.komentar, v.alasan_pengembalian) AS catatanReviewer,
            r.aspek_revisi AS aspekRevisi,
            DATE_FORMAT(r.tenggat_revisi, '%Y-%m-%d') AS tenggatRevisi,
            r.nama_berkas_revisi AS namaBerkasRevisi,
            COALESCE(peninjau.nama, validator.nama) AS reviewerName,
            DATE_FORMAT(COALESCE(r.waktu, v.waktu_validasi, l.tgl_pengajuan), '%d %b %Y %H:%i') AS tglReview,
            l.id_peninjau_aktif,
            activeReviewer.nama AS namaPeninjauAktif
        FROM logbook l
        JOIN pengguna pemilik ON pemilik.id_pengguna = l.id_pengguna
        LEFT JOIN (
            SELECT id_logbook, id_bukti, nama_berkas, jenis_berkas, ukuran_berkas, keterangan,
                   ROW_NUMBER() OVER (PARTITION BY id_logbook ORDER BY id_bukti DESC) as rn
            FROM bukti_logbook
        ) b ON b.id_logbook = l.id_logbook AND b.rn = 1
        LEFT JOIN (
            SELECT id_logbook, id_peninjau, komentar, catatan_revisi, aspek_revisi,
                   tenggat_revisi, nama_berkas_revisi, status_review, waktu,
                   ROW_NUMBER() OVER (PARTITION BY id_logbook ORDER BY id_review DESC) as rn
            FROM review_logbook
        ) r ON r.id_logbook = l.id_logbook AND r.rn = 1
        LEFT JOIN pengguna peninjau ON peninjau.id_pengguna = r.id_peninjau
        LEFT JOIN (
            SELECT id_logbook, id_validator, keputusan, alasan_pengembalian, waktu_validasi,
                   ROW_NUMBER() OVER (PARTITION BY id_logbook ORDER BY id_validasi DESC) as rn
            FROM validasi_logbook
        ) v ON v.id_logbook = l.id_logbook AND v.rn = 1
        LEFT JOIN pengguna validator ON validator.id_pengguna = v.id_validator
        LEFT JOIN pengguna activeReviewer ON activeReviewer.id_pengguna = l.id_peninjau_aktif
        WHERE l.id_pengguna = ?
    `;

    const params = [Number(idPengguna)];

    const normalizedPeriode = normalizePeriode(filters.periode);
    if (normalizedPeriode) {
        sql += ` AND l.periode = ?`;
        params.push(normalizedPeriode);
    }

    if (filters.kategori && filters.kategori !== "Semua") {
        sql += ` AND l.kategori = ?`;
        params.push(filters.kategori);
    }

    if (filters.idPeninjauAktif) {
        sql += ` AND (
            (l.id_peninjau_aktif = ? AND l.status IN ('diajukan', 'direview'))
            OR (l.status = 'divalidasi' AND EXISTS (
                SELECT 1 FROM validasi_logbook assignedValidation
                WHERE assignedValidation.id_logbook = l.id_logbook
                  AND assignedValidation.id_validator = ?
                  AND assignedValidation.keputusan = 'divalidasi'
            ))
        )`;
        params.push(Number(filters.idPeninjauAktif), Number(filters.idPeninjauAktif));
    }

    if (filters.status && filters.status !== "Semua") {
        if (filters.status === "Sah" || filters.status === "sah") {
            sql += ` AND l.status = 'divalidasi'`;
        } else if (filters.status === "Review" || filters.status === "review") {
            sql += ` AND l.status IN ('diajukan', 'direview')`;
        } else if (filters.status === "Revisi" || filters.status === "revisi") {
            sql += ` AND l.status = 'perlu_revisi'`;
        }
    }

    if (filters.search && filters.search.trim()) {
        const keyword = `%${filters.search.trim()}%`;
        sql += ` AND (l.uraian LIKE ? OR l.judul LIKE ? OR l.nomor_sk LIKE ? OR l.target LIKE ?)`;
        params.push(keyword, keyword, keyword, keyword);
    }

    sql += ` ORDER BY l.tgl_kegiatan DESC, l.id_logbook DESC`;

    const [rows] = await db.execute(sql, params);
    return rows;
}

async function getSummary(idPengguna, periode = null) {
    let sql = `
        SELECT 
            COUNT(*) AS total,
            SUM(CASE WHEN status = 'divalidasi' THEN 1 ELSE 0 END) AS sah,
            SUM(CASE WHEN status IN ('diajukan', 'direview') THEN 1 ELSE 0 END) AS review,
            SUM(CASE WHEN status = 'perlu_revisi' THEN 1 ELSE 0 END) AS revisi
        FROM logbook
        WHERE id_pengguna = ?
    `;
    const params = [Number(idPengguna)];
    const normalizedPeriode = normalizePeriode(periode);
    if (normalizedPeriode) {
        sql += ` AND periode = ?`;
        params.push(normalizedPeriode);
    }
    const [rows] = await db.execute(sql, params);
    return {
        total: Number(rows[0]?.total || 0),
        sah: Number(rows[0]?.sah || 0),
        review: Number(rows[0]?.review || 0),
        revisi: Number(rows[0]?.revisi || 0)
    };
}

const SUPERVISOR_AND_STAFF_CATEGORIES = [
    "Kepanitiaan",
    "Penugasan Tambahan",
    "Penugasan Tupoksi",
];
const DOSEN_CATEGORIES = ["Kepanitiaan"];

function getAllowedCategoriesForRole(roleName) {
    if (roleName === "Dosen") return DOSEN_CATEGORIES;
    return SUPERVISOR_AND_STAFF_CATEGORIES;
}

function isKepanitiaanCategory(kategori) {
    return kategori === "Kepanitiaan" || kategori === "Kepanitiaan SK";
}

async function getUserRole(connection, idPengguna) {
    const [[user]] = await connection.execute(
        `SELECT p.id_pengguna, p.id_atasan, p.id_unit, p.id_jabatan, p.nama,
                r.nama_role, j.nama_jabatan, p.status_akun
         FROM pengguna p
         JOIN \`role\` r ON r.id_role = p.id_role
         LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         WHERE p.id_pengguna = ?`,
        [Number(idPengguna)],
    );
    return user || null;
}

async function getLogbookFormOptions(idPengguna) {
    const user = await getUserRole(db, idPengguna);
    if (!user || user.status_akun !== "aktif") {
        const error = new Error("Pengguna aktif tidak ditemukan.");
        error.statusCode = 404;
        throw error;
    }

    const allowedCategories = getAllowedCategoriesForRole(user.nama_role);

    const [penugasanOptions] = await db.execute(
        `SELECT pg.id_penugasan, pg.id_pemberi, pg.id_kepanitiaan, pg.deskripsi,
                pg.prioritas, DATE_FORMAT(pg.tenggat, '%Y-%m-%d') AS tenggat,
                pg.status, pg.persen_progres,
                pemberi.nama AS nama_pemberi,
                COALESCE(jpemberi.nama_jabatan, 'Atasan') AS jabatan_pemberi,
                rpemberi.nama_role AS role_pemberi,
                k.nama_kegiatan, k.dasar_penugasan
         FROM penugasan pg
         JOIN pengguna pemberi ON pemberi.id_pengguna = pg.id_pemberi
         JOIN \`role\` rpemberi ON rpemberi.id_role = pemberi.id_role
         LEFT JOIN jabatan jpemberi ON jpemberi.id_jabatan = pemberi.id_jabatan
         LEFT JOIN kepanitiaan k ON k.id_kepanitiaan = pg.id_kepanitiaan
         WHERE pg.id_penerima = ?
           AND pg.id_pemberi <> ?
           AND (pg.persen_progres >= 100 OR LOWER(pg.status) = 'selesai')
           AND LOWER(pg.status) NOT IN ('dibatalkan', 'ditolak')
           AND pemberi.status_akun = 'aktif'
         ORDER BY pg.tgl_selesai DESC, pg.id_penugasan DESC`,
        [Number(idPengguna), Number(idPengguna)],
    );

    const [kepanitiaanOptions] = await db.execute(
        `SELECT ak.id_kepanitiaan, ak.peran, ak.status_respons,
                k.nama_kegiatan, k.dasar_penugasan,
                DATE_FORMAT(k.periode_mulai, '%Y-%m-%d') AS periode_mulai,
                DATE_FORMAT(k.periode_selesai, '%Y-%m-%d') AS periode_selesai,
                k.id_pembuat,
                pembuat.nama AS nama_pembuat,
                COALESCE(jpembuat.nama_jabatan, 'Atasan') AS jabatan_pembuat,
                rpembuat.nama_role AS role_pembuat
         FROM anggota_kepanitiaan ak
         JOIN kepanitiaan k ON k.id_kepanitiaan = ak.id_kepanitiaan
         JOIN pengguna pembuat ON pembuat.id_pengguna = k.id_pembuat
         JOIN \`role\` rpembuat ON rpembuat.id_role = pembuat.id_role
         LEFT JOIN jabatan jpembuat ON jpembuat.id_jabatan = pembuat.id_jabatan
         WHERE ak.id_pengguna = ?
           AND ak.status_respons <> 'ditolak'
           AND pembuat.status_akun = 'aktif'
         ORDER BY k.periode_mulai DESC, k.id_kepanitiaan DESC`,
        [Number(idPengguna)],
    );

    const [tupoksiOptions] = await db.execute(
        `SELECT id_tupoksi, uraian_tupoksi
         FROM tupoksi
         WHERE id_jabatan = ? AND aktif = TRUE
         ORDER BY id_tupoksi ASC`,
        [Number(user.id_jabatan)],
    );

    let directSupervisor = null;
    if (user.id_atasan) {
        const sup = await getUserRole(db, user.id_atasan);
        if (sup && sup.status_akun === "aktif") {
            directSupervisor = {
                id_pengguna: sup.id_pengguna,
                nama: sup.nama,
                nama_jabatan: sup.nama_jabatan,
                nama_role: sup.nama_role,
            };
        }
    }

    return {
        allowedCategories,
        penugasanOptions,
        kepanitiaanOptions,
        tupoksiOptions,
        directSupervisor,
    };
}

async function resolveLogbookReviewer(connection, userId, context = {}) {
    const user = await getUserRole(connection, userId);
    if (!user || user.status_akun !== "aktif") {
        const error = new Error("Pengguna aktif untuk alur validasi logbook tidak ditemukan.");
        error.statusCode = 400;
        throw error;
    }

    const kategori = String(context.kategori || "").trim();
    const idPenugasan = context.idPenugasan ? Number(context.idPenugasan) : null;
    const idKepanitiaan = context.idKepanitiaan ? Number(context.idKepanitiaan) : null;
    const idTupoksi = context.idTupoksi ? Number(context.idTupoksi) : null;
    const nomorSk = String(context.nomorSk || "").trim();

    let resolvedIdTupoksi = null;
    if (idTupoksi) {
        const [[tupoksiRow]] = await connection.execute(
            `SELECT id_tupoksi, id_jabatan, aktif FROM tupoksi WHERE id_tupoksi = ? LIMIT 1`,
            [idTupoksi],
        );
        if (!tupoksiRow || !tupoksiRow.aktif || Number(tupoksiRow.id_jabatan) !== Number(user.id_jabatan)) {
            const error = new Error("Butir tupoksi yang dipilih tidak valid atau sudah tidak aktif.");
            error.statusCode = 400;
            throw error;
        }
        resolvedIdTupoksi = idTupoksi;
    }

    if (isKepanitiaanCategory(kategori)) {
        if (idKepanitiaan) {
            const [[memberRow]] = await connection.execute(
                `SELECT ak.id_kepanitiaan, k.id_pembuat
                 FROM anggota_kepanitiaan ak
                 JOIN kepanitiaan k ON k.id_kepanitiaan = ak.id_kepanitiaan
                 WHERE ak.id_kepanitiaan = ? AND ak.id_pengguna = ? AND ak.status_respons <> 'ditolak'
                 LIMIT 1`,
                [idKepanitiaan, Number(userId)],
            );
            if (!memberRow) {
                const error = new Error("Anda tidak terdaftar sebagai anggota aktif pada kepanitiaan yang dipilih.");
                error.statusCode = 400;
                throw error;
            }

            let assignerId = memberRow.id_pembuat;
            let resolvedIdPenugasan = null;
            if (idPenugasan) {
                const [[pgRow]] = await connection.execute(
                    `SELECT id_penugasan, id_pemberi, id_kepanitiaan
                     FROM penugasan
                     WHERE id_penugasan = ? AND id_penerima = ? AND status NOT IN ('Dibatalkan', 'Ditolak')
                     LIMIT 1`,
                    [idPenugasan, Number(userId)],
                );
                if (!pgRow || (pgRow.id_kepanitiaan && Number(pgRow.id_kepanitiaan) !== idKepanitiaan)) {
                    const error = new Error("Penugasan kepanitiaan yang dipilih tidak valid untuk akun Anda.");
                    error.statusCode = 400;
                    throw error;
                }
                resolvedIdPenugasan = pgRow.id_penugasan;
                if (Number(pgRow.id_pemberi) !== Number(userId)) {
                    assignerId = pgRow.id_pemberi;
                }
            } else if (Number(assignerId) === Number(userId)) {
                const [[pgFallback]] = await connection.execute(
                    `SELECT id_penugasan, id_pemberi
                     FROM penugasan
                     WHERE id_kepanitiaan = ? AND id_penerima = ? AND id_pemberi <> ?
                       AND status NOT IN ('Dibatalkan', 'Ditolak')
                     ORDER BY FIELD(status, 'Dikerjakan', 'Diterima', 'Ditugaskan', 'Selesai'), id_penugasan DESC
                     LIMIT 1`,
                    [idKepanitiaan, Number(userId), Number(userId)],
                );
                if (pgFallback) {
                    assignerId = pgFallback.id_pemberi;
                    resolvedIdPenugasan = pgFallback.id_penugasan;
                }
            }

            if (assignerId && Number(assignerId) !== Number(userId)) {
                const assigner = await getUserRole(connection, assignerId);
                if (assigner?.status_akun === "aktif") {
                    return {
                        reviewer: assigner,
                        resolvedIdPenugasan,
                        resolvedIdKepanitiaan: idKepanitiaan,
                        resolvedIdTupoksi: null,
                    };
                }
            }
        } else if (idPenugasan) {
            const [[pgRow]] = await connection.execute(
                `SELECT pg.id_penugasan, pg.id_pemberi, pg.id_kepanitiaan, pg.status, pg.persen_progres
                 FROM penugasan pg
                 WHERE pg.id_penugasan = ? AND pg.id_penerima = ? AND LOWER(pg.status) NOT IN ('dibatalkan', 'ditolak')
                 LIMIT 1`,
                [idPenugasan, Number(userId)],
            );
            if (!pgRow) {
                const error = new Error("Penugasan kepanitiaan yang dipilih tidak ditemukan atau tidak valid.");
                error.statusCode = 400;
                throw error;
            }
            if (!pgRow.id_kepanitiaan) {
                const error = new Error("Penugasan yang dipilih bukan merupakan penugasan kepanitiaan.");
                error.statusCode = 400;
                throw error;
            }
            if (Number(pgRow.persen_progres || 0) < 100 && String(pgRow.status || "").toLowerCase() !== "selesai") {
                const error = new Error("Penugasan kepanitiaan yang dipilih belum selesai (progres harus 100% atau berstatus Selesai).");
                error.statusCode = 400;
                throw error;
            }
            let resolvedIdKepanitiaan = null;
            if (pgRow.id_kepanitiaan) {
                const [[memberCheck]] = await connection.execute(
                    `SELECT id_kepanitiaan FROM anggota_kepanitiaan
                     WHERE id_kepanitiaan = ? AND id_pengguna = ? AND status_respons <> 'ditolak' LIMIT 1`,
                    [pgRow.id_kepanitiaan, Number(userId)],
                );
                if (memberCheck) resolvedIdKepanitiaan = memberCheck.id_kepanitiaan;
            }
            if (Number(pgRow.id_pemberi) !== Number(userId)) {
                const assigner = await getUserRole(connection, pgRow.id_pemberi);
                if (assigner?.status_akun === "aktif") {
                    return {
                        reviewer: assigner,
                        resolvedIdPenugasan: pgRow.id_penugasan,
                        resolvedIdKepanitiaan,
                        resolvedIdTupoksi: null,
                    };
                }
            }
        }

        // Cari otomatis dari relasi kepanitiaan / penugasan kepanitiaan yang tersimpan di DB
        const [[autoKep]] = await connection.execute(
            `SELECT ak.id_kepanitiaan, k.id_pembuat
             FROM anggota_kepanitiaan ak
             JOIN kepanitiaan k ON k.id_kepanitiaan = ak.id_kepanitiaan
             JOIN pengguna pembuat ON pembuat.id_pengguna = k.id_pembuat
             WHERE ak.id_pengguna = ?
               AND ak.status_respons <> 'ditolak'
               AND k.id_pembuat <> ?
               AND pembuat.status_akun = 'aktif'
             ORDER BY (CASE WHEN ? <> '' AND (k.dasar_penugasan = ? OR k.nama_kegiatan = ?) THEN 0 ELSE 1 END),
                      k.periode_mulai DESC, k.id_kepanitiaan DESC
             LIMIT 1`,
            [Number(userId), Number(userId), nomorSk, nomorSk, nomorSk],
        );
        if (autoKep) {
            const assigner = await getUserRole(connection, autoKep.id_pembuat);
            if (assigner?.status_akun === "aktif") {
                return {
                    reviewer: assigner,
                    resolvedIdPenugasan: null,
                    resolvedIdKepanitiaan: autoKep.id_kepanitiaan,
                    resolvedIdTupoksi: null,
                };
            }
        }

        const [[autoKepTask]] = await connection.execute(
            `SELECT pg.id_penugasan, pg.id_pemberi
             FROM penugasan pg
             JOIN pengguna pemberi ON pemberi.id_pengguna = pg.id_pemberi
             WHERE pg.id_penerima = ?
               AND pg.id_kepanitiaan IS NOT NULL
               AND (pg.persen_progres >= 100 OR LOWER(pg.status) = 'selesai')
               AND LOWER(pg.status) NOT IN ('dibatalkan', 'ditolak')
               AND pg.id_pemberi <> ?
               AND pemberi.status_akun = 'aktif'
             ORDER BY pg.tgl_selesai DESC, pg.id_penugasan DESC
             LIMIT 1`,
            [Number(userId), Number(userId)],
        );
        if (autoKepTask) {
            const assigner = await getUserRole(connection, autoKepTask.id_pemberi);
            if (assigner?.status_akun === "aktif") {
                return {
                    reviewer: assigner,
                    resolvedIdPenugasan: autoKepTask.id_penugasan,
                    resolvedIdKepanitiaan: null,
                    resolvedIdTupoksi: null,
                };
            }
        }

        if (user.id_atasan) {
            const directSupervisor = await getUserRole(connection, user.id_atasan);
            if (directSupervisor?.status_akun === "aktif") {
                return {
                    reviewer: directSupervisor,
                    resolvedIdPenugasan: null,
                    resolvedIdKepanitiaan: null,
                    resolvedIdTupoksi: null,
                };
            }
        }

        if (user.nama_role === "Dekan / Wakil Dekan" && !user.id_atasan) {
            return {
                reviewer: null,
                resolvedIdPenugasan: null,
                resolvedIdKepanitiaan: null,
                resolvedIdTupoksi: null,
            };
        }

        const error = new Error("Atasan pemberi penugasan kepanitiaan belum tersedia. Pastikan penugasan kepanitiaan atau atasan langsung sudah terdaftar.");
        error.statusCode = 400;
        throw error;
    }

    // Kategori: Penugasan Tambahan / Penugasan Tupoksi
    if (idPenugasan) {
        const [[pgRow]] = await connection.execute(
            `SELECT id_penugasan, id_pemberi, id_kepanitiaan, status, persen_progres
             FROM penugasan
             WHERE id_penugasan = ? AND id_penerima = ? AND LOWER(status) NOT IN ('dibatalkan', 'ditolak')
             LIMIT 1`,
            [idPenugasan, Number(userId)],
        );
        if (!pgRow) {
            const error = new Error("Penugasan yang dipilih tidak ditemukan atau tidak valid untuk akun Anda.");
            error.statusCode = 400;
            throw error;
        }
        if (pgRow.id_kepanitiaan) {
            const error = new Error("Penugasan kepanitiaan hanya dapat dicatat pada kategori Kepanitiaan.");
            error.statusCode = 400;
            throw error;
        }
        if (Number(pgRow.persen_progres || 0) < 100 && String(pgRow.status || "").toLowerCase() !== "selesai") {
            const error = new Error("Penugasan yang dipilih belum selesai (progres harus 100% atau berstatus Selesai).");
            error.statusCode = 400;
            throw error;
        }
        if (Number(pgRow.id_pemberi) !== Number(userId)) {
            const assigner = await getUserRole(connection, pgRow.id_pemberi);
            if (assigner?.status_akun === "aktif") {
                return {
                    reviewer: assigner,
                    resolvedIdPenugasan: pgRow.id_penugasan,
                    resolvedIdKepanitiaan: null,
                    resolvedIdTupoksi,
                };
            }
        }
    }

    if (user.id_atasan) {
        const directSupervisor = await getUserRole(connection, user.id_atasan);
        if (directSupervisor?.status_akun === "aktif") {
            return {
                reviewer: directSupervisor,
                resolvedIdPenugasan: null,
                resolvedIdKepanitiaan: null,
                resolvedIdTupoksi,
            };
        }
    }

    // Jika tidak memiliki id_atasan, cek apakah ada penugasan aktif non-kepanitiaan
    const [[autoTask]] = await connection.execute(
        `SELECT pg.id_penugasan, pg.id_pemberi
         FROM penugasan pg
         JOIN pengguna pemberi ON pemberi.id_pengguna = pg.id_pemberi
         WHERE pg.id_penerima = ?
           AND pg.id_kepanitiaan IS NULL
           AND (pg.persen_progres >= 100 OR LOWER(pg.status) = 'selesai')
           AND LOWER(pg.status) NOT IN ('dibatalkan', 'ditolak')
           AND pg.id_pemberi <> ?
           AND pemberi.status_akun = 'aktif'
         ORDER BY pg.tgl_selesai DESC, pg.id_penugasan DESC
         LIMIT 1`,
        [Number(userId), Number(userId)],
    );
    if (autoTask) {
        const assigner = await getUserRole(connection, autoTask.id_pemberi);
        if (assigner?.status_akun === "aktif") {
            return {
                reviewer: assigner,
                resolvedIdPenugasan: autoTask.id_penugasan,
                resolvedIdKepanitiaan: null,
                resolvedIdTupoksi,
            };
        }
    }

    if (user.nama_role === "Dekan / Wakil Dekan" && !user.id_atasan) {
        return {
            reviewer: null,
            resolvedIdPenugasan: null,
            resolvedIdKepanitiaan: null,
            resolvedIdTupoksi,
        };
    }

    const error = new Error("Atasan pemberi penugasan belum tersedia. Lengkapi struktur atasan atau pilih penugasan terkait sebelum mengirim logbook.");
    error.statusCode = 400;
    throw error;
}

async function createLogbook(data) {
    const connection = await db.getConnection();
    let savedImagePath = null;
    try {
        await connection.beginTransaction();

        const imageBuffer = decodeLogbookImage(data.berkasDataBase64, data.jenisBerkas);

        const owner = await getUserRole(connection, data.idPengguna);
        if (!owner || owner.status_akun !== "aktif") {
            const error = new Error("Pengguna aktif untuk alur validasi logbook tidak ditemukan.");
            error.statusCode = 400;
            throw error;
        }
        const allowedCategories = getAllowedCategoriesForRole(owner.nama_role);
        const requestedCategory = String(data.kategori || "").trim() || allowedCategories[0];
        if (!allowedCategories.includes(requestedCategory)) {
            const error = new Error(
                owner.nama_role === "Dosen"
                    ? "Role Dosen hanya diperbolehkan mencatat logbook dengan kategori Kepanitiaan."
                    : `Kategori logbook tidak valid untuk role Anda. Pilih salah satu dari: ${allowedCategories.join(", ")}.`,
            );
            error.statusCode = 400;
            throw error;
        }

        const {
            reviewer,
            resolvedIdPenugasan,
            resolvedIdKepanitiaan,
            resolvedIdTupoksi,
        } = await resolveLogbookReviewer(connection, data.idPengguna, {
            kategori: requestedCategory,
            idPenugasan: data.idPenugasan,
            idKepanitiaan: data.idKepanitiaan,
            idTupoksi: data.idTupoksi,
            nomorSk: data.nomorSk,
        });
        const initialStatus = reviewer ? "diajukan" : "divalidasi";

        const [result] = await connection.execute(
            `INSERT INTO logbook
                (id_pengguna, id_tupoksi, id_penugasan, id_kepanitiaan,
                 tgl_kegiatan, waktu, kategori, judul, nomor_sk,
                 uraian, target, hasil, status, id_peninjau_aktif, tgl_pengajuan)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
            [
                Number(data.idPengguna),
                resolvedIdTupoksi,
                resolvedIdPenugasan,
                resolvedIdKepanitiaan,
                data.tglKegiatan,
                data.waktu || "08:00 - 11:00",
                requestedCategory,
                data.judul,
                data.nomorSk || null,
                data.uraian,
                data.target || null,
                data.hasil || data.target || null,
                initialStatus,
                reviewer?.id_pengguna || null,
            ]
        );

        const idLogbook = result.insertId;

        await fs.mkdir(logbookImageDirectory, { recursive: true });
        const extension = data.jenisBerkas === "image/png" ? ".png" : data.jenisBerkas === "application/pdf" ? ".pdf" : ".jpg";
        const storedFileName = `${crypto.randomUUID()}${extension}`;
        savedImagePath = path.join(logbookImageDirectory, storedFileName);
        await fs.writeFile(savedImagePath, imageBuffer, { flag: "wx" });
        const fileName = path.basename(String(data.berkasNama || "bukti-kegiatan"), path.extname(String(data.berkasNama || "")))
            .replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 180) || "bukti-kegiatan";
        const storedName = `${fileName}${extension}`;
        const relativeLocation = `/uploads/logbook/${storedFileName}`;

        await connection.execute(
            `INSERT INTO bukti_logbook
                (id_logbook, nama_berkas, jenis_berkas, ukuran_berkas, lokasi_berkas, keterangan)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
                idLogbook,
                storedName,
                data.jenisBerkas,
                `${(imageBuffer.length / (1024 * 1024)).toFixed(2)} MB`,
                relativeLocation,
                data.keteranganEviden || data.judul
            ]
        );

        await connection.commit();
        return { idLogbook, reviewer };
    } catch (err) {
        await connection.rollback();
        if (savedImagePath) await fs.unlink(savedImagePath).catch(() => {});
        throw err;
    } finally {
        connection.release();
    }
}

async function getEvidenceFile(idLogbook, idBukti, viewerId) {
    const detail = await getLogbookDetail(Number(idLogbook), Number(viewerId));
    const evidence = detail.bukti.find((item) => Number(item.id_bukti) === Number(idBukti));
    if (!evidence) {
        const error = new Error("Bukti kegiatan tidak ditemukan untuk logbook ini.");
        error.statusCode = 404;
        throw error;
    }
    const diskPath = resolveEvidenceDiskPath(evidence.lokasi_berkas);
    if (!diskPath) {
        const error = new Error("Lokasi bukti kegiatan tidak valid.");
        error.statusCode = 404;
        throw error;
    }
    return { evidence, diskPath };
}

async function resubmitRevision(idLogbook, idPengguna, data = {}) {
    const connection = await db.getConnection();
    let newEvidenceDiskPath = null;
    let oldEvidenceDiskPaths = [];
    try {
        await connection.beginTransaction();

        const [[currentEntry]] = await connection.execute(
            `SELECT status, id_peninjau_aktif, waktu, kategori, nomor_sk,
                    id_tupoksi, id_penugasan, id_kepanitiaan
             FROM logbook
             WHERE id_logbook = ? AND id_pengguna = ? FOR UPDATE`,
            [Number(idLogbook), Number(idPengguna)],
        );
        if (!currentEntry || currentEntry.status !== "perlu_revisi") {
            const error = new Error("Logbook tidak ditemukan atau belum berstatus perlu revisi.");
            error.statusCode = 400;
            throw error;
        }
        if (!data.tglKegiatan || !data.judul?.trim() || !data.uraian?.trim()) {
            const error = new Error("Tanggal, judul, dan uraian logbook wajib diisi sebelum dikirim ulang.");
            error.statusCode = 400;
            throw error;
        }
        const evidenceAction = data.evidenceAction || (data.berkasDataBase64 ? "add" : "keep");
        if (!new Set(["keep", "add", "replace", "remove"]).has(evidenceAction)) {
            const error = new Error("Tindakan bukti logbook tidak valid.");
            error.statusCode = 400;
            throw error;
        }
        let imageBuffer = null;
        if (["add", "replace"].includes(evidenceAction)) {
            imageBuffer = decodeLogbookImage(data.berkasDataBase64, data.jenisBerkas);
            if (!data.berkasNama) {
                const error = new Error("Pilih berkas bukti JPG, JPEG, PNG, atau PDF.");
                error.statusCode = 400;
                throw error;
            }
        }

        const owner = await getUserRole(connection, idPengguna);
        const allowedCategories = getAllowedCategoriesForRole(owner?.nama_role);
        const nextCategory = String(data.kategori || currentEntry.kategori || allowedCategories[0]).trim();
        if (!allowedCategories.includes(nextCategory) && nextCategory !== currentEntry.kategori) {
            const error = new Error(
                owner?.nama_role === "Dosen"
                    ? "Role Dosen hanya diperbolehkan mencatat logbook dengan kategori Kepanitiaan."
                    : `Kategori logbook tidak valid untuk role Anda. Pilih salah satu dari: ${allowedCategories.join(", ")}.`,
            );
            error.statusCode = 400;
            throw error;
        }

        const resolvedRelation = await resolveLogbookReviewer(connection, idPengguna, {
            kategori: nextCategory,
            idPenugasan: data.idPenugasan !== undefined ? data.idPenugasan : currentEntry.id_penugasan,
            idKepanitiaan: data.idKepanitiaan !== undefined ? data.idKepanitiaan : currentEntry.id_kepanitiaan,
            idTupoksi: data.idTupoksi !== undefined ? data.idTupoksi : currentEntry.id_tupoksi,
            nomorSk: data.nomorSk !== undefined ? data.nomorSk : currentEntry.nomor_sk,
        });
        let reviewer = resolvedRelation.reviewer;
        if (!reviewer && currentEntry.id_peninjau_aktif) {
            const existingReviewer = await getUserRole(connection, currentEntry.id_peninjau_aktif);
            if (existingReviewer?.status_akun === "aktif") {
                reviewer = existingReviewer;
            }
        }
        if (!reviewer) {
            const error = new Error("Atasan yang meminta revisi tidak ditemukan. Hubungi administrator sebelum mengirim ulang.");
            error.statusCode = 409;
            throw error;
        }

        const persistedResult = data.kuantitas !== undefined || data.satuan !== undefined
            ? JSON.stringify({
                __logbookRevisionFields: 1,
                hasil: data.hasil || '',
                kuantitas: data.kuantitas || '',
                satuan: data.satuan || '',
            })
            : data.hasil || null;

        await connection.execute(
            `UPDATE logbook
             SET id_tupoksi = ?, id_penugasan = ?, id_kepanitiaan = ?,
                 tgl_kegiatan = ?, waktu = ?, kategori = ?, judul = ?, nomor_sk = ?, uraian = ?,
                 target = ?, hasil = ?, status = ?, id_peninjau_aktif = ?,
                 tgl_pengajuan = IF(? = 1, NOW(), tgl_pengajuan)
             WHERE id_logbook = ? AND id_pengguna = ? AND status = 'perlu_revisi'`,
            [
                resolvedRelation.resolvedIdTupoksi,
                resolvedRelation.resolvedIdPenugasan,
                resolvedRelation.resolvedIdKepanitiaan,
                data.tglKegiatan,
                data.waktu || currentEntry.waktu || "08:00 - 11:00",
                nextCategory,
                data.judul.trim(),
                data.nomorSk || null,
                data.uraian.trim(),
                data.target || null,
                persistedResult,
                data.submit === false ? 'perlu_revisi' : 'diajukan',
                reviewer.id_pengguna,
                data.submit === false ? 0 : 1,
                Number(idLogbook),
                Number(idPengguna),
            ]
        );

        if (evidenceAction === "remove") {
            const [oldEvidence] = await connection.execute(
                "SELECT lokasi_berkas FROM bukti_logbook WHERE id_logbook = ?",
                [Number(idLogbook)]
            );
            oldEvidenceDiskPaths = oldEvidence.map((row) => resolveEvidenceDiskPath(row.lokasi_berkas)).filter(Boolean);
            await connection.execute(
                "DELETE FROM bukti_logbook WHERE id_logbook = ?",
                [Number(idLogbook)]
            );
        }

        if (imageBuffer) {
            await fs.mkdir(logbookImageDirectory, { recursive: true });
            const extension = data.jenisBerkas === "image/png" ? ".png" : data.jenisBerkas === "application/pdf" ? ".pdf" : ".jpg";
            const storedFileName = `${crypto.randomUUID()}${extension}`;
            newEvidenceDiskPath = path.join(logbookImageDirectory, storedFileName);
            await fs.writeFile(newEvidenceDiskPath, imageBuffer, { flag: "wx" });
            const baseName = path.basename(String(data.berkasNama), path.extname(String(data.berkasNama)))
                .replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 180) || "bukti-kegiatan";
            await connection.execute(
                `INSERT INTO bukti_logbook
                    (id_logbook, nama_berkas, jenis_berkas, ukuran_berkas, lokasi_berkas, keterangan)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [
                    Number(idLogbook), `${baseName}${extension}`, data.jenisBerkas,
                    `${(imageBuffer.length / (1024 * 1024)).toFixed(2)} MB`,
                    `/uploads/logbook/${storedFileName}`, data.keterangan || `Bukti revisi: ${data.revisionNote || "Perbaikan logbook"}`
                ]
            );
        } else if (evidenceAction === "keep" && data.keterangan !== undefined) {
            await connection.execute(
                `UPDATE bukti_logbook SET keterangan = ?
                 WHERE id_bukti = (SELECT latest.id_bukti FROM
                     (SELECT id_bukti FROM bukti_logbook WHERE id_logbook = ? ORDER BY id_bukti DESC LIMIT 1) latest)`,
                [data.keterangan || null, Number(idLogbook)]
            );
        }

        await connection.commit();
        await Promise.all(oldEvidenceDiskPaths.map((filePath) => fs.unlink(filePath).catch(() => {})));
        return { reviewer, status: data.submit === false ? 'perlu_revisi' : 'diajukan' };
    } catch (err) {
        await connection.rollback();
        if (newEvidenceDiskPath) await fs.unlink(newEvidenceDiskPath).catch(() => {});
        throw err;
    } finally {
        connection.release();
    }
}

async function seedSampleLogbooks(connection) {
    const [[cntRow]] = await connection.execute("SELECT COUNT(*) AS cnt FROM logbook");
    if (Number(cntRow.cnt) > 0) return;

    // Get Dosen and Dekan IDs
    const [[dosen]] = await connection.execute("SELECT id_pengguna FROM pengguna WHERE username = 'dosen@unand.ac.id' LIMIT 1");
    const [[dekan]] = await connection.execute("SELECT id_pengguna FROM pengguna WHERE username = 'dekan@unand.ac.id' LIMIT 1");
    const [[tendik]] = await connection.execute("SELECT id_pengguna FROM pengguna WHERE username = 'tendik@unand.ac.id' LIMIT 1");

    if (!dosen) return;
    const idDosen = dosen.id_pengguna;
    const idDekan = dekan ? dekan.id_pengguna : idDosen;

    const samples = [
        {
            idPengguna: idDosen,
            tglKegiatan: '2024-11-12',
            waktu: '09:00 - 12:30 (3.5 jam)',
            kategori: 'Kepanitiaan SK',
            judul: 'Koordinasi Venue & Sponsor ICITACEE 2025',
            nomorSk: 'SK Dekan No. 142/UN16.08/KP/2024',
            uraian: 'Rapat pleno negosiasi bersama pihak venue hotel dan calon sponsor utama tier platinum untuk penyelenggaraan konferensi internasional ICITACEE 2025.',
            target: 'Target: 1 Berita Acara Rapat',
            hasil: '1 Berita Acara Rapat',
            status: 'perlu_revisi',
            tglPengajuan: '2024-11-12 13:00:00',
            berkas: 'Notula_12Nov.pdf',
            ukuran: '1.4 MB',
            catatanRevisi: 'Mohon lampirkan tanda tangan presensi kehadiran perwakilan pihak hotel dan ringkasan penawaran paket sponsorship sebelum pengesahan TTE.'
        },
        {
            idPengguna: idDosen,
            tglKegiatan: '2024-11-15',
            waktu: '07:30 - 10:00 (2.5 jam)',
            kategori: 'Pengajaran',
            judul: 'Kuliah Perkuliahan IF3102 - Sistem Terdistribusi',
            nomorSk: 'Pertemuan Ke-11 (Kelas A, R. Gedung H 2.1)',
            uraian: 'Penyampaian materi konsensus distributed system Raft, studi kasus fault-tolerance pada distributed ledger, dan evaluasi tugas pemrograman socket.',
            target: 'Output: BAP & Presensi 42 Mahasiswa',
            hasil: 'BAP & Presensi 42 Mahasiswa',
            status: 'divalidasi',
            tglPengajuan: '2024-11-15 10:30:00',
            berkas: 'BAP_P11_SIKOLA.pdf',
            ukuran: '820 KB',
            isValidasi: true
        },
        {
            idPengguna: idDosen,
            tglKegiatan: '2024-11-16',
            waktu: '13:30 - 16:30 (3.0 jam)',
            kategori: 'Kepanitiaan SK',
            judul: 'Penyusunan Borang Kriteria 4 Akreditasi ASIIN',
            nomorSk: 'SK Dekan No. 088/UN16.08/KP/2024',
            uraian: 'Sinkronisasi matriks keselarasan CPL dan capaian mata kuliah laboratorium sesuai standar sertifikasi akreditasi internasional ASIIN.',
            target: 'Output: Dokumen Self Assessment Report Bab 4',
            hasil: 'Dokumen Self Assessment Report Bab 4',
            status: 'diajukan',
            tglPengajuan: '2024-11-16 17:00:00',
            berkas: 'SAR_Kriteria4_v2.docx',
            ukuran: '2.8 MB'
        },
        {
            idPengguna: idDosen,
            tglKegiatan: '2024-11-18',
            waktu: '09:00 - 12:00 (3.0 jam)',
            kategori: 'Penelitian',
            judul: 'Eksperimen Model Deteksi Intrusi Jaringan IoT',
            nomorSk: 'Hibah Riset Fakultas FTI 2024',
            uraian: 'Pengujian performa model deep learning pada dataset traffic IoT UNSW-NB15 untuk mitigasi serangan DDoS berbasis protokol MQTT.',
            target: 'Output: Draf Naskah Jurnal & Log Hasil Pengujian',
            hasil: 'Draf Naskah Jurnal & Log Hasil Pengujian',
            status: 'divalidasi',
            tglPengajuan: '2024-11-18 12:30:00',
            berkas: 'Draft_Paper_IoT_v1.pdf',
            ukuran: '3.1 MB',
            isValidasi: true
        }
    ];

    if (tendik) {
        samples.push({
            idPengguna: tendik.id_pengguna,
            tglKegiatan: '2024-11-14',
            waktu: '08:30 - 12:00 (3.5 jam)',
            kategori: 'Administrasi',
            judul: 'Verifikasi Kuitansi & SPJ Belanja Modal Triwulan IV',
            nomorSk: 'Tupoksi Keuangan FTI',
            uraian: 'Melakukan rekonsiliasi berkas bukti transaksi belanja modal laboratorium dan verifikasi kelengkapan faktur pajak.',
            target: 'Output: Berkas SPJ Terverifikasi',
            hasil: 'Berkas SPJ Terverifikasi',
            status: 'divalidasi',
            tglPengajuan: '2024-11-14 13:00:00',
            berkas: 'SPJ_Modal_Nov2024.pdf',
            ukuran: '2.1 MB',
            isValidasi: true
        });
    }

    for (const item of samples) {
        const [res] = await connection.execute(
            `INSERT INTO logbook
                (id_pengguna, tgl_kegiatan, waktu, kategori, judul, nomor_sk,
                 uraian, target, hasil, status, tgl_pengajuan)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                item.idPengguna,
                item.tglKegiatan,
                item.waktu,
                item.kategori,
                item.judul,
                item.nomorSk,
                item.uraian,
                item.target,
                item.hasil,
                item.status,
                item.tglPengajuan
            ]
        );
        const idLogbook = res.insertId;

        if (item.berkas) {
            await connection.execute(
                `INSERT INTO bukti_logbook
                    (id_logbook, nama_berkas, jenis_berkas, ukuran_berkas, lokasi_berkas, keterangan)
                 VALUES (?, ?, 'application/pdf', ?, ?, ?)`,
                [
                    idLogbook,
                    item.berkas,
                    item.ukuran || '1.5 MB',
                    `/uploads/eviden/${item.berkas}`,
                    item.judul
                ]
            );
        }

        if (item.catatanRevisi) {
            await connection.execute(
                `INSERT INTO review_logbook
                    (id_logbook, id_peninjau, komentar, catatan_revisi, status_review, waktu)
                 VALUES (?, ?, ?, ?, 'revisi', ?)`,
                [
                    idLogbook,
                    idDekan,
                    item.catatanRevisi,
                    item.catatanRevisi,
                    item.tglPengajuan
                ]
            );
        }

        if (item.isValidasi) {
            await connection.execute(
                `INSERT INTO validasi_logbook
                    (id_logbook, id_validator, keputusan, waktu_validasi)
                 VALUES (?, ?, 'divalidasi', ?)`,
                [
                    idLogbook,
                    idDekan,
                    item.tglPengajuan
                ]
            );
        }
    }
}

/**
 * Ambil pemilik logbook yang saat ini ditugaskan kepada pemeriksa ini.
 */
async function getSubordinates(idSupervisor) {
    const sql = `
        SELECT 
            p.id_pengguna,
            p.nama,
            p.username,
            p.nidn,
            COALESCE(j.nama_jabatan, 'Pegawai') AS nama_jabatan,
            COALESCE(u.nama_unit, 'FTI UNAND') AS nama_unit,
            r.nama_role,
            p.jenis_pengguna,
            COUNT(l.id_logbook) AS total_logbook,
            SUM(CASE WHEN l.status = 'divalidasi' THEN 1 ELSE 0 END) AS disahkan,
            SUM(CASE WHEN l.status IN ('diajukan', 'direview') THEN 1 ELSE 0 END) AS antrean,
            SUM(CASE WHEN l.status = 'perlu_revisi' THEN 1 ELSE 0 END) AS revisi,
            SUM(CASE WHEN l.id_peninjau_aktif = ? THEN 1 ELSE 0 END) AS menunggu_validasi
        FROM pengguna p
        LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
        LEFT JOIN unit_kerja u ON u.id_unit = p.id_unit
        LEFT JOIN role r ON r.id_role = p.id_role
        LEFT JOIN logbook l ON l.id_pengguna = p.id_pengguna
        WHERE p.status_akun = 'aktif'
          AND EXISTS (
              SELECT 1 FROM logbook assignedLog
              WHERE assignedLog.id_pengguna = p.id_pengguna
                AND (
                    (assignedLog.id_peninjau_aktif = ? AND assignedLog.status IN ('diajukan', 'direview'))
                    OR (assignedLog.status = 'divalidasi' AND EXISTS (
                        SELECT 1 FROM validasi_logbook assignedValidation
                        WHERE assignedValidation.id_logbook = assignedLog.id_logbook
                          AND assignedValidation.id_validator = ?
                          AND assignedValidation.keputusan = 'divalidasi'
                    ))
                )
          )
        GROUP BY p.id_pengguna
        ORDER BY menunggu_validasi DESC, p.id_pengguna ASC
    `;
    const [rows] = await db.execute(sql, [Number(idSupervisor), Number(idSupervisor), Number(idSupervisor)]);
    return rows;
}

async function getDekanAssignedLogbooks(idSupervisor) {
    const supervisor = await getUserRole(db, idSupervisor);
    if (!supervisor || supervisor.status_akun !== 'aktif' || supervisor.nama_role !== 'Dekan / Wakil Dekan') {
        const error = new Error('Akses hanya tersedia untuk Dekan/Wakil Dekan.');
        error.statusCode = 403;
        throw error;
    }

    const [rows] = await db.execute(
        `SELECT l.id_logbook AS id, l.id_pengguna AS idPemilik,
                p.nama AS namaBawahan, COALESCE(j.nama_jabatan, 'Kepala Kantor') AS jabatanBawahan,
                u.id_unit AS idDivisi, COALESCE(u.nama_unit, 'Unit belum ditentukan') AS divisi,
                DATE_FORMAT(l.tgl_kegiatan, '%d %b %Y') AS tanggal,
                DATE_FORMAT(l.tgl_kegiatan, '%Y-%m-%d') AS tglRaw,
                DATE_FORMAT(l.tgl_pengajuan, '%Y-%m-%d') AS tglPengajuan,
                COALESCE(l.waktu, '08:00 - 11:00') AS waktu, l.periode,
                l.id_tupoksi, l.id_penugasan, l.id_kepanitiaan,
                l.kategori, COALESCE(l.judul, l.kategori) AS judul, l.uraian,
                COALESCE(l.target, 'Terlaksana') AS targetOutput,
                CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(l.hasil), l.hasil, '{}'), '$.__logbookRevisionFields')) = '1'
                     THEN JSON_UNQUOTE(JSON_EXTRACT(l.hasil, '$.hasil'))
                     ELSE COALESCE(l.hasil, l.target, 'Terlaksana') END AS outputShort,
                l.status,
                CASE WHEN l.status = 'divalidasi' THEN 'sah'
                     WHEN l.status = 'perlu_revisi' THEN 'revisi'
                     ELSE 'review' END AS statusKey,
                CASE WHEN l.status = 'divalidasi' THEN 'Tervalidasi'
                     WHEN l.status = 'perlu_revisi' THEN 'Revisi'
                     ELSE 'Menunggu Validasi' END AS statusLabel,
                b.nama_berkas AS berkasNama, b.jenis_berkas AS berkasJenis
         FROM logbook l
         JOIN pengguna p ON p.id_pengguna = l.id_pengguna
         JOIN \`role\` ownerRole ON ownerRole.id_role = p.id_role
         LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         LEFT JOIN unit_kerja u ON u.id_unit = p.id_unit
         LEFT JOIN (
             SELECT id_logbook, nama_berkas, jenis_berkas,
                    ROW_NUMBER() OVER (PARTITION BY id_logbook ORDER BY id_bukti DESC) AS rn
             FROM bukti_logbook
         ) b ON b.id_logbook = l.id_logbook AND b.rn = 1
         WHERE p.status_akun = 'aktif'
           AND l.status IN ('diajukan', 'direview', 'perlu_revisi', 'divalidasi')
           AND (
               l.id_peninjau_aktif = ?
               OR EXISTS (SELECT 1 FROM review_logbook r WHERE r.id_logbook = l.id_logbook AND r.id_peninjau = ?)
               OR EXISTS (SELECT 1 FROM validasi_logbook v WHERE v.id_logbook = l.id_logbook AND v.id_validator = ?)
           )
         ORDER BY l.tgl_kegiatan DESC, l.id_logbook DESC`,
        [Number(idSupervisor), Number(idSupervisor), Number(idSupervisor)],
    );
    return rows;
}

/**
 * Ambil entri logbook milik bawahan atau pemilik yang sedang ditugaskan kepada pemeriksa.
 */
async function getSubordinateLogbookData(idSupervisor, subordinateId, filters = {}) {
    // 1. Verifikasi ketat relasi atasan-bawahan di database
    const [subRows] = await db.execute(
        `SELECT p.id_pengguna, p.nama, p.username,
                COALESCE(j.nama_jabatan, 'Pegawai') AS nama_jabatan,
                COALESCE(u.nama_unit, 'FTI UNAND') AS nama_unit,
                EXISTS (
                    SELECT 1 FROM logbook assigned
                    WHERE assigned.id_pengguna = p.id_pengguna
                      AND (
                          (assigned.id_peninjau_aktif = ? AND assigned.status IN ('diajukan', 'direview'))
                          OR (assigned.status = 'divalidasi' AND EXISTS (
                              SELECT 1 FROM validasi_logbook assignedValidation
                              WHERE assignedValidation.id_logbook = assigned.id_logbook
                                AND assignedValidation.id_validator = ?
                                AND assignedValidation.keputusan = 'divalidasi'
                          ))
                      )
                ) AS has_assigned_logbook
         FROM pengguna p
         JOIN \`role\` ownerRole ON ownerRole.id_role = p.id_role
         LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         LEFT JOIN unit_kerja u ON u.id_unit = p.id_unit
         WHERE p.id_pengguna = ?`,
        [Number(idSupervisor), Number(idSupervisor), Number(subordinateId)]
    );

    if (subRows.length === 0) {
        const error = new Error("Bawahan tidak ditemukan di sistem.");
        error.statusCode = 404;
        throw error;
    }

    const subordinate = subRows[0];
    if (!Number(subordinate.has_assigned_logbook)) {
        const error = new Error("Akses ditolak: logbook ini tidak sedang ditugaskan kepada Anda untuk divalidasi.");
        error.statusCode = 403;
        throw error;
    }

    // 2. Ambil logbook milik bawahan tersebut
    const entries = await findByUserId(subordinateId, {
        ...filters,
        idPeninjauAktif: idSupervisor,
    });
    const summary = await getSummary(subordinateId, filters.periode);

    // Hitung persentase realisasi
    const totalSemua = summary.total || entries.length;
    const realisasiPersen = totalSemua > 0
        ? Math.min(100, Math.round(((summary.sah + summary.review) / totalSemua) * 100))
        : 100;

    return {
        subordinate: {
            id: subordinate.id_pengguna,
            name: subordinate.nama,
            username: subordinate.username,
            position: subordinate.nama_jabatan,
            unit: subordinate.nama_unit,
            realisasiPersen: realisasiPersen || 98
        },
        entries,
        summary: {
            disahkan: summary.sah,
            antrean: summary.review,
            revisi: summary.revisi,
            total: summary.total
        }
    };
}

/**
 * Eksekusi review & validasi logbook bawahan dengan validasi wewenang relasi atasan di database.
 */
async function reviewAndValidateLogbook(idLogbook, idSupervisor, action, payload = {}) {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        // 1. Verifikasi kepemilikan dan kewenangan atasan di database
        const [ownerRows] = await connection.execute(
            `SELECT l.id_logbook, l.id_pengguna, l.status, l.id_peninjau_aktif,
                    p.nama AS nama_bawahan, ownerRole.nama_role AS role_pemilik
             FROM logbook l
             JOIN pengguna p ON p.id_pengguna = l.id_pengguna
             JOIN \`role\` ownerRole ON ownerRole.id_role = p.id_role
             WHERE l.id_logbook = ?
             FOR UPDATE`,
            [Number(idLogbook)]
        );

        if (ownerRows.length === 0) {
            const error = new Error("Entri logbook tidak ditemukan.");
            error.statusCode = 404;
            throw error;
        }

        const logbookData = ownerRows[0];
        const activeReviewerId = Number(logbookData.id_peninjau_aktif) || null;
        if (!activeReviewerId || activeReviewerId !== Number(idSupervisor)) {
            const error = new Error("Akses ditolak: logbook ini tidak sedang ditugaskan kepada Anda untuk divalidasi.");
            error.statusCode = 403;
            throw error;
        }
        const reviewer = await getUserRole(connection, idSupervisor);
        if (reviewer?.status_akun !== 'aktif') {
            const error = new Error("Akun pemeriksa tidak aktif atau tidak ditemukan.");
            error.statusCode = 403;
            throw error;
        }
        if (!['simpan_catatan', 'catatan'].includes(action) &&
            !['diajukan', 'direview'].includes(logbookData.status)) {
            const error = new Error("Logbook ini tidak sedang menunggu pemeriksaan.");
            error.statusCode = 409;
            throw error;
        }

        const { catatanRevisi, komentar, aspekRevisi, tenggatRevisi, namaBerkasRevisi } = payload;
        const noteText = (komentar && komentar.trim()) ? komentar.trim() : (catatanRevisi && catatanRevisi.trim()) ? catatanRevisi.trim() : null;

        if (action === 'simpan_catatan' || action === 'catatan') {
            if (!noteText) {
                const error = new Error("Catatan dan evaluasi pimpinan tidak boleh kosong.");
                error.statusCode = 400;
                throw error;
            }

            // Simpan catatan dan evaluasi pimpinan ke review_logbook
            await connection.execute(
                `INSERT INTO review_logbook (id_logbook, id_peninjau, komentar, catatan_revisi, status_review, waktu)
                 VALUES (?, ?, ?, ?, 'disetujui', NOW())`,
                [Number(idLogbook), Number(idSupervisor), noteText, noteText]
            );
        } else if (action === 'validasi' || action === 'sah') {
            await connection.execute(
                `UPDATE logbook
                 SET status = ?, id_peninjau_aktif = ?
                 WHERE id_logbook = ?`,
                ['divalidasi', null, Number(idLogbook)]
            );

            // Rekam di validasi_logbook
            await connection.execute(
                `INSERT INTO validasi_logbook (id_logbook, id_validator, keputusan, waktu_validasi)
                 VALUES (?, ?, 'divalidasi', NOW())`,
                [Number(idLogbook), Number(idSupervisor)]
            );

            // Jika pimpinan mengisi catatan evaluasi, rekam catatan tersebut ke review_logbook (tanpa teks otomatis)
            if (noteText) {
                await connection.execute(
                    `INSERT INTO review_logbook (id_logbook, id_peninjau, komentar, catatan_revisi, status_review, waktu)
                     VALUES (?, ?, ?, ?, 'disetujui', NOW())`,
                    [Number(idLogbook), Number(idSupervisor), noteText, noteText]
                );
            }
        } else if (action === 'revisi') {
            if (!noteText || noteText.length < 20 || noteText.length > 1000) {
                const error = new Error("Uraian revisi wajib diisi minimal 20 dan maksimal 1000 karakter.");
                error.statusCode = 400;
                throw error;
            }
            const allowedAspects = new Set([
                'eviden', 'kesesuaian', 'target', 'deskripsi',
            ]);
            const selectedAspects = Array.isArray(aspekRevisi)
                ? [...new Set(aspekRevisi.filter((aspect) => allowedAspects.has(aspect)))]
                : [];
            if (!selectedAspects.length) {
                const error = new Error("Pilih minimal satu aspek yang perlu diperbaiki.");
                error.statusCode = 400;
                throw error;
            }
            const deadlineDate = typeof tenggatRevisi === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(tenggatRevisi)
                ? new Date(`${tenggatRevisi}T00:00:00Z`)
                : null;
            if (!deadlineDate || Number.isNaN(deadlineDate.getTime()) ||
                deadlineDate.toISOString().slice(0, 10) !== tenggatRevisi) {
                const error = new Error("Batas waktu revisi wajib diisi dengan tanggal yang valid.");
                error.statusCode = 400;
                throw error;
            }

            // Ubah status logbook menjadi perlu_revisi
            await connection.execute(
                `UPDATE logbook SET status = 'perlu_revisi', id_peninjau_aktif = ? WHERE id_logbook = ?`,
                [Number(idSupervisor), Number(idLogbook)]
            );

            // Rekam di review_logbook
            await connection.execute(
                `INSERT INTO review_logbook
                    (id_logbook, id_peninjau, komentar, catatan_revisi, aspek_revisi,
                     tenggat_revisi, nama_berkas_revisi, status_review, waktu)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'revisi', NOW())`,
                [
                    Number(idLogbook), Number(idSupervisor), noteText, noteText,
                    JSON.stringify(selectedAspects), tenggatRevisi,
                    typeof namaBerkasRevisi === 'string' ? namaBerkasRevisi.trim().slice(0, 255) || null : null,
                ]
            );
        } else if (action === 'tolak' || action === 'kembalikan') {
            await connection.execute(
                `UPDATE logbook SET status = 'dikembalikan', id_peninjau_aktif = NULL WHERE id_logbook = ?`,
                [Number(idLogbook)]
            );

            await connection.execute(
                `INSERT INTO validasi_logbook (id_logbook, id_validator, keputusan, alasan_pengembalian, waktu_validasi)
                 VALUES (?, ?, 'dikembalikan', ?, NOW())`,
                [Number(idLogbook), Number(idSupervisor), noteText || null]
            );
        } else {
            const error = new Error(`Aksi '${action}' tidak dikenali. Gunakan 'validasi', 'revisi', atau 'simpan_catatan'.`);
            error.statusCode = 400;
            throw error;
        }

        await connection.commit();
        const [[updatedLogbook]] = await connection.execute(
            `SELECT l.id_peninjau_aktif, l.status, p.nama AS nama_peninjau
             FROM logbook l LEFT JOIN pengguna p ON p.id_pengguna = l.id_peninjau_aktif
             WHERE l.id_logbook = ?`,
            [Number(idLogbook)],
        );
        return {
            success: true,
            idLogbook: Number(idLogbook),
            action,
            namaBawahan: logbookData.nama_bawahan,
            diteruskanKe: updatedLogbook?.nama_peninjau || null,
            selesai: updatedLogbook?.status === 'divalidasi',
        };
    } catch (err) {
        await connection.rollback();
        throw err;
    } finally {
        connection.release();
    }
}

/**
 * Mengambil detail satu entri logbook secara dinamis dari database.
 * Memeriksa hak akses relasi atasan-bawahan jika idSupervisor diberikan.
 */
async function getLogbookDetail(idLogbook, idSupervisor = null) {
    const [rows] = await db.execute(
        `SELECT 
            l.id_logbook AS id,
            l.id_pengguna,
            l.id_peninjau_aktif,
            l.id_tupoksi,
            l.id_penugasan,
            l.id_kepanitiaan,
            EXISTS (
                SELECT 1 FROM validasi_logbook previous_review
                WHERE previous_review.id_logbook = l.id_logbook
                  AND previous_review.id_validator = ?
            ) OR EXISTS (
                SELECT 1 FROM review_logbook previous_note
                WHERE previous_note.id_logbook = l.id_logbook
                  AND previous_note.id_peninjau = ?
            ) AS has_reviewed_by_supervisor,
            l.tgl_kegiatan,
            DATE_FORMAT(l.tgl_kegiatan, '%d %b %Y') AS tanggalFormatted,
            DATE_FORMAT(l.tgl_kegiatan, '%Y-%m-%d') AS tglRaw,
            COALESCE(l.waktu, '08:00 - 11:00') AS waktu,
            l.kategori,
            COALESCE(l.judul, l.kategori) AS judul,
            COALESCE(l.nomor_sk, 'Mandiri / Tupoksi') AS nomorSk,
            l.uraian,
            COALESCE(l.target, 'Terlaksana') AS target,
            CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(l.hasil), l.hasil, '{}'), '$.__logbookRevisionFields')) = '1'
                 THEN JSON_UNQUOTE(JSON_EXTRACT(l.hasil, '$.hasil'))
                 ELSE COALESCE(l.hasil, l.target, 'Terlaksana') END AS hasil,
            CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(l.hasil), l.hasil, '{}'), '$.__logbookRevisionFields')) = '1'
                 THEN JSON_UNQUOTE(JSON_EXTRACT(l.hasil, '$.kuantitas')) ELSE NULL END AS kuantitas,
            CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(l.hasil), l.hasil, '{}'), '$.__logbookRevisionFields')) = '1'
                 THEN JSON_UNQUOTE(JSON_EXTRACT(l.hasil, '$.satuan')) ELSE NULL END AS satuan,
            l.id_tupoksi,
            l.id_penugasan,
            l.id_kepanitiaan,
            l.periode,
            l.status,
            CASE 
                WHEN l.status = 'divalidasi' THEN 'sah'
                WHEN l.status = 'perlu_revisi' THEN 'revisi'
                ELSE 'review'
            END AS statusKey,
            CASE 
                WHEN l.status = 'divalidasi' THEN 'Tervalidasi'
                WHEN l.status = 'perlu_revisi' THEN 'Revisi'
                ELSE 'Menunggu Validasi'
            END AS statusLabel,
            DATE_FORMAT(l.tgl_pengajuan, '%d %b %Y %H:%i') AS tglPengajuanFormatted,
            p.nama AS nama_pegawai,
            p.username AS email_pegawai,
            ownerRole.nama_role AS role_pemilik,
            p.nidn,
            COALESCE(j.nama_jabatan, 'Pegawai') AS nama_jabatan,
            COALESCE(u.nama_unit, 'FTI Universitas Andalas') AS nama_unit,
            COALESCE(activeReviewer.nama, atasan.nama) AS nama_atasan,
            COALESCE(activeReviewerJob.nama_jabatan, atasan_j.nama_jabatan, 'Pimpinan') AS jabatan_atasan,
            activeReviewer.nama AS nama_peninjau_aktif
         FROM logbook l
         JOIN pengguna p ON p.id_pengguna = l.id_pengguna
         JOIN \`role\` ownerRole ON ownerRole.id_role = p.id_role
         LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         LEFT JOIN unit_kerja u ON u.id_unit = p.id_unit
         LEFT JOIN pengguna atasan ON atasan.id_pengguna = p.id_atasan
         LEFT JOIN jabatan atasan_j ON atasan_j.id_jabatan = atasan.id_jabatan
         LEFT JOIN pengguna activeReviewer ON activeReviewer.id_pengguna = l.id_peninjau_aktif
         LEFT JOIN jabatan activeReviewerJob ON activeReviewerJob.id_jabatan = activeReviewer.id_jabatan
         WHERE l.id_logbook = ?`,
        [Number(idSupervisor) || 0, Number(idSupervisor) || 0, Number(idLogbook)]
    );

    if (rows.length === 0) {
        const error = new Error("Data logbook tidak ditemukan.");
        error.statusCode = 404;
        throw error;
    }

    const logbook = rows[0];

    // Cek hak akses jika atasan mengakses logbook bawahan
    if (idSupervisor) {
        const supId = Number(idSupervisor);
        const ownerId = Number(logbook.id_pengguna);
        const activeReviewerId = Number(logbook.id_peninjau_aktif) || null;
        const supervisor = ownerId !== supId ? await getUserRole(db, supId) : null;
        if (ownerId !== supId && (!supervisor || supervisor.status_akun !== 'aktif')) {
            const error = new Error("Akses ditolak: akun pemeriksa tidak aktif atau tidak ditemukan.");
            error.statusCode = 403;
            throw error;
        }
        if (ownerId !== supId && activeReviewerId !== supId &&
            !Number(logbook.has_reviewed_by_supervisor)) {
            const error = new Error("Akses ditolak: logbook ini tidak sedang ditugaskan kepada Anda untuk divalidasi.");
            error.statusCode = 403;
            throw error;
        }
    }

    logbook.canReview = Boolean(idSupervisor) &&
        ['diajukan', 'direview'].includes(logbook.status) &&
        Number(logbook.id_peninjau_aktif) === Number(idSupervisor);

    // Ambil seluruh berkas bukti/lampiran dari tabel bukti_logbook
    const [buktiRows] = await db.execute(
        `SELECT 
            id_bukti,
            id_logbook,
            nama_berkas,
            jenis_berkas,
            COALESCE(ukuran_berkas, '1.5 MB') AS ukuran_berkas,
            lokasi_berkas,
            DATE_FORMAT(tgl_unggah, '%d %b %Y %H:%i') AS tgl_unggah,
            COALESCE(keterangan, 'Eviden Unggahan') AS keterangan
         FROM bukti_logbook
         WHERE id_logbook = ?
         ORDER BY id_bukti ASC`,
        [Number(idLogbook)]
    );

    // Ambil riwayat review dari review_logbook
    const [reviewRows] = await db.execute(
        `SELECT 
            r.id_review,
            r.id_logbook,
            r.id_peninjau,
            p.nama AS peninjau_nama,
            COALESCE(j.nama_jabatan, 'Peninjau') AS peninjau_jabatan,
            r.komentar,
            r.catatan_revisi,
            r.aspek_revisi,
            DATE_FORMAT(r.tenggat_revisi, '%Y-%m-%d') AS tenggat_revisi,
            r.nama_berkas_revisi,
            r.status_review,
            DATE_FORMAT(r.waktu, '%d %b %Y %H:%i') AS waktu_review
         FROM review_logbook r
         LEFT JOIN pengguna p ON p.id_pengguna = r.id_peninjau
         LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         WHERE r.id_logbook = ?
         ORDER BY r.waktu DESC`,
        [Number(idLogbook)]
    );

    // Ambil riwayat validasi dari validasi_logbook
    const [validasiRows] = await db.execute(
        `SELECT 
            v.id_validasi,
            v.id_logbook,
            v.id_validator,
            p.nama AS validator_nama,
            COALESCE(j.nama_jabatan, 'Validator') AS validator_jabatan,
            v.keputusan,
            v.alasan_pengembalian,
            DATE_FORMAT(v.waktu_validasi, '%d %b %Y %H:%i') AS waktu_validasi
         FROM validasi_logbook v
         LEFT JOIN pengguna p ON p.id_pengguna = v.id_validator
         LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         WHERE v.id_logbook = ?
         ORDER BY v.waktu_validasi DESC`,
        [Number(idLogbook)]
    );

    // Catatan evaluasi pimpinan terkini
    const latestReview = reviewRows[0] || null;
    const latestValidasi = validasiRows[0] || null;
    const catatanPimpinan = latestReview?.catatan_revisi || latestReview?.komentar || latestValidasi?.alasan_pengembalian || null;

    return {
        logbook,
        bukti: buktiRows,
        riwayatReview: reviewRows,
        riwayatValidasi: validasiRows,
        catatanPimpinan,
        latestReview,
        latestValidasi
    };
}

module.exports = {
    findByUserId,
    getSummary,
    getLogbookFormOptions,
    createLogbook,
    resolveLogbookReviewer,
    resubmitRevision,
    seedSampleLogbooks,
    getSubordinates,
    getDekanAssignedLogbooks,
    getSubordinateLogbookData,
    reviewAndValidateLogbook,
    getLogbookDetail,
    getEvidenceFile,
    getEvidenceContentType
};
