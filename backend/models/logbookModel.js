const db = require("../config/database");
const emailService = require("../services/emailService");
const { catatAudit } = require("../services/auditService");
const {
    canValidateLogbook,
    canViewLogbook,
    getAccessibleLogbookScopeSql,
} = require("../services/logbookAccessService");
const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const uploadRoot = path.resolve(__dirname, "..", "uploads");
const logbookImageDirectory = path.join(uploadRoot, "logbook");
const maxEvidenceBytes = 5 * 1024 * 1024;

function normalizeEvidenceMime(mimeType) {
    const raw = String(mimeType || "").toLowerCase().trim();
    if (raw === "image/jpg") return "image/jpeg";
    return raw;
}

function decodeLogbookImage(data, mimeType) {
    const normalizedMime = normalizeEvidenceMime(mimeType);
    const allowedMimeTypes = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
    if (!allowedMimeTypes.has(normalizedMime)) {
        const error = new Error("Bukti logbook harus berformat JPG, JPEG, PNG, WEBP, atau PDF.");
        error.statusCode = 400;
        throw error;
    }
    if (typeof data !== "string" || !data.trim()) {
        const error = new Error("Berkas bukti wajib diisi dan ukurannya maksimal 5 MB.");
        error.statusCode = 400;
        throw error;
    }

    const base64 = data
        .replace(/^data:[^;]+;base64,/i, "")
        .replace(/\s+/g, "");
    if (!base64 || base64.length > Math.ceil(maxEvidenceBytes * 4 / 3) + 16 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
        const error = new Error("Data berkas bukti tidak valid atau melebihi batas 5 MB.");
        error.statusCode = 400;
        throw error;
    }
    const buffer = Buffer.from(base64, "base64");
    const isJpeg = normalizedMime === "image/jpeg" && buffer.length >= 3 &&
        buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isPng = normalizedMime === "image/png" && buffer.length >= 8 &&
        buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isWebp = normalizedMime === "image/webp" && buffer.length >= 12 &&
        buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
        buffer.subarray(8, 12).toString("ascii") === "WEBP";
    const isPdf = normalizedMime === "application/pdf" && buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-";
    if ((!isJpeg && !isPng && !isWebp && !isPdf) || buffer.length > maxEvidenceBytes) {
        const error = new Error("Isi berkas bukan gambar JPG/PNG/WEBP atau PDF yang valid, atau ukurannya melebihi 5 MB.");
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

const approvalSafeText = (value) => String(value ?? "").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

function formatApprovalTime(date = new Date()) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "2-digit",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).formatToParts(date).map((part) => [part.type, part.value]));
    return `${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute} WIB`;
}

function drawRoundedStampBox(page, { x0, y0, boxWidth, boxHeight, radius, fillColor, borderColor, borderWidth }) {
    const r = Math.min(radius, boxWidth / 2, boxHeight / 2);
    if (typeof page.drawSvgPath === "function") {
        try {
            const d = [
                `M ${r} 0`,
                `L ${boxWidth - r} 0`,
                `A ${r} ${r} 0 0 1 ${boxWidth} ${r}`,
                `L ${boxWidth} ${boxHeight - r}`,
                `A ${r} ${r} 0 0 1 ${boxWidth - r} ${boxHeight}`,
                `L ${r} ${boxHeight}`,
                `A ${r} ${r} 0 0 1 0 ${boxHeight - r}`,
                `L 0 ${r}`,
                `A ${r} ${r} 0 0 1 ${r} 0`,
                "Z",
            ].join(" ");

            page.drawSvgPath(d, {
                x: x0,
                y: y0 + boxHeight,
                color: fillColor,
                borderColor,
                borderWidth,
            });
            return;
        } catch {
            // Fallback jika drawSvgPath bermasalah
        }
    }

    page.drawRectangle({
        x: x0,
        y: y0,
        width: boxWidth,
        height: boxHeight,
        color: fillColor,
        borderColor,
        borderWidth,
    });
}

async function buildApprovedPdf(sourceBytes, mimeType, info, options = {}) {
    let pdf;
    if (mimeType === "application/pdf") {
        pdf = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    } else {
        pdf = await PDFDocument.create();
        const image = mimeType === "image/png"
            ? await pdf.embedPng(sourceBytes)
            : await pdf.embedJpg(sourceBytes);
        const scale = Math.min(1, 1000 / Math.max(image.width, image.height));
        const w = image.width * scale;
        const h = image.height * scale;
        pdf.addPage([w, h]).drawImage(image, { x: 0, y: 0, width: w, height: h });
    }

    const pages = pdf.getPages();
    const page = pages[pages.length - 1];
    const { width: pageWidth } = page.getSize();
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

    let logo = null;
    try {
        logo = await pdf.embedPng(await fs.readFile(path.resolve(__dirname, "..", "assets", "approval-logo.png")));
    } catch {
    }

    const boxWidth = Math.min(Math.max(pageWidth * 0.27, 150), 225);
    const u = boxWidth / 200;
    const boxHeight = 64 * u;

    const rawRight = Number(options.offsetRight);
    const rawBottom = Number(options.offsetBottom);
    const offsetRight = Number.isFinite(rawRight) ? Math.min(Math.max(rawRight, 0), 260) : 70;
    const offsetBottom = Number.isFinite(rawBottom) ? Math.min(Math.max(rawBottom, 10), 400) : 85;

    const x0 = Math.max(8, pageWidth - boxWidth - offsetRight * u);
    const y0 = Math.max(8, offsetBottom * u);
    const green = rgb(0.08, 0.5, 0.24);

    drawRoundedStampBox(page, {
        x0,
        y0,
        boxWidth,
        boxHeight,
        radius: 10 * u,
        fillColor: rgb(0.94, 0.99, 0.96),
        borderColor: green,
        borderWidth: 1.5 * u,
    });

    let textX = x0 + 8 * u;
    if (logo) {
        const size = 42 * u;
        page.drawImage(logo, {
            x: textX,
            y: y0 + (boxHeight - size) / 2,
            width: size,
            height: size,
        });
        textX += size + 8 * u;
    }

    const maxWidth = x0 + boxWidth - 8 * u - textX;
    const fit = (text, font, size) => {
        let t = approvalSafeText(text);
        while (t.length > 4 && font.widthOfTextAtSize(t, size) > maxWidth) {
            t = `${t.slice(0, -4)}...`;
        }
        return t;
    };

    const lines = [
        { text: "APPROVED", font: bold, size: 12 * u, color: green, dy: 44 },
        { text: info.waktu, font: regular, size: 7.5 * u, color: rgb(0.09, 0.4, 0.2), dy: 33 },
        { text: info.nama, font: bold, size: 8.5 * u, color: rgb(0.08, 0.33, 0.18), dy: 21 },
        { text: info.jabatan, font: regular, size: 7 * u, color: rgb(0.09, 0.4, 0.2), dy: 10 },
    ];

    for (const line of lines) {
        page.drawText(fit(line.text, line.font, line.size), {
            x: textX,
            y: y0 + line.dy * u,
            size: line.size,
            font: line.font,
            color: line.color,
        });
    }

    return pdf.save();
}

async function createApprovedCopy(connection, idLogbook, idValidator, options = {}) {
    const [[latest]] = await connection.execute(
        `SELECT nama_berkas, jenis_berkas, lokasi_berkas
         FROM bukti_logbook WHERE id_logbook = ? ORDER BY id_bukti DESC LIMIT 1`,
        [idLogbook],
    );
    if (!latest || !["application/pdf", "image/png", "image/jpeg"].includes(latest.jenis_berkas)) {
        return null;
    }

    const sourcePath = resolveEvidenceDiskPath(latest.lokasi_berkas);
    if (!sourcePath) return null;

    let sourceBytes;
    try {
        sourceBytes = await fs.readFile(sourcePath);
    } catch (err) {
        if (err.code === "ENOENT") return null;
        throw err;
    }

    const [[validator]] = await connection.execute(
        `SELECT p.nama, COALESCE(j.nama_jabatan, 'Pimpinan') AS jabatan
         FROM pengguna p LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         WHERE p.id_pengguna = ?`,
        [idValidator],
    );

    const stampedBytes = await buildApprovedPdf(sourceBytes, latest.jenis_berkas, {
        waktu: formatApprovalTime(),
        nama: validator?.nama || "Pimpinan",
        jabatan: validator?.jabatan || "Pimpinan",
    }, options);

    await fs.mkdir(logbookImageDirectory, { recursive: true });
    const storedFileName = `${crypto.randomUUID()}.pdf`;
    const diskPath = path.join(logbookImageDirectory, storedFileName);
    await fs.writeFile(diskPath, stampedBytes, { flag: "wx" });

    try {
        const baseName = path.basename(latest.nama_berkas || "bukti", path.extname(latest.nama_berkas || ""))
            .replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 160) || "bukti";
        await connection.execute(
            `INSERT INTO bukti_logbook
                (id_logbook, nama_berkas, jenis_berkas, ukuran_berkas, lokasi_berkas, keterangan)
             VALUES (?, ?, 'application/pdf', ?, ?, ?)`,
            [
                idLogbook,
                `${baseName}_approved.pdf`,
                `${(stampedBytes.length / (1024 * 1024)).toFixed(2)} MB`,
                `/uploads/logbook/${storedFileName}`,
                "Berkas bertanda APPROVED",
            ],
        );
    } catch (err) {
        await fs.unlink(diskPath).catch(() => {});
        throw err;
    }

    return diskPath;
}

function normalizePeriode(p) {
    if (!p) return null;
    const str = String(p).trim();
    if (!str || str.toLowerCase() === "semua" || str.toLowerCase().includes("semua periode")) {
        return null;
    }
    if (/^\d{4}-\d{2}$/.test(str)) {
        return str;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        return str.substring(0, 7);
    }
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
            l.id_tupoksi,
            l.id_penugasan,
            l.id_kepanitiaan,
            committeeMember.peran AS jabatanKepanitiaan,
            committee.nama_kegiatan AS namaKepanitiaan,
            DATE_FORMAT(committee.periode_mulai, '%Y-%m-%d') AS periodeMulaiKepanitiaan,
            DATE_FORMAT(committee.periode_selesai, '%Y-%m-%d') AS periodeSelesaiKepanitiaan,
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
            COALESCE(
                l.kuantitas,
                CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(l.hasil), l.hasil, '{}'), '$.__logbookRevisionFields')) = '1'
                     THEN JSON_UNQUOTE(JSON_EXTRACT(l.hasil, '$.kuantitas')) ELSE NULL END
            ) AS kuantitas,
            COALESCE(
                l.satuan_kuantitas,
                CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(l.hasil), l.hasil, '{}'), '$.__logbookRevisionFields')) = '1'
                     THEN JSON_UNQUOTE(JSON_EXTRACT(l.hasil, '$.satuan')) ELSE NULL END
            ) AS satuan,
            l.periode,
            l.status,
            CASE 
                WHEN l.status = 'divalidasi' THEN 'sah'
                WHEN l.status = 'perlu_revisi' THEN 'revisi'
                WHEN l.status = 'dikembalikan' THEN 'dikembalikan'
                ELSE 'review'
            END AS statusKey,
            CASE 
                WHEN l.status = 'divalidasi' THEN 'Tervalidasi'
                WHEN l.status = 'perlu_revisi' THEN 'Revisi'
                WHEN l.status = 'dikembalikan' THEN 'Ditolak'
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
        LEFT JOIN anggota_kepanitiaan committeeMember ON committeeMember.id_kepanitiaan = l.id_kepanitiaan AND committeeMember.id_pengguna = l.id_pengguna
        LEFT JOIN kepanitiaan committee ON committee.id_kepanitiaan = l.id_kepanitiaan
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

    // Modul 5 (#67): Logbook Kegiatan hanya menampilkan Tupoksi & Penugasan Reguler/Tambahan (bukan Kepanitiaan)
    if (filters.includeKepanitiaan !== true) {
        sql += ` AND l.id_kepanitiaan IS NULL AND LOWER(l.kategori) <> 'kepanitiaan'`;
    }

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
          AND id_kepanitiaan IS NULL
          AND LOWER(kategori) <> 'kepanitiaan'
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

const reviewerRoleByOwnerRole = {
    "Dosen": "Kasi",
    "Tendik": "Kasi",
    "Kasi": "Kepala Kantor",
    "Kepala Kantor": "Dekan / Wakil Dekan",
};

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

async function findReviewerForRole(connection, user, roleName) {
    if (user.id_atasan) {
        const directSupervisor = await getUserRole(connection, user.id_atasan);
        // Tendik harus selalu kembali ke Kasi pada unitnya sendiri. Pertahankan
        // relasi atasan langsung untuk alur Dosen yang dapat lintas unit.
        const requiresSameUnit = user.nama_role !== "Dosen" && roleName !== "Dekan / Wakil Dekan";
        const sameUnit = Number(directSupervisor?.id_unit) === Number(user.id_unit);
        if (directSupervisor?.status_akun === "aktif" && directSupervisor.nama_role === roleName &&
            (!requiresSameUnit || sameUnit)) {
            return directSupervisor;
        }
    }

    const [[reviewer]] = await connection.execute(
        `SELECT p.id_pengguna, p.id_atasan, p.id_unit, p.nama,
                r.nama_role, p.status_akun
         FROM pengguna p JOIN \`role\` r ON r.id_role = p.id_role
         WHERE r.nama_role = ? AND p.status_akun = 'aktif'
           AND (? = 'Dekan / Wakil Dekan' OR p.id_unit = ?)
         ORDER BY (p.id_unit = ?) DESC, p.id_pengguna ASC
         LIMIT 1`,
        [roleName, roleName, user.id_unit, user.id_unit],
    );
    return reviewer || null;
}

async function resolveLogbookReviewer(connection, userId) {
    const user = await getUserRole(connection, userId);
    if (!user || user.status_akun !== "aktif") {
        const error = new Error("Pengguna aktif untuk alur validasi logbook tidak ditemukan.");
        error.statusCode = 400;
        throw error;
    }

    if (user.nama_role === "Dekan / Wakil Dekan") return null;

    const reviewerRole = reviewerRoleByOwnerRole[user.nama_role];
    if (!reviewerRole) {
        const error = new Error(`Role ${user.nama_role} tidak termasuk dalam alur validasi logbook.`);
        error.statusCode = 400;
        throw error;
    }

    const reviewer = await findReviewerForRole(connection, user, reviewerRole);
    if (!reviewer) {
        const error = new Error(`Atasan dengan role ${reviewerRole} belum tersedia. Lengkapi struktur pengguna sebelum mengirim logbook.`);
        error.statusCode = 400;
        throw error;
    }
    return reviewer;
}

async function getCompletedAssignments(userId) {
    const [rows] = await db.execute(
        `SELECT pg.id_penugasan AS id, pg.deskripsi, pg.id_pemberi,
                pg.id_kepanitiaan, pg.id_penugasan_asal, pg.persen_progres, pg.status,
                pemberi.nama AS nama_pemberi, k.nama_kegiatan
         FROM penugasan pg
         JOIN pengguna pemberi ON pemberi.id_pengguna = pg.id_pemberi
         LEFT JOIN kepanitiaan k ON k.id_kepanitiaan = pg.id_kepanitiaan
         WHERE pg.id_penerima = ? AND pg.id_kepanitiaan IS NULL
           AND pg.status IN ('Diterima', 'Dikerjakan', 'Selesai')
           AND (pg.persen_progres >= 100 OR LOWER(pg.status) = 'selesai')
         ORDER BY pg.id_penugasan DESC`, [Number(userId)]);
    return rows.map((row) => ({
        ...row,
        kategori: row.id_kepanitiaan ? "Kepanitiaan" : row.id_penugasan_asal ? "Penugasan Tambahan" : "Penugasan Tupoksi",
    }));
}

async function getLogbookAssignments(userId) {
    const [tupoksi] = await db.execute(
        `SELECT t.id_tupoksi AS id, t.id_tupoksi, t.uraian_tupoksi AS deskripsi,
                t.uraian_tupoksi AS nama_kegiatan
         FROM tupoksi t JOIN pengguna p ON p.id_jabatan = t.id_jabatan
         WHERE p.id_pengguna = ? AND p.jenis_pengguna = 'tendik' AND t.aktif = TRUE
         ORDER BY t.id_tupoksi`, [Number(userId)]);
    const [assignments] = await db.execute(
        `SELECT pg.id_penugasan AS id, pg.deskripsi, pg.id_pemberi,
                pg.id_kepanitiaan, pg.id_penugasan_asal, pg.persen_progres, pg.status,
                pemberi.nama AS nama_pemberi
         FROM penugasan pg JOIN pengguna pemberi ON pemberi.id_pengguna = pg.id_pemberi
         WHERE pg.id_penerima = ? AND pg.id_kepanitiaan IS NULL
           AND pg.status IN ('Diterima', 'Dikerjakan', 'Selesai')
         ORDER BY pg.id_penugasan DESC`, [Number(userId)]);
    const tupoksiOptions = tupoksi.map((item) => ({ ...item, kategori: "Penugasan Tupoksi" }));
    const assignmentOptions = assignments.map((item) => ({ ...item, kategori: "Penugasan Tambahan" }));
    const [committees] = await db.execute(
        `SELECT k.id_kepanitiaan AS id, k.id_kepanitiaan, k.nama_kegiatan AS nama_kegiatan,
                k.nama_kegiatan AS deskripsi, k.periode_mulai, k.periode_selesai, ak.peran,
                chair.id_pengguna AS id_ketua, chairUser.nama AS nama_pemberi
         FROM anggota_kepanitiaan ak JOIN kepanitiaan k ON k.id_kepanitiaan = ak.id_kepanitiaan
         LEFT JOIN anggota_kepanitiaan chair ON chair.id_kepanitiaan = k.id_kepanitiaan AND chair.peran = 'Ketua'
         LEFT JOIN pengguna chairUser ON chairUser.id_pengguna = chair.id_pengguna
         WHERE ak.id_pengguna = ? AND (ak.peran = 'Ketua' OR ak.status_respons = 'diterima')
         ORDER BY k.periode_mulai DESC, k.id_kepanitiaan DESC`, [Number(userId)]);
    const committeeOptions = committees.map((item) => ({ ...item, kategori: "Kepanitiaan" }));
    const [[user]] = await db.execute(
        "SELECT r.nama_role FROM pengguna p JOIN `role` r ON r.id_role = p.id_role WHERE p.id_pengguna = ?",
        [Number(userId)]);
    if (user?.nama_role === "Dosen") return committeeOptions;
    return [...tupoksiOptions, ...assignmentOptions, ...committeeOptions];
}

async function getCommitteeReviewQueue(reviewerId) {
    const reviewer = await getUserRole(db, reviewerId);
    if (!reviewer || reviewer.status_akun !== 'aktif') {
        const error = new Error("Pengguna aktif tidak ditemukan."); error.statusCode = 403; throw error;
    }
    if (reviewer.nama_role === 'Superadmin') {
        const error = new Error("Superadmin tidak memiliki akses untuk memvalidasi logbook."); error.statusCode = 403; throw error;
    }
    const [rows] = await db.execute(
        `SELECT l.id_logbook AS id, l.id_pengguna, l.id_kepanitiaan, l.id_peninjau_aktif, l.tgl_kegiatan,
                DATE_FORMAT(l.tgl_kegiatan, '%Y-%m-%d') AS tglRaw,
                DATE_FORMAT(l.tgl_kegiatan, '%d %b %Y') AS tanggal,
                l.periode, l.status, l.judul, l.uraian, l.target, l.hasil, l.nomor_sk AS nomorSk,
                pemilik.nama AS namaPegawai, k.nama_kegiatan AS namaKepanitiaan,
                k.dasar_penugasan AS dasarPenugasan,
                k.periode_mulai, k.periode_selesai, member.peran AS jabatanKepanitiaan,
                bukti.id_bukti AS berkasId, bukti.nama_berkas AS berkasNama,
                bukti.jenis_berkas AS berkasJenis
         FROM logbook l
         JOIN anggota_kepanitiaan member ON member.id_kepanitiaan = l.id_kepanitiaan AND member.id_pengguna = l.id_pengguna
         JOIN anggota_kepanitiaan chair ON chair.id_kepanitiaan = l.id_kepanitiaan AND chair.peran = 'Ketua'
         JOIN pengguna pemilik ON pemilik.id_pengguna = l.id_pengguna
         JOIN kepanitiaan k ON k.id_kepanitiaan = l.id_kepanitiaan
         LEFT JOIN (SELECT id_logbook, id_bukti, nama_berkas, jenis_berkas,
                    ROW_NUMBER() OVER (PARTITION BY id_logbook ORDER BY id_bukti DESC) AS rn
                    FROM bukti_logbook) bukti ON bukti.id_logbook = l.id_logbook AND bukti.rn = 1
         WHERE l.kategori = 'Kepanitiaan'
           AND ((l.id_peninjau_aktif = ? AND l.status IN ('diajukan', 'direview', 'perlu_revisi'))
                OR EXISTS (SELECT 1 FROM validasi_logbook history
                           WHERE history.id_logbook = l.id_logbook AND history.id_validator = ?))
           AND member.peran <> 'Ketua'
           AND chair.id_pengguna = ?
         ORDER BY (l.status IN ('diajukan', 'direview')) DESC, l.tgl_kegiatan DESC, l.id_logbook DESC`,
        [Number(reviewerId), Number(reviewerId), Number(reviewerId)]);
    return rows;
}

async function logbookAuditData(connection, idLogbook) {
    const [[row]] = await connection.execute(
        `SELECT judul, kategori, tgl_kegiatan, waktu, nomor_sk, uraian, target, hasil, status, id_peninjau_aktif,
                id_penugasan, id_kepanitiaan, kuantitas, satuan_kuantitas, tgl_pengajuan
         FROM logbook WHERE id_logbook = ?`,
        [Number(idLogbook)],
    );
    return row;
}

async function auditLogbookChange(connection, { idLogbook, idPengguna, before, evidence, type, description }) {
    const after = await logbookAuditData(connection, idLogbook);
    if (!evidence && JSON.stringify(before) === JSON.stringify(after)) return;

    await catatAudit({
        id_pengguna: idPengguna,
        jenis_aktivitas: type,
        objek_diubah: "logbook",
        id_objek: idLogbook,
        data_sebelum: before,
        data_sesudah: evidence ? { ...after, bukti_ditambahkan: evidence.fileName } : after,
        keterangan: `${description}: ${after.judul}.`,
    }, connection);
}

async function createLogbook(data) {
    const connection = await db.getConnection();
    let savedImagePath = null;
    try {
        await connection.beginTransaction();

        const imageBuffer = data.berkasDataBase64 && data.jenisBerkas
            ? decodeLogbookImage(data.berkasDataBase64, data.jenisBerkas) : null;

        const owner = await getUserRole(connection, data.idPengguna);
        if (!owner || owner.status_akun !== 'aktif') {
            const error = new Error("Pengguna aktif untuk pengisian logbook tidak ditemukan.");
            error.statusCode = 400;
            throw error;
        }
        if (owner.nama_role === "Dosen" && data.kategori !== "Kepanitiaan") {
            const error = new Error("Dosen hanya dapat mencatat logbook dengan kategori Kepanitiaan.");
            error.statusCode = 403;
            throw error;
        }
        let assignment = { id_penugasan: null, id_kepanitiaan: null, id_tupoksi: null };
        let reviewer = null;
        let skipReview = false;
        const manualSourceRoles = ["Dekan / Wakil Dekan", "Kepala Kantor", "Kasi", "Tendik"];
        if (data.kategori === "Penugasan Tupoksi") {
            const [[selected]] = await connection.execute(
                `SELECT t.id_tupoksi FROM tupoksi t JOIN pengguna p ON p.id_jabatan = t.id_jabatan
                 WHERE t.id_tupoksi = ? AND p.id_pengguna = ? AND t.aktif = TRUE LIMIT 1 FOR UPDATE`,
                [Number(data.idTupoksi || data.idPenugasan), Number(data.idPengguna)]);
            if (!selected) {
                const error = new Error("Tupoksi tidak ditemukan atau tidak terhubung dengan jabatan Anda.");
                error.statusCode = 400; throw error;
            }
            assignment.id_tupoksi = selected.id_tupoksi;
            reviewer = await resolveLogbookReviewer(connection, data.idPengguna);
        } else if (data.kategori === "Kepanitiaan") {
            let member;
            if (owner.nama_role === "Dosen" || manualSourceRoles.includes(owner.nama_role)) {
                const source = String(data.sumberKepanitiaan || "").trim();
                const [matches] = await connection.execute(
                    `SELECT ak.peran, ak.status_respons, k.id_kepanitiaan, k.nama_kegiatan, k.status_kepanitiaan,
                            chair.id_pengguna AS id_ketua, chairUser.nama AS nama_ketua,
                            chairRole.nama_role AS role_ketua
                     FROM anggota_kepanitiaan ak
                     JOIN kepanitiaan k ON k.id_kepanitiaan = ak.id_kepanitiaan
                     LEFT JOIN anggota_kepanitiaan chair ON chair.id_kepanitiaan = k.id_kepanitiaan AND chair.peran = 'Ketua'
                     LEFT JOIN pengguna chairUser ON chairUser.id_pengguna = chair.id_pengguna
                     LEFT JOIN \`role\` chairRole ON chairRole.id_role = chairUser.id_role
                     WHERE ak.id_pengguna = ? AND (ak.peran = 'Ketua' OR ak.status_respons = 'diterima')
                       AND (LOWER(k.nama_kegiatan) = LOWER(?) OR LOWER(ak.peran) = LOWER(?))
                     ORDER BY CASE WHEN LOWER(k.nama_kegiatan) = LOWER(?) THEN 0 ELSE 1 END,
                              k.id_kepanitiaan DESC
                     LIMIT 10 FOR UPDATE`,
                    [Number(data.idPengguna), source, source, source]);
                const exactNameMatches = matches.filter((row) => String(row.nama_kegiatan || '').trim().toLowerCase() === source.toLowerCase());
                if (exactNameMatches.length === 1) member = exactNameMatches[0];
                else if (matches.length === 1) member = matches[0];
                else if (matches.length > 1) {
                    const error = new Error("Nama atau jabatan cocok dengan beberapa kepanitiaan. Ketik nama kepanitiaan yang spesifik.");
                    error.statusCode = 400;
                    throw error;
                }
            } else {
                const [[selectedMember]] = await connection.execute(
                    `SELECT ak.peran, ak.status_respons, k.id_kepanitiaan, k.status_kepanitiaan,
                            chair.id_pengguna AS id_ketua, chairUser.nama AS nama_ketua,
                            chairRole.nama_role AS role_ketua
                     FROM anggota_kepanitiaan ak
                     JOIN kepanitiaan k ON k.id_kepanitiaan = ak.id_kepanitiaan
                     LEFT JOIN anggota_kepanitiaan chair ON chair.id_kepanitiaan = k.id_kepanitiaan AND chair.peran = 'Ketua'
                     LEFT JOIN pengguna chairUser ON chairUser.id_pengguna = chair.id_pengguna
                     LEFT JOIN \`role\` chairRole ON chairRole.id_role = chairUser.id_role
                     WHERE ak.id_kepanitiaan = ? AND ak.id_pengguna = ?
                       AND (ak.peran = 'Ketua' OR ak.status_respons = 'diterima')
                     LIMIT 1 FOR UPDATE`, [Number(data.idPenugasan), Number(data.idPengguna)]);
                member = selectedMember;
            }
            if (!member) {
                const error = new Error(owner.nama_role === "Dosen" || manualSourceRoles.includes(owner.nama_role)
                    ? "Kepanitiaan atau jabatan tersebut tidak terdaftar untuk akun Anda."
                    : "Kepanitiaan tidak ditemukan atau Anda bukan anggota yang ditetapkan.");
                error.statusCode = 400;
                throw error;
            }
            if (member.status_kepanitiaan === "selesai") {
                const error = new Error("Kepanitiaan ini sudah ditutup sehingga tidak dapat menambahkan logbook baru.");
                error.statusCode = 400;
                throw error;
            }
            if (member.peran === 'Ketua') {
                // Ketua dapat mencatat secara sukarela; pencatatan tidak dikirim ke Superadmin.
                skipReview = true;
            } else {
                reviewer = { id_pengguna: member.id_ketua, nama: member.nama_ketua, nama_role: member.role_ketua };
            }
            assignment = { id_penugasan: null, id_kepanitiaan: member.id_kepanitiaan };
        } else if (data.kategori === "Penugasan Tambahan") {
            let selected;
            if (manualSourceRoles.includes(owner.nama_role)) {
                const source = String(data.sumberPenugasanTambahan || "").trim();
                const [[matched]] = await connection.execute(
                    `SELECT pg.id_penugasan, pg.id_pemberi, pg.id_penugasan_asal,
                            pg.persen_progres, pg.status, pemberi.nama, r.nama_role
                     FROM penugasan pg
                     JOIN pengguna pemberi ON pemberi.id_pengguna = pg.id_pemberi
                     JOIN \`role\` r ON r.id_role = pemberi.id_role
                     WHERE pg.id_penerima = ? AND pg.id_kepanitiaan IS NULL
                       AND pg.status IN ('Diterima', 'Dikerjakan', 'Selesai')
                       AND LOWER(TRIM(pg.deskripsi)) = LOWER(?)
                     ORDER BY pg.id_penugasan DESC LIMIT 1 FOR UPDATE`,
                    [Number(data.idPengguna), source]);
                selected = matched;
            } else {
                const [[matched]] = await connection.execute(
                    `SELECT pg.id_penugasan, pg.id_pemberi, pg.id_penugasan_asal,
                            pg.persen_progres, pg.status, pemberi.nama, r.nama_role
                     FROM penugasan pg
                     JOIN pengguna pemberi ON pemberi.id_pengguna = pg.id_pemberi
                     JOIN \`role\` r ON r.id_role = pemberi.id_role
                     WHERE pg.id_penugasan = ? AND pg.id_penerima = ? AND pg.id_kepanitiaan IS NULL
                       AND pg.status IN ('Diterima', 'Dikerjakan', 'Selesai')
                     LIMIT 1 FOR UPDATE`, [Number(data.idPenugasan), Number(data.idPengguna)]);
                selected = matched;
            }
            if (!selected) {
                const error = new Error(manualSourceRoles.includes(owner.nama_role)
                    ? "Nama atau uraian penugasan tidak ditemukan pada penugasan yang Anda terima."
                    : "Penugasan tidak ditemukan, bukan milik Anda, atau belum diterima.");
                error.statusCode = 400;
                throw error;
            }
            assignment = { id_penugasan: selected.id_penugasan, id_kepanitiaan: null };
            reviewer = { id_pengguna: selected.id_pemberi, nama: selected.nama, nama_role: selected.nama_role };
        } else {
            const error = new Error("Kategori penugasan tidak valid."); error.statusCode = 400; throw error;
        }
        if (data.kategori !== "Penugasan Tupoksi" && !skipReview && !reviewer?.id_pengguna) {
            const error = new Error("Kategori logbook tidak sesuai dengan penugasan yang dipilih.");
            error.statusCode = 400;
            throw error;
        }
        const initialStatus = reviewer ? "diajukan" : "divalidasi";

        const parsedKuantitas = data.kuantitas !== undefined && data.kuantitas !== null && String(data.kuantitas).trim() !== ""
            ? Math.max(0, Math.round(Number(data.kuantitas)))
            : null;
        const safeKuantitas = Number.isFinite(parsedKuantitas) ? parsedKuantitas : null;
        const safeSatuan = data.satuanKuantitas || data.satuan
            ? String(data.satuanKuantitas || data.satuan).trim().slice(0, 50)
            : null;

        const [result] = await connection.execute(
            `INSERT INTO logbook
                (id_pengguna, id_tupoksi, id_penugasan, id_kepanitiaan, tgl_kegiatan, waktu, kategori, judul, nomor_sk,
                 uraian, target, hasil, kuantitas, satuan_kuantitas, status, id_peninjau_aktif, tgl_pengajuan)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
            [
                Number(data.idPengguna),
                assignment.id_tupoksi ?? null,
                assignment.id_penugasan ?? null,
                assignment.id_kepanitiaan ?? null,
                data.tglKegiatan,
                data.waktu || "08:00 - 11:00",
                data.kategori || "Penugasan Tupoksi",
                data.judul,
                data.nomorSk || null,
                data.uraian,
                data.target || null,
                data.hasil || data.target || null,
                safeKuantitas,
                safeSatuan,
                initialStatus,
                reviewer?.id_pengguna || null,
            ]
        );

        const idLogbook = result.insertId;

        if (imageBuffer) {
        const normalizedMime = normalizeEvidenceMime(data.jenisBerkas);
        await fs.mkdir(logbookImageDirectory, { recursive: true });
        const extension = normalizedMime === "image/png" ? ".png" : normalizedMime === "image/webp" ? ".webp" : normalizedMime === "application/pdf" ? ".pdf" : ".jpg";
        const storedFileName = `${crypto.randomUUID()}${extension}`;
        savedImagePath = path.join(logbookImageDirectory, storedFileName);
        await fs.writeFile(savedImagePath, imageBuffer, { flag: "wx" });
        const fileName = path.basename(String(data.berkasNama || "bukti-kegiatan"), path.extname(String(data.berkasNama || "")))
            .replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 180) || "bukti-kegiatan";
        const storedName = `${fileName}${extension}`;
        const relativeLocation = `/uploads/logbook/${storedFileName}`;

        await connection.execute(
            `INSERT INTO bukti_logbook
                (id_logbook, nama_berkas, jenis_berkas, ukuran_berkas, lokasi_berkas, data_berkas, keterangan)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                idLogbook,
                storedName,
                normalizedMime,
                `${(imageBuffer.length / (1024 * 1024)).toFixed(2)} MB`,
                relativeLocation,
                imageBuffer,
                data.keteranganEviden || data.judul
            ]
        );
        }

        await catatAudit({
            id_pengguna: data.idPengguna, jenis_aktivitas: "TAMBAH_LOGBOOK",
            objek_diubah: "logbook", id_objek: idLogbook,
            data_sesudah: await logbookAuditData(connection, idLogbook),
            keterangan: `Mencatat logbook #${idLogbook}: ${data.judul}.`,
        }, connection);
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
    const [[blobRow]] = await db.execute(
        "SELECT data_berkas FROM bukti_logbook WHERE id_bukti = ? LIMIT 1",
        [Number(idBukti)],
    );
    const dataBerkas = blobRow?.data_berkas || null;
    if (!diskPath && !dataBerkas) {
        const error = new Error("Lokasi bukti kegiatan tidak valid.");
        error.statusCode = 404;
        throw error;
    }
    return { evidence, diskPath, dataBerkas };
}

async function resubmitRevision(idLogbook, idPengguna, data = {}) {
    const connection = await db.getConnection();
    let newEvidenceDiskPath = null;
    let oldEvidenceDiskPaths = [];
    try {
        await connection.beginTransaction();

        const [[currentEntry]] = await connection.execute(
            `SELECT l.status, l.id_peninjau_aktif, l.waktu, l.id_kepanitiaan, k.status_kepanitiaan,
                    p.nama, r.nama_role, ownerRole.nama_role AS owner_role
             FROM logbook l LEFT JOIN pengguna p ON p.id_pengguna = l.id_peninjau_aktif
             LEFT JOIN \`role\` r ON r.id_role = p.id_role
             LEFT JOIN kepanitiaan k ON k.id_kepanitiaan = l.id_kepanitiaan
             JOIN pengguna owner ON owner.id_pengguna = l.id_pengguna
             JOIN \`role\` ownerRole ON ownerRole.id_role = owner.id_role
             WHERE l.id_logbook = ? AND l.id_pengguna = ? FOR UPDATE`,
            [Number(idLogbook), Number(idPengguna)],
        );
        if (!currentEntry || currentEntry.status !== "perlu_revisi") {
            const error = new Error("Logbook tidak ditemukan atau belum berstatus perlu revisi.");
            error.statusCode = 400;
            throw error;
        }
        if (currentEntry.id_kepanitiaan && currentEntry.status_kepanitiaan === "selesai") {
            const error = new Error("Kepanitiaan ini sudah ditutup sehingga logbook tidak dapat direvisi atau dikirim ulang.");
            error.statusCode = 400;
            throw error;
        }
        if (currentEntry.owner_role === "Dosen" &&
            (data.kategori !== "Kepanitiaan" || !currentEntry.id_kepanitiaan)) {
            const error = new Error("Dosen hanya dapat mengirim ulang logbook yang terhubung dengan kepanitiaan.");
            error.statusCode = 403;
            throw error;
        }
        if (!data.tglKegiatan || !data.judul?.trim() || !data.uraian?.trim()) {
            const error = new Error("Tanggal, judul, dan uraian logbook wajib diisi sebelum dikirim ulang.");
            error.statusCode = 400;
            throw error;
        }
        const before = await logbookAuditData(connection, idLogbook);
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

        let reviewer = currentEntry.id_peninjau_aktif
            ? { id_pengguna: currentEntry.id_peninjau_aktif, nama: currentEntry.nama, nama_role: currentEntry.nama_role }
            : await resolveLogbookReviewer(connection, idPengguna);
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
             SET tgl_kegiatan = ?, waktu = ?, kategori = ?, judul = ?, nomor_sk = ?, uraian = ?,
                 target = ?, hasil = ?, status = ?, validation_status = ?, id_peninjau_aktif = ?,
                 tgl_pengajuan = IF(? = 1, NOW(), tgl_pengajuan)
             WHERE id_logbook = ? AND id_pengguna = ? AND status = 'perlu_revisi'`,
            [
                data.tglKegiatan,
                data.waktu || currentEntry.waktu || "08:00 - 11:00",
                data.kategori || 'Pengajaran',
                data.judul.trim(),
                data.nomorSk || null,
                data.uraian.trim(),
                data.target || null,
                persistedResult,
                data.submit === false ? 'perlu_revisi' : 'diajukan',
                data.submit === false ? 'perlu_revisi' : 'menunggu_validasi',
                reviewer.id_pengguna,
                data.submit === false ? 0 : 1,
                Number(idLogbook),
                Number(idPengguna),
            ]
        );
        if (data.submit !== false && reviewer?.id_pengguna) {
            await connection.execute(
                `INSERT INTO notifikasi (id_penerima, id_pengirim, id_penugasan, jenis, judul, pesan)
                 VALUES (?, ?, NULL, 'LOGBOOK_DIREVISI', ?, ?)`,
                [
                    reviewer.id_pengguna,
                    Number(idPengguna),
                    `Revisi Logbook Dikirim Ulang`,
                    `Revisi logbook "${data.judul.trim()}" telah diperbarui dan dikirim ulang untuk divalidasi.`,
                ]
            ).catch(() => {});
            (async () => {
                const [[revRow]] = await db.execute("SELECT nama, username FROM pengguna WHERE id_pengguna = ? LIMIT 1", [reviewer.id_pengguna]);
                const [[ownRow]] = await db.execute("SELECT nama FROM pengguna WHERE id_pengguna = ? LIMIT 1", [Number(idPengguna)]);
                if (revRow?.username) {
                    await emailService.sendLogbookResubmittedEmail({
                        to: revRow.username,
                        reviewerName: revRow.nama,
                        ownerName: ownRow?.nama || "Pegawai",
                        judul: data.judul.trim(),
                    });
                }
            })().catch(() => {});
        }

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
            const normalizedMime = normalizeEvidenceMime(data.jenisBerkas);
            await fs.mkdir(logbookImageDirectory, { recursive: true });
            const extension = normalizedMime === "image/png" ? ".png" : normalizedMime === "image/webp" ? ".webp" : normalizedMime === "application/pdf" ? ".pdf" : ".jpg";
            const storedFileName = `${crypto.randomUUID()}${extension}`;
            newEvidenceDiskPath = path.join(logbookImageDirectory, storedFileName);
            await fs.writeFile(newEvidenceDiskPath, imageBuffer, { flag: "wx" });
            const baseName = path.basename(String(data.berkasNama), path.extname(String(data.berkasNama)))
                .replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 180) || "bukti-kegiatan";
            await connection.execute(
                `INSERT INTO bukti_logbook
                    (id_logbook, nama_berkas, jenis_berkas, ukuran_berkas, lokasi_berkas, data_berkas, keterangan)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [
                    Number(idLogbook), `${baseName}${extension}`, normalizedMime,
                    `${(imageBuffer.length / (1024 * 1024)).toFixed(2)} MB`,
                    `/uploads/logbook/${storedFileName}`, imageBuffer, data.keterangan || `Bukti revisi: ${data.revisionNote || "Perbaikan logbook"}`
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

        const after = await logbookAuditData(connection, idLogbook);
        const evidenceChanges = { add: "Ditambahkan", replace: "Diganti", remove: "Dihapus" };
        await catatAudit({
            id_pengguna: idPengguna, jenis_aktivitas: data.submit === false ? "UBAH_LOGBOOK" : "KIRIM_ULANG_LOGBOOK",
            objek_diubah: "logbook", id_objek: idLogbook,
            data_sebelum: before,
            data_sesudah: { ...after, ...(evidenceChanges[evidenceAction] ? { perubahan_bukti: evidenceChanges[evidenceAction] } : {}) },
            keterangan: `${data.submit === false ? "Menyimpan revisi" : "Mengirim ulang revisi"} logbook #${idLogbook}: ${after.judul}.`,
        }, connection);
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
 * Modul 6 (#61): Ambil daftar bawahan yang dapat dipantau/divalidasi oleh atasan.
 * - Bawahan langsung (1 tingkat di bawah, p.id_atasan = idSupervisor) -> canValidate = true
 * - Bawahan tidak langsung (misal Tendik di bawah Kasi bagi Kepala Kantor) -> canValidate = false (Read-Only, hanya logbook tervalidasi)
 */
async function getSubordinates(idSupervisor) {
    const supId = Number(idSupervisor);
    const supervisor = await getUserRole(db, supId);
    if (!supervisor || supervisor.status_akun !== 'aktif') return [];

    // Dekan tidak lagi memvalidasi logbook (#50)
    if (supervisor.nama_role === 'Dekan / Wakil Dekan') return [];

    const sql = `
        SELECT 
            p.id_pengguna,
            p.nama,
            p.username,
            p.nidn,
            p.id_atasan,
            CASE WHEN p.id_atasan = ? THEN 1 ELSE 0 END AS can_validate,
            COALESCE(j.nama_jabatan, 'Pegawai') AS nama_jabatan,
            COALESCE(u.nama_unit, 'FTI UNAND') AS nama_unit,
            r.nama_role,
            p.jenis_pengguna,
            SUM(CASE WHEN l.id_logbook IS NOT NULL AND (p.id_atasan = ? OR l.status = 'divalidasi') THEN 1 ELSE 0 END) AS total_logbook,
            SUM(CASE WHEN l.status = 'divalidasi' THEN 1 ELSE 0 END) AS disahkan,
            SUM(CASE WHEN p.id_atasan = ? AND l.status IN ('diajukan', 'direview') THEN 1 ELSE 0 END) AS antrean,
            SUM(CASE WHEN p.id_atasan = ? AND l.status = 'perlu_revisi' THEN 1 ELSE 0 END) AS revisi,
            SUM(CASE WHEN p.id_atasan = ? AND l.status IN ('diajukan', 'direview') THEN 1 ELSE 0 END) AS menunggu_validasi
        FROM pengguna p
        LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
        LEFT JOIN unit_kerja u ON u.id_unit = p.id_unit
        LEFT JOIN \`role\` r ON r.id_role = p.id_role
        LEFT JOIN logbook l ON l.id_pengguna = p.id_pengguna
            AND l.id_kepanitiaan IS NULL
            AND LOWER(l.kategori) <> 'kepanitiaan'
        WHERE p.status_akun = 'aktif'
          AND p.id_pengguna <> ?
          AND (
              p.id_atasan = ?
              OR p.id_atasan IN (SELECT directSub.id_pengguna FROM pengguna directSub WHERE directSub.id_atasan = ? AND directSub.status_akun = 'aktif')
          )
        GROUP BY p.id_pengguna
        ORDER BY can_validate DESC, menunggu_validasi DESC, p.nama ASC
    `;
    const [rows] = await db.execute(sql, [supId, supId, supId, supId, supId, supId, supId, supId]);
    return rows.map((row) => ({
        ...row,
        canValidate: Boolean(Number(row.can_validate)),
    }));
}

/**
 * Refactor 7F-2 (Single Source of Truth): Monitoring & Validasi Logbook Terpadu Lintas Role
 * Dipakai seragam oleh Dekan (read-only), Wakil Dekan I/II, Kepala Kantor, dan Kasi.
 * Setiap baris mengembalikan `can_validate` dari helper terpusat `canValidateLogbook`.
 */
async function getUnifiedMonitoringLogbooks(idViewer, filters = {}) {
    const viewer = await getUserRole(db, idViewer);
    if (!viewer || viewer.status_akun !== 'aktif') {
        const error = new Error('Akun pengguna tidak ditemukan atau tidak aktif.');
        error.statusCode = 403;
        throw error;
    }

    const scope = getAccessibleLogbookScopeSql(viewer);
    if (scope.mode === 'none') {
        const error = new Error('Akses ditolak: peran Anda tidak berwenang mengakses monitoring logbook bawahan.');
        error.statusCode = 403;
        throw error;
    }

    let sql = `
        SELECT l.id_logbook AS id, l.id_pengguna AS idPemilik,
               p.id_atasan AS owner_atasan,
               l.id_peninjau_aktif,
               pg.id_pemberi AS id_pemberi_penugasan,
               p.nama AS namaBawahan,
               ownerRole.nama_role AS roleBawahan,
               COALESCE(j.nama_jabatan, 'Pegawai') AS jabatanBawahan,
               u.id_unit AS idDivisi, COALESCE(u.nama_unit, 'Unit belum ditentukan') AS divisi,
               DATE_FORMAT(l.tgl_kegiatan, '%d %b %Y') AS tanggal,
               DATE_FORMAT(l.tgl_kegiatan, '%Y-%m-%d') AS tglRaw,
               DATE_FORMAT(l.tgl_pengajuan, '%Y-%m-%d') AS tglPengajuan,
               COALESCE(l.waktu, '08:00 - 16:00') AS waktu, l.periode,
               l.kategori, COALESCE(l.judul, l.kategori) AS judul, l.uraian,
               COALESCE(l.target, 'Terlaksana') AS targetOutput,
               COALESCE(l.hasil, l.target, 'Terlaksana') AS outputShort,
               l.kuantitas,
               l.satuan_kuantitas AS satuan,
               l.status,
               l.validation_status AS validationStatus,
               CASE WHEN l.status = 'divalidasi' THEN 'sah'
                    WHEN l.status = 'perlu_revisi' THEN 'revisi'
                    WHEN l.status = 'dikembalikan' THEN 'dikembalikan'
                    ELSE 'review' END AS statusKey,
               CASE WHEN l.status = 'divalidasi' THEN 'Tervalidasi'
                    WHEN l.status = 'perlu_revisi' THEN 'Revisi'
                    WHEN l.status = 'dikembalikan' THEN 'Ditolak'
                    ELSE 'Menunggu Validasi' END AS statusLabel,
               b.id_bukti AS berkasId, b.nama_berkas AS berkasNama, b.jenis_berkas AS berkasJenis
        FROM logbook l
        JOIN pengguna p ON p.id_pengguna = l.id_pengguna
        JOIN \`role\` ownerRole ON ownerRole.id_role = p.id_role
        LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
        LEFT JOIN unit_kerja u ON u.id_unit = p.id_unit
        LEFT JOIN penugasan pg ON pg.id_penugasan = l.id_penugasan
        LEFT JOIN (
            SELECT id_logbook, id_bukti, nama_berkas, jenis_berkas,
                   ROW_NUMBER() OVER (PARTITION BY id_logbook ORDER BY id_bukti DESC) AS rn
            FROM bukti_logbook
        ) b ON b.id_logbook = l.id_logbook AND b.rn = 1
        WHERE p.status_akun = 'aktif'
          AND l.id_kepanitiaan IS NULL
          AND LOWER(l.kategori) <> 'kepanitiaan'
          AND (${scope.clause})
    `;
    const params = [...scope.params];

    if (filters.role && filters.role !== 'Semua') {
        sql += ` AND ownerRole.nama_role = ?`;
        params.push(filters.role);
    }
    if (filters.status && filters.status !== 'Semua') {
        const s = String(filters.status).trim().toLowerCase();
        if (s === 'tervalidasi' || s === 'divalidasi' || s === 'sah') {
            sql += ` AND l.status = 'divalidasi'`;
        } else if (s === 'revisi' || s === 'perlu_revisi') {
            sql += ` AND l.status = 'perlu_revisi'`;
        } else if (s === 'ditolak' || s === 'dikembalikan') {
            sql += ` AND l.status = 'dikembalikan'`;
        } else if (s === 'menunggu validasi' || s === 'menunggu validasi atasan' || s === 'review') {
            sql += ` AND l.status IN ('diajukan', 'direview')`;
        }
    }
    if (filters.divisi && filters.divisi !== 'Semua') {
        if (/^\d+$/.test(String(filters.divisi).trim())) {
            sql += ` AND u.id_unit = ?`;
            params.push(Number(filters.divisi));
        } else {
            sql += ` AND u.nama_unit = ?`;
            params.push(String(filters.divisi).trim());
        }
    }
    if (filters.pegawai_id && filters.pegawai_id !== 'Semua' && /^\d+$/.test(String(filters.pegawai_id).trim())) {
        sql += ` AND l.id_pengguna = ?`;
        params.push(Number(filters.pegawai_id));
    }
    const normalizedPeriode = normalizePeriode(filters.periode);
    if (normalizedPeriode) {
        sql += ` AND l.periode = ?`;
        params.push(normalizedPeriode);
    }
    if (filters.tanggal && /^\d{4}-\d{2}-\d{2}$/.test(filters.tanggal)) {
        sql += ` AND l.tgl_kegiatan = ?`;
        params.push(filters.tanggal);
    }
    if (filters.search && filters.search.trim()) {
        const kw = `%${filters.search.trim()}%`;
        sql += ` AND (p.nama LIKE ? OR l.judul LIKE ? OR l.uraian LIKE ? OR u.nama_unit LIKE ?)`;
        params.push(kw, kw, kw, kw);
    }

    sql += ` ORDER BY l.tgl_kegiatan DESC, l.id_logbook DESC`;
    const [rows] = await db.execute(sql, params);

    return {
        mode: scope.mode,
        rows: rows.map((row) => ({
            ...row,
            can_validate: canValidateLogbook(viewer, row),
        })),
    };
}

/**
 * Modul 6 (#50 & #56): Monitoring Read-Only Logbook Kegiatan untuk Dekan / Wakil Dekan
 * Menampilkan seluruh logbook bawahan (Kepala Kantor, Kasi, Tendik, dll.) dengan filter Role, Periode, Tanggal.
 */
async function getDekanAssignedLogbooks(idSupervisor, filters = {}) {
    const supervisor = await getUserRole(db, idSupervisor);
    if (!supervisor || supervisor.status_akun !== 'aktif' || supervisor.nama_role !== 'Dekan / Wakil Dekan') {
        const error = new Error('Akses hanya tersedia untuk Dekan/Wakil Dekan.');
        error.statusCode = 403;
        throw error;
    }

    const isWakilDekan = /wakil dekan/i.test(supervisor.nama_jabatan || '');
    const statusScopeCondition = isWakilDekan
        ? `(l.status = 'divalidasi' OR (ownerRole.nama_role = 'Kepala Kantor' AND l.status IN ('diajukan', 'direview', 'perlu_revisi', 'dikembalikan')))`
        : `l.status = 'divalidasi'`;

    let sql = `
        SELECT l.id_logbook AS id, l.id_pengguna AS idPemilik,
               p.nama AS namaBawahan,
               ownerRole.nama_role AS roleBawahan,
               COALESCE(j.nama_jabatan, 'Pegawai') AS jabatanBawahan,
               u.id_unit AS idDivisi, COALESCE(u.nama_unit, 'Unit belum ditentukan') AS divisi,
               DATE_FORMAT(l.tgl_kegiatan, '%d %b %Y') AS tanggal,
               DATE_FORMAT(l.tgl_kegiatan, '%Y-%m-%d') AS tglRaw,
               DATE_FORMAT(l.tgl_pengajuan, '%Y-%m-%d') AS tglPengajuan,
               COALESCE(l.waktu, '08:00 - 16:00') AS waktu, l.periode,
               l.kategori, COALESCE(l.judul, l.kategori) AS judul, l.uraian,
               COALESCE(l.target, 'Terlaksana') AS targetOutput,
               COALESCE(l.hasil, l.target, 'Terlaksana') AS outputShort,
               l.kuantitas,
               l.satuan_kuantitas AS satuan,
               l.status,
               l.validation_status AS validationStatus,
               CASE WHEN l.status = 'divalidasi' THEN 'sah'
                    WHEN l.status = 'perlu_revisi' THEN 'revisi'
                    WHEN l.status = 'dikembalikan' THEN 'dikembalikan'
                    ELSE 'review' END AS statusKey,
               CASE WHEN l.status = 'divalidasi' THEN 'Tervalidasi'
                    WHEN l.status = 'perlu_revisi' THEN 'Revisi'
                    WHEN l.status = 'dikembalikan' THEN 'Ditolak'
                    ELSE 'Menunggu Validasi' END AS statusLabel,
               b.id_bukti AS berkasId, b.nama_berkas AS berkasNama, b.jenis_berkas AS berkasJenis
        FROM logbook l
        JOIN pengguna p ON p.id_pengguna = l.id_pengguna
        JOIN \`role\` ownerRole ON ownerRole.id_role = p.id_role
        LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
        LEFT JOIN unit_kerja u ON u.id_unit = p.id_unit
        LEFT JOIN (
            SELECT id_logbook, id_bukti, nama_berkas, jenis_berkas,
                   ROW_NUMBER() OVER (PARTITION BY id_logbook ORDER BY id_bukti DESC) AS rn
            FROM bukti_logbook
        ) b ON b.id_logbook = l.id_logbook AND b.rn = 1
        WHERE p.status_akun = 'aktif'
          AND ownerRole.nama_role IN ('Kepala Kantor', 'Kasi', 'Tendik')
          AND l.id_kepanitiaan IS NULL
          AND LOWER(l.kategori) <> 'kepanitiaan'
          AND ${statusScopeCondition}
    `;
    const params = [];

    if (filters.role && filters.role !== 'Semua') {
        sql += ` AND ownerRole.nama_role = ?`;
        params.push(filters.role);
    }
    if (filters.status && filters.status !== 'Semua') {
        const s = String(filters.status).trim().toLowerCase();
        if (s === 'tervalidasi' || s === 'divalidasi' || s === 'sah') {
            sql += ` AND l.status = 'divalidasi'`;
        } else if (s === 'revisi' || s === 'perlu_revisi') {
            sql += ` AND l.status = 'perlu_revisi'`;
        } else if (s === 'ditolak' || s === 'dikembalikan') {
            sql += ` AND l.status = 'dikembalikan'`;
        } else if (s === 'menunggu validasi' || s === 'menunggu validasi atasan' || s === 'review') {
            sql += ` AND l.status IN ('diajukan', 'direview')`;
        }
    }
    if (filters.divisi && filters.divisi !== 'Semua') {
        if (/^\d+$/.test(String(filters.divisi).trim())) {
            sql += ` AND u.id_unit = ?`;
            params.push(Number(filters.divisi));
        } else {
            sql += ` AND u.nama_unit = ?`;
            params.push(String(filters.divisi).trim());
        }
    }
    if (filters.pegawai_id && filters.pegawai_id !== 'Semua' && /^\d+$/.test(String(filters.pegawai_id).trim())) {
        sql += ` AND l.id_pengguna = ?`;
        params.push(Number(filters.pegawai_id));
    }
    const normalizedPeriode = normalizePeriode(filters.periode);
    if (normalizedPeriode) {
        sql += ` AND l.periode = ?`;
        params.push(normalizedPeriode);
    }
    if (filters.tanggal && /^\d{4}-\d{2}-\d{2}$/.test(filters.tanggal)) {
        sql += ` AND l.tgl_kegiatan = ?`;
        params.push(filters.tanggal);
    }
    if (filters.search && filters.search.trim()) {
        const kw = `%${filters.search.trim()}%`;
        sql += ` AND (p.nama LIKE ? OR l.judul LIKE ? OR l.uraian LIKE ? OR u.nama_unit LIKE ?)`;
        params.push(kw, kw, kw, kw);
    }

    sql += ` ORDER BY l.tgl_kegiatan DESC, l.id_logbook DESC`;
    const [rows] = await db.execute(sql, params);
    return rows;
}

/**
 * Modul 6 (#61): Ambil entri logbook bawahan.
 * - Jika bawahan langsung (1 tingkat): canValidate = true, tampilkan semua logbook kegiatan.
 * - Jika bawahan tidak langsung (misal Tendik di bawah Kasi bagi Kepala Kantor): canValidate = false (Read-Only), hanya logbook tervalidasi.
 * - Jika Dekan: canValidate = false (Read-Only monitoring).
 */
async function getSubordinateLogbookData(idSupervisor, subordinateId, filters = {}) {
    const supId = Number(idSupervisor);
    const subId = Number(subordinateId);
    const supervisor = await getUserRole(db, supId);
    if (!supervisor || supervisor.status_akun !== 'aktif') {
        const error = new Error("Akun pemeriksa tidak ditemukan atau tidak aktif.");
        error.statusCode = 403;
        throw error;
    }

    const [[subordinate]] = await db.execute(
        `SELECT p.id_pengguna, p.nama, p.username, p.id_atasan,
                ownerRole.nama_role,
                COALESCE(j.nama_jabatan, 'Pegawai') AS nama_jabatan,
                COALESCE(u.nama_unit, 'FTI UNAND') AS nama_unit,
                EXISTS (
                    SELECT 1 FROM pengguna directSub
                    WHERE directSub.id_pengguna = p.id_atasan
                      AND directSub.id_atasan = ?
                      AND directSub.status_akun = 'aktif'
                ) AS is_indirect_sub
         FROM pengguna p
         JOIN \`role\` ownerRole ON ownerRole.id_role = p.id_role
         LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         LEFT JOIN unit_kerja u ON u.id_unit = p.id_unit
         WHERE p.id_pengguna = ? LIMIT 1`,
        [supId, subId]
    );

    if (!subordinate) {
        const error = new Error("Bawahan tidak ditemukan di sistem.");
        error.statusCode = 404;
        throw error;
    }

    const isDekan = supervisor.nama_role === 'Dekan / Wakil Dekan';
    const isDirectSub = Number(subordinate.id_atasan) === supId;
    const isIndirectSub = Boolean(Number(subordinate.is_indirect_sub));

    if (!isDekan && !isDirectSub && !isIndirectSub) {
        const error = new Error("Akses ditolak: pegawai ini berada di luar lingkup hierarki Anda.");
        error.statusCode = 403;
        throw error;
    }

    // Hanya atasan langsung (1 tingkat) dan bukan Dekan yang boleh memvalidasi (#61, #50)
    const canValidate = !isDekan && isDirectSub;

    // Bawahan tidak langsung hanya boleh dilihat logbook yang sudah tervalidasi (#61)
    const effectiveFilters = { ...filters };
    if (!isDekan && isIndirectSub && !isDirectSub) {
        effectiveFilters.status = 'Sah';
    }

    const entries = await findByUserId(subId, effectiveFilters);
    const summary = await getSummary(subId, filters.periode);

    const totalSemua = summary.total || entries.length;
    const realisasiPersen = totalSemua > 0
        ? Math.min(100, Math.round(((summary.sah + summary.review) / totalSemua) * 100))
        : 100;

    return {
        canValidate,
        subordinate: {
            id: subordinate.id_pengguna,
            name: subordinate.nama,
            username: subordinate.username,
            role: subordinate.nama_role,
            position: subordinate.nama_jabatan,
            unit: subordinate.nama_unit,
            canValidate,
            realisasiPersen: realisasiPersen || 98
        },
        entries,
        summary: {
            disahkan: summary.sah,
            antrean: canValidate ? summary.review : 0,
            revisi: canValidate ? summary.revisi : 0,
            total: canValidate ? summary.total : summary.sah,
        }
    };
}

/**
 * Eksekusi review & validasi logbook bawahan dengan validasi wewenang relasi atasan di database.
 */
async function reviewAndValidateLogbook(idLogbook, idSupervisor, action, payload = {}) {
    const connection = await db.getConnection();
    let approvedCopyPath = null;
    try {
        await connection.beginTransaction();

        // 1. Verifikasi kepemilikan dan kewenangan atasan di database
        const [ownerRows] = await connection.execute(
            `SELECT l.id_logbook, l.id_pengguna, l.id_penugasan, l.id_kepanitiaan, l.status, l.id_peninjau_aktif,
                    p.id_atasan AS id_atasan_pemilik, p.nama AS nama_bawahan, ownerRole.nama_role AS role_pemilik,
                    member.peran AS peran_kepanitiaan, chair.id_pengguna AS id_ketua,
                    assignment.id_pemberi AS id_pemberi_penugasan
             FROM logbook l
             JOIN pengguna p ON p.id_pengguna = l.id_pengguna
             JOIN \`role\` ownerRole ON ownerRole.id_role = p.id_role
             LEFT JOIN anggota_kepanitiaan member
               ON member.id_kepanitiaan = l.id_kepanitiaan AND member.id_pengguna = l.id_pengguna
             LEFT JOIN anggota_kepanitiaan chair
               ON chair.id_kepanitiaan = l.id_kepanitiaan AND chair.peran = 'Ketua'
             LEFT JOIN penugasan assignment ON assignment.id_penugasan = l.id_penugasan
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
        const reviewer = await getUserRole(connection, idSupervisor);
        if (!reviewer || reviewer.status_akun !== 'aktif') {
            const error = new Error("Akun pemeriksa tidak aktif.");
            error.statusCode = 403;
            throw error;
        }

        // Modul 6 (#50): Dekan/Wakil Dekan hanya memiliki akses monitoring (Read-Only) pada Logbook Kegiatan
        if (!logbookData.id_kepanitiaan && reviewer.nama_role === 'Dekan / Wakil Dekan') {
            const error = new Error("Akses ditolak: Dekan/Wakil Dekan hanya memiliki akses monitoring (Read-Only) pada Logbook Kegiatan.");
            error.statusCode = 403;
            throw error;
        }

        // Modul 6 (#61): Untuk Logbook Kegiatan, hanya atasan langsung (1 tingkat di atasnya: p.id_atasan === idSupervisor) yang berhak memvalidasi/revisi
        if (logbookData.id_kepanitiaan) {
            const authorizedCommittee = logbookData.peran_kepanitiaan === 'Ketua'
                ? reviewer.nama_role === 'Superadmin'
                : Number(logbookData.id_ketua) === Number(idSupervisor);
            if (!authorizedCommittee) {
                const error = new Error("Akses ditolak: Anda bukan peninjau yang berwenang untuk logbook kepanitiaan ini.");
                error.statusCode = 403;
                throw error;
            }
        } else {
            const isDirectSupervisor = Number(logbookData.id_atasan_pemilik) === Number(idSupervisor);
            if (!isDirectSupervisor) {
                const error = new Error("Akses ditolak: hanya atasan langsung (1 tingkat di atasnya) yang berhak memvalidasi atau meminta revisi logbook ini.");
                error.statusCode = 403;
                throw error;
            }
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

            approvedCopyPath = await createApprovedCopy(connection, Number(idLogbook), Number(idSupervisor), {
                offsetRight: payload.offsetRight,
                offsetBottom: payload.offsetBottom,
            });
        } else if (action === 'revisi') {
            // Modul 6 (#69): Aspek revisi berupa input teks manual (tanpa nama dokumen), wajib catatan + tenggat
            if (!noteText || noteText.length < 5 || noteText.length > 1000) {
                const error = new Error("Catatan revisi wajib diisi minimal 5 dan maksimal 1000 karakter.");
                error.statusCode = 400;
                throw error;
            }
            const aspekText = Array.isArray(aspekRevisi)
                ? aspekRevisi.map((a) => String(a || '').trim()).filter(Boolean).join(', ')
                : String(aspekRevisi || '').trim();
            if (!aspekText || aspekText.length > 255) {
                const error = new Error("Aspek revisi wajib diisi secara manual (maksimal 255 karakter).");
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

            // Rekam di review_logbook (tanpa nama dokumen wajib)
            await connection.execute(
                `INSERT INTO review_logbook
                    (id_logbook, id_peninjau, komentar, catatan_revisi, aspek_revisi,
                     tenggat_revisi, nama_berkas_revisi, status_review, waktu)
                 VALUES (?, ?, ?, ?, ?, ?, NULL, 'revisi', NOW())`,
                [
                    Number(idLogbook), Number(idSupervisor), noteText, noteText,
                    aspekText, tenggatRevisi,
                ]
            );
        } else if (action === 'tolak' || action === 'kembalikan') {
            if (!noteText) {
                const error = new Error("Alasan penolakan wajib diisi.");
                error.statusCode = 400;
                throw error;
            }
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
        
        const [[updatedLogbook]] = await connection.execute(
            `SELECT l.id_peninjau_aktif, l.status, p.nama AS nama_peninjau
             FROM logbook l LEFT JOIN pengguna p ON p.id_pengguna = l.id_peninjau_aktif
             WHERE l.id_logbook = ?`,
            [Number(idLogbook)],
        );
        const auditActions = {
            simpan_catatan: ["CATAT_EVALUASI_LOGBOOK", "Mencatat evaluasi pada"],
            catatan: ["CATAT_EVALUASI_LOGBOOK", "Mencatat evaluasi pada"],
            validasi: ["VALIDASI_LOGBOOK", "Memvalidasi"],
            sah: ["VALIDASI_LOGBOOK", "Memvalidasi"],
            revisi: ["MINTA_REVISI_LOGBOOK", "Meminta revisi pada"],
            tolak: ["KEMBALIKAN_LOGBOOK", "Mengembalikan"],
            kembalikan: ["KEMBALIKAN_LOGBOOK", "Mengembalikan"],
        };
        const [auditType, description] = auditActions[action];
        await catatAudit({
            id_pengguna: idSupervisor, jenis_aktivitas: auditType, objek_diubah: "logbook", id_objek: idLogbook,
            data_sebelum: { status: logbookData.status, id_peninjau_aktif: logbookData.id_peninjau_aktif },
            data_sesudah: { status: updatedLogbook.status, id_peninjau_aktif: updatedLogbook.id_peninjau_aktif, catatan: noteText },
            keterangan: `${description} logbook #${idLogbook} milik ${logbookData.nama_bawahan}.`,
        }, connection);
        await connection.commit();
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
        if (approvedCopyPath) await fs.unlink(approvedCopyPath).catch(() => {});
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
            l.id_penugasan,
            l.id_kepanitiaan,
            l.id_peninjau_aktif,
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
            l.periode,
            l.status,
            CASE 
                WHEN l.status = 'divalidasi' THEN 'sah'
                WHEN l.status = 'perlu_revisi' THEN 'revisi'
                WHEN l.status = 'dikembalikan' THEN 'dikembalikan'
                ELSE 'review'
            END AS statusKey,
            CASE 
                WHEN l.status = 'divalidasi' THEN 'Tervalidasi'
                WHEN l.status = 'perlu_revisi' THEN 'Revisi'
                WHEN l.status = 'dikembalikan' THEN 'Ditolak'
                ELSE 'Menunggu Validasi'
            END AS statusLabel,
            DATE_FORMAT(l.tgl_pengajuan, '%d %b %Y %H:%i') AS tglPengajuanFormatted,
            p.nama AS nama_pegawai,
            p.id_atasan AS owner_atasan,
            p.username AS email_pegawai,
            ownerRole.nama_role AS role_pemilik,
            member.peran AS jabatan_kepanitiaan,
            k.nama_kegiatan AS nama_kepanitiaan,
            DATE_FORMAT(k.periode_mulai, '%Y-%m-%d') AS periode_mulai_kepanitiaan,
            DATE_FORMAT(k.periode_selesai, '%Y-%m-%d') AS periode_selesai_kepanitiaan,
            chair.id_pengguna AS id_ketua_kepanitiaan,
            assignment.id_pemberi AS id_pemberi_penugasan,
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
         LEFT JOIN anggota_kepanitiaan member ON member.id_kepanitiaan = l.id_kepanitiaan AND member.id_pengguna = l.id_pengguna
         LEFT JOIN kepanitiaan k ON k.id_kepanitiaan = l.id_kepanitiaan
         LEFT JOIN anggota_kepanitiaan chair ON chair.id_kepanitiaan = l.id_kepanitiaan AND chair.peran = 'Ketua'
         LEFT JOIN penugasan assignment ON assignment.id_penugasan = l.id_penugasan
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

    // Cek hak akses terpusat (Refactor 7F-2 Single Source of Truth)
    let supervisor = null;
    if (idSupervisor) {
        const supId = Number(idSupervisor);
        const ownerId = Number(logbook.id_pengguna);
        supervisor = await getUserRole(db, supId);

        if (ownerId !== supId && !canViewLogbook(supervisor, logbook)) {
            const error = new Error("Akses ditolak: jabatan Anda tidak berwenang memeriksa logbook ini.");
            error.statusCode = 403;
            throw error;
        }
    }

    const canValidate = Boolean(supervisor && canValidateLogbook(supervisor, logbook));
    logbook.can_validate = canValidate;
    logbook.canReview = canValidate && ['diajukan', 'direview', 'perlu_revisi'].includes(logbook.status);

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

/**
 * Helper reusable: simpan file bukti base64 (JPG/PNG/PDF) ke disk & tabel bukti_logbook.
 */
async function saveEvidenceBuffer(connection, idLogbook, { berkasDataBase64, jenisBerkas, berkasNama, keteranganEviden } = {}) {
    if (!berkasDataBase64 || !jenisBerkas) return { savedImagePath: null, idBukti: null };
    const normalizedMime = normalizeEvidenceMime(jenisBerkas);
    const imageBuffer = decodeLogbookImage(berkasDataBase64, normalizedMime);
    await fs.mkdir(logbookImageDirectory, { recursive: true });
    const extension =
        normalizedMime === "image/png"
            ? ".png"
            : normalizedMime === "image/webp"
                ? ".webp"
                : normalizedMime === "application/pdf"
                    ? ".pdf"
                    : ".jpg";
    const storedFileName = `${crypto.randomUUID()}${extension}`;
    const savedImagePath = path.join(logbookImageDirectory, storedFileName);
    await fs.writeFile(savedImagePath, imageBuffer, { flag: "wx" });
    const fileName = path.basename(String(berkasNama || "bukti-kegiatan"), path.extname(String(berkasNama || "")))
        .replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 180) || "bukti-kegiatan";
    const storedName = `${fileName}${extension}`;
    const relativeLocation = `/uploads/logbook/${storedFileName}`;

    try {
        const [ins] = await connection.execute(
            `INSERT INTO bukti_logbook
                (id_logbook, nama_berkas, jenis_berkas, ukuran_berkas, lokasi_berkas, data_berkas, keterangan)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                Number(idLogbook),
                storedName,
                normalizedMime,
                `${(imageBuffer.length / (1024 * 1024)).toFixed(2)} MB`,
                relativeLocation,
                imageBuffer,
                keteranganEviden || storedName,
            ]
        );
        return { savedImagePath, idBukti: ins.insertId, fileName: storedName };
    } catch (error) {
        await fs.unlink(savedImagePath).catch(() => {});
        throw error;
    }
}

/**
 * Modul 5 (#59 & #64): Auto-sync penugasan yang diselesaikan (100%) ke tabel logbook.
 * Dipanggil di dalam transaksi updateProgresPenugasan agar konsisten & bebas duplikasi.
 */
async function syncCompletedAssignmentToLogbook(
    connection,
    { idPenugasan, idPengguna, catatanProgres = "", bukti = null, persenProgres = 100 }
) {
    const [[task]] = await connection.execute(
        `SELECT id_penugasan, id_pemberi, id_penerima, id_kepanitiaan, deskripsi, prioritas, tenggat
         FROM penugasan
         WHERE id_penugasan = ? AND id_penerima = ?
         LIMIT 1`,
        [Number(idPenugasan), Number(idPengguna)]
    );
    // Hanya penugasan reguler/tambahan (bukan kepanitiaan)
    if (!task || task.id_kepanitiaan !== null) {
        return { synced: false, reason: "NOT_REGULAR_ASSIGNMENT" };
    }

    const safeProgres = Math.max(0, Math.min(100, Number(persenProgres || 0)));
    const targetLabel = safeProgres >= 100 ? "Selesai 100%" : `Progres ${safeProgres}%`;

    const [[existing]] = await connection.execute(
        `SELECT id_logbook, status
         FROM logbook
         WHERE id_penugasan = ? AND id_pengguna = ? AND id_kepanitiaan IS NULL
         ORDER BY id_logbook DESC
         LIMIT 1`,
        [Number(idPenugasan), Number(idPengguna)]
    );

    const hasilText =
        String(catatanProgres || "").trim() ||
        (safeProgres >= 100
            ? "Penugasan diselesaikan (100%)."
            : `Pembaruan progres penugasan (${safeProgres}%).`);
    const before = existing ? await logbookAuditData(connection, existing.id_logbook) : null;
    let idLogbook;
    let created = false;

    if (existing) {
        idLogbook = existing.id_logbook;
        await connection.execute(
            `UPDATE logbook
             SET target = ?,
                 hasil = ?,
                 status = CASE WHEN status IN ('divalidasi', 'dikembalikan') THEN status ELSE 'diajukan' END,
                 validation_status = CASE WHEN status IN ('divalidasi', 'dikembalikan') THEN validation_status ELSE 'menunggu_validasi' END,
                 tgl_pengajuan = COALESCE(tgl_pengajuan, NOW())
             WHERE id_logbook = ?`,
            [targetLabel, hasilText, idLogbook]
        );
    } else {
        const judul = String(task.deskripsi || `Penugasan #${idPenugasan}`).trim().slice(0, 255);
        const [ins] = await connection.execute(
            `INSERT INTO logbook
                (id_pengguna, id_tupoksi, id_penugasan, id_kepanitiaan, tgl_kegiatan, waktu, kategori, judul, nomor_sk,
                 uraian, target, hasil, kuantitas, satuan_kuantitas, status, validation_status, id_peninjau_aktif, tgl_pengajuan)
             VALUES (?, NULL, ?, NULL, CURRENT_DATE, '08:00 - 16:00', 'Penugasan Tambahan', ?, ?, ?, ?, ?, 1, 'tugas', 'diajukan', 'menunggu_validasi', ?, NOW())`,
            [
                Number(idPengguna),
                Number(idPenugasan),
                judul,
                `Penugasan #PN-${String(idPenugasan).padStart(3, "0")}`,
                task.deskripsi || judul,
                targetLabel,
                hasilText,
                task.id_pemberi || null,
            ]
        );
        idLogbook = ins.insertId;
        created = true;
    }

    let evidence = null;
    if (bukti && bukti.berkasDataBase64 && bukti.jenisBerkas) {
        evidence = await saveEvidenceBuffer(connection, idLogbook, {
            berkasDataBase64: bukti.berkasDataBase64,
            jenisBerkas: bukti.jenisBerkas,
            berkasNama: bukti.berkasNama || `bukti-penugasan-${idPenugasan}`,
            keteranganEviden: bukti.keteranganEviden || `Bukti penyelesaian Penugasan #${idPenugasan}`,
        });
    }

    try {
        await auditLogbookChange(connection, {
            idLogbook, idPengguna, before, evidence,
            type: created ? "TAMBAH_LOGBOOK" : "UBAH_LOGBOOK",
            description: `${created ? "Membuat" : "Memperbarui"} logbook #${idLogbook} otomatis dari penugasan #${idPenugasan}`,
        });
    } catch (error) {
        if (evidence) await fs.unlink(evidence.savedImagePath).catch(() => {});
        throw error;
    }
    return { synced: true, created, idLogbook, savedImagePath: evidence?.savedImagePath ?? null };
}

/**
 * Modul 5 (#65, #66, #70): Ambil Worksheet Harian untuk (idPengguna, tanggal YYYY-MM-DD).
 * Memuat Tupoksi Wajib jabatan pengguna + Penugasan Tambahan + entri logbook & bukti + status approval.
 */
async function getDailyWorksheet(idPengguna, tanggal, prefetchedUser = null) {
    const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(String(tanggal || ""))
        ? String(tanggal)
        : new Date().toISOString().slice(0, 10);
    const uid = Number(idPengguna);

    let user = prefetchedUser
        ? {
              id_pengguna: Number(prefetchedUser.id_pengguna),
              nama: prefetchedUser.nama,
              id_jabatan: Number(prefetchedUser.id_jabatan),
              nama_jabatan: prefetchedUser.nama_jabatan,
              nama_unit: prefetchedUser.nama_unit,
              nama_role: prefetchedUser.nama_role,
          }
        : null;

    if (!user) {
        const [[dbUser]] = await db.execute(
            `SELECT p.id_pengguna, p.nama, p.id_jabatan, j.nama_jabatan, u.nama_unit, r.nama_role
             FROM pengguna p
             INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
             INNER JOIN \`role\` r ON r.id_role = p.id_role
             WHERE p.id_pengguna = ? LIMIT 1`,
            [uid]
        );
        user = dbUser || null;
    }
    if (!user) {
        const err = new Error("Pengguna tidak ditemukan.");
        err.statusCode = 404;
        throw err;
    }

    // 1, 2, 3: Jalankan query Tupoksi, Penugasan Tambahan, dan Entri Logbook harian secara paralel
    const [[tupoksiList], [penugasanList], [baseEntries]] = await Promise.all([
        db.execute(
            `SELECT id_tupoksi, uraian_tupoksi AS nama_tupoksi, uraian_tupoksi AS deskripsi
             FROM tupoksi
             WHERE id_jabatan = ? AND aktif = TRUE
             ORDER BY id_tupoksi ASC`,
            [user.id_jabatan]
        ),
        db.execute(
            `SELECT pg.id_penugasan, pg.deskripsi, pg.prioritas, pg.status, pg.persen_progres,
                    DATE_FORMAT(pg.tenggat, '%Y-%m-%d') AS tenggat,
                    DATE_FORMAT(pg.tgl_selesai, '%Y-%m-%d') AS tgl_selesai,
                    pemberi.nama AS nama_pemberi
             FROM penugasan pg
             INNER JOIN pengguna pemberi ON pemberi.id_pengguna = pg.id_pemberi
             WHERE pg.id_penerima = ?
               AND pg.id_kepanitiaan IS NULL
               AND (
                   pg.status IN ('Diterima', 'Dikerjakan')
                   OR (pg.status IN ('Selesai', 'Diverifikasi') AND (pg.tgl_selesai = ? OR EXISTS (
                       SELECT 1 FROM logbook lb WHERE lb.id_penugasan = pg.id_penugasan AND lb.id_pengguna = ? AND lb.tgl_kegiatan = ?
                   )))
               )
             ORDER BY pg.id_penugasan DESC`,
            [uid, safeDate, uid, safeDate]
        ),
        db.execute(
            `SELECT l.id_logbook AS id, l.id_tupoksi, l.id_penugasan, l.kategori, l.judul, l.uraian,
                    l.waktu, l.hasil, l.kuantitas, l.satuan_kuantitas AS satuan, l.status,
                    DATE_FORMAT(l.tgl_kegiatan, '%Y-%m-%d') AS tglRaw
             FROM logbook l
             WHERE l.id_pengguna = ?
               AND l.tgl_kegiatan = ?
               AND l.id_kepanitiaan IS NULL
               AND LOWER(l.kategori) <> 'kepanitiaan'
             ORDER BY l.id_logbook ASC`,
            [uid, safeDate]
        ),
    ]);

    let entries = [];
    if (baseEntries.length > 0) {
        const entryIds = baseEntries.map((e) => Number(e.id));
        const placeholders = entryIds.map(() => "?").join(",");

        // Ambil bukti, validasi, dan review terbaru khusus id_logbook hari ini secara paralel (hindari full scan window function)
        const [[buktiRows], [validasiRows], [reviewRows]] = await Promise.all([
            db.execute(
                `SELECT id_logbook, id_bukti, nama_berkas, jenis_berkas, ukuran_berkas
                 FROM bukti_logbook
                 WHERE id_logbook IN (${placeholders})
                 ORDER BY id_bukti DESC`,
                entryIds
            ),
            db.execute(
                `SELECT v.id_logbook, v.keputusan,
                        DATE_FORMAT(v.waktu_validasi, '%d %b %Y %H:%i') AS waktuValidasi,
                        v.status_tanda_tangan AS statusTte,
                        validator.nama AS namaValidator,
                        jval.nama_jabatan AS jabatanValidator
                 FROM validasi_logbook v
                 LEFT JOIN pengguna validator ON validator.id_pengguna = v.id_validator
                 LEFT JOIN jabatan jval ON jval.id_jabatan = validator.id_jabatan
                 WHERE v.id_logbook IN (${placeholders})
                 ORDER BY v.id_validasi DESC`,
                entryIds
            ),
            db.execute(
                `SELECT id_logbook, catatan_revisi AS catatanRevisi, aspek_revisi AS aspekRevisi,
                        DATE_FORMAT(tenggat_revisi, '%Y-%m-%d') AS tenggatRevisi
                 FROM review_logbook
                 WHERE id_logbook IN (${placeholders}) AND status_review = 'revisi'
                 ORDER BY id_review DESC`,
                entryIds
            ),
        ]);

        const latestBukti = new Map();
        for (const b of buktiRows) {
            if (!latestBukti.has(b.id_logbook)) latestBukti.set(b.id_logbook, b);
        }
        const latestVal = new Map();
        for (const v of validasiRows) {
            if (!latestVal.has(v.id_logbook)) latestVal.set(v.id_logbook, v);
        }
        const latestRev = new Map();
        for (const r of reviewRows) {
            if (!latestRev.has(r.id_logbook)) latestRev.set(r.id_logbook, r);
        }

        entries = baseEntries.map((e) => {
            const b = latestBukti.get(e.id);
            const v = latestVal.get(e.id);
            const rev = latestRev.get(e.id);
            return {
                ...e,
                berkasId: b ? b.id_bukti : null,
                berkasNama: b ? b.nama_berkas : null,
                berkasJenis: b ? b.jenis_berkas : null,
                berkasUkuran: b ? b.ukuran_berkas : null,
                validasiKeputusan: v ? v.keputusan : null,
                waktuValidasi: v ? v.waktuValidasi : null,
                statusTte: v ? v.statusTte : null,
                namaValidator: v ? v.namaValidator : null,
                jabatanValidator: v ? v.jabatanValidator : null,
                catatanRevisi: rev ? rev.catatanRevisi : null,
                aspekRevisi: rev ? rev.aspekRevisi : null,
                tenggatRevisi: rev ? rev.tenggatRevisi : null,
            };
        });
    }

    // Ringkasan approval harian untuk cap di bagian bawah worksheet (#70)
    const validatedEntries = entries.filter((e) => e.status === "divalidasi");
    const latestValidated = validatedEntries[validatedEntries.length - 1] || null;
    const approvalInfo = {
        totalEntries: entries.length,
        validatedCount: validatedEntries.length,
        allValidated: entries.length > 0 && validatedEntries.length === entries.length,
        validatorName: latestValidated?.namaValidator || null,
        validatorPosition: latestValidated?.jabatanValidator || null,
        validatedAt: latestValidated?.waktuValidasi || null,
        statusTte: latestValidated?.statusTte || (validatedEntries.length > 0 ? "Sah / Tervalidasi" : null),
    };

    return {
        tanggal: safeDate,
        user,
        tupoksiList,
        penugasanList,
        entries,
        approvalInfo,
    };
}

/**
 * Modul 5 (#65, #66, #70): Simpan / perbarui satu baris Worksheet Harian
 * (mendukung update entri existing, unggah bukti menyusul, dan buat entri baru).
 */
async function saveWorksheetItem(data) {
    const idPengguna = Number(data.idPengguna);
    const idLogbookExisting = data.idLogbook ? Number(data.idLogbook) : null;
    const parsedKuantitas = data.kuantitas !== undefined && data.kuantitas !== null && String(data.kuantitas).trim() !== ""
        ? Math.max(0, Math.round(Number(data.kuantitas)))
        : null;
    const safeKuantitas = Number.isFinite(parsedKuantitas) ? parsedKuantitas : null;
    const safeSatuan = data.satuanKuantitas || data.satuan
        ? String(data.satuanKuantitas || data.satuan).trim().slice(0, 50)
        : null;

    if (!idLogbookExisting) {
        return createLogbook({
            ...data,
            idPengguna,
            kuantitas: safeKuantitas,
            satuanKuantitas: safeSatuan,
        });
    }

    const connection = await db.getConnection();
    let savedImagePath = null;
    try {
        await connection.beginTransaction();
        const [[existing]] = await connection.execute(
            `SELECT id_logbook, id_pengguna, status, judul, uraian, hasil, id_peninjau_aktif
             FROM logbook
             WHERE id_logbook = ? AND id_pengguna = ? AND id_kepanitiaan IS NULL
             LIMIT 1 FOR UPDATE`,
            [idLogbookExisting, idPengguna]
        );
        if (!existing) {
            const err = new Error("Entri logbook tidak ditemukan.");
            err.statusCode = 404;
            throw err;
        }
        if (existing.status === "divalidasi") {
            const err = new Error("Entri logbook yang sudah tervalidasi tidak dapat diubah.");
            err.statusCode = 400;
            throw err;
        }
        if (existing.status === "dikembalikan") {
            const err = new Error("Entri logbook yang sudah ditolak tidak dapat diperbarui lagi.");
            err.statusCode = 409;
            throw err;
        }

        const wasRevisi = existing.status === "perlu_revisi";
        const nextUraian = String(data.uraian || existing.uraian || "").trim();
        const nextHasil = String(data.hasil ?? existing.hasil ?? "").trim() || null;
        const nextWaktu = data.waktu ? String(data.waktu).trim().slice(0, 100) : "08:00 - 16:00";
        const before = await logbookAuditData(connection, idLogbookExisting);

        await connection.execute(
            `UPDATE logbook
             SET uraian = ?, hasil = ?, waktu = ?, kuantitas = ?, satuan_kuantitas = ?,
                 status = IF(? = 1, 'diajukan', status),
                 validation_status = IF(? = 1, 'menunggu_validasi', validation_status),
                 tgl_pengajuan = IF(? = 1, NOW(), COALESCE(tgl_pengajuan, NOW()))
             WHERE id_logbook = ?`,
            [nextUraian, nextHasil, nextWaktu, safeKuantitas, safeSatuan, wasRevisi ? 1 : 0, wasRevisi ? 1 : 0, wasRevisi ? 1 : 0, idLogbookExisting]
        );

        if (wasRevisi) {
            const [[ownerRow]] = await connection.execute(
                "SELECT nama, id_atasan FROM pengguna WHERE id_pengguna = ? LIMIT 1",
                [idPengguna]
            );
            const notifTarget = existing.id_peninjau_aktif || ownerRow?.id_atasan || null;
            if (notifTarget) {
                await connection.execute(
                    `INSERT INTO notifikasi (id_penerima, id_pengirim, id_penugasan, jenis, judul, pesan)
                     VALUES (?, ?, NULL, 'LOGBOOK_DIREVISI', ?, ?)`,
                    [
                        notifTarget,
                        idPengguna,
                        `Revisi Logbook Dikirim Ulang oleh ${ownerRow?.nama || "Pegawai"}`,
                        `${ownerRow?.nama || "Pegawai"} telah memperbarui logbook "${existing.judul || nextUraian.slice(0, 80)}" dan mengirimkannya kembali untuk divalidasi.`,
                    ]
                ).catch(() => {});
                (async () => {
                    const [[revRow]] = await db.execute("SELECT nama, username FROM pengguna WHERE id_pengguna = ? LIMIT 1", [notifTarget]);
                    if (revRow?.username) {
                        await emailService.sendLogbookResubmittedEmail({
                            to: revRow.username,
                            reviewerName: revRow.nama,
                            ownerName: ownerRow?.nama || "Pegawai",
                            judul: existing.judul || nextUraian.slice(0, 80),
                        });
                    }
                })().catch(() => {});
            }
        }

        let evidence = null;
        if (data.berkasDataBase64 && data.jenisBerkas) {
            evidence = await saveEvidenceBuffer(connection, idLogbookExisting, {
                berkasDataBase64: data.berkasDataBase64,
                jenisBerkas: data.jenisBerkas,
                berkasNama: data.berkasNama || `bukti-logbook-${idLogbookExisting}`,
                keteranganEviden: data.keteranganEviden || existing.judul,
            });
            savedImagePath = evidence.savedImagePath;
        }

        await auditLogbookChange(connection, {
            idLogbook: idLogbookExisting, idPengguna, before, evidence,
            type: "UBAH_LOGBOOK",
            description: `Mengubah item worksheet harian pada logbook #${idLogbookExisting}`,
        });
        await connection.commit();
        return { idLogbook: idLogbookExisting, updated: true };
    } catch (err) {
        await connection.rollback();
        if (savedImagePath) await fs.unlink(savedImagePath).catch(() => {});
        throw err;
    } finally {
        connection.release();
    }
}

/**
 * Modul 6 (#61 & #69): Validasi atau Minta Revisi satu Worksheet Harian sekaligus (per tanggal).
 * Hanya atasan langsung 1 tingkat di atasnya (bukan Dekan) yang berhak.
 */
async function reviewDailyWorksheet({ idPengguna, tanggal, idSupervisor, action, catatanRevisi, aspekRevisi, tenggatRevisi, komentar }) {
    const ownerId = Number(idPengguna);
    const supId = Number(idSupervisor);
    const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(String(tanggal || "")) ? String(tanggal) : null;
    if (!ownerId || !supId || !safeDate) {
        const err = new Error("ID pegawai, ID atasan, dan tanggal worksheet (YYYY-MM-DD) wajib diisi.");
        err.statusCode = 400;
        throw err;
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const reviewer = await getUserRole(connection, supId);
        if (!reviewer || reviewer.status_akun !== "aktif") {
            const err = new Error("Akun pemeriksa tidak aktif.");
            err.statusCode = 403;
            throw err;
        }
        if (reviewer.nama_role === "Dekan / Wakil Dekan") {
            const err = new Error("Akses ditolak: Dekan/Wakil Dekan hanya memiliki akses monitoring (Read-Only) pada Logbook Kegiatan.");
            err.statusCode = 403;
            throw err;
        }

        const [[owner]] = await connection.execute(
            `SELECT id_pengguna, id_atasan, nama, username FROM pengguna WHERE id_pengguna = ? LIMIT 1`,
            [ownerId]
        );
        if (!owner) {
            const err = new Error("Pegawai pemilik worksheet tidak ditemukan.");
            err.statusCode = 404;
            throw err;
        }
        if (Number(owner.id_atasan) !== supId) {
            const err = new Error("Akses ditolak: hanya atasan langsung (1 tingkat di atasnya) yang berhak memvalidasi atau meminta revisi worksheet ini.");
            err.statusCode = 403;
            throw err;
        }

        const [entries] = await connection.execute(
            `SELECT id_logbook, status, judul
             FROM logbook
             WHERE id_pengguna = ? AND tgl_kegiatan = ?
               AND id_kepanitiaan IS NULL AND LOWER(kategori) <> 'kepanitiaan'
               AND status IN ('diajukan', 'direview', 'perlu_revisi')
             FOR UPDATE`,
            [ownerId, safeDate]
        );

        if (!entries.length) {
            const err = new Error("Tidak ada entri logbook yang menunggu validasi pada tanggal tersebut.");
            err.statusCode = 409;
            throw err;
        }

        const noteText = (komentar && komentar.trim())
            ? komentar.trim()
            : (catatanRevisi && catatanRevisi.trim())
            ? catatanRevisi.trim()
            : null;

        if (action === "validasi" || action === "sah") {
            for (const item of entries) {
                await connection.execute(
                    `UPDATE logbook SET status = 'divalidasi', id_peninjau_aktif = NULL WHERE id_logbook = ?`,
                    [item.id_logbook]
                );
                await connection.execute(
                    `INSERT INTO validasi_logbook (id_logbook, id_validator, keputusan, status_tanda_tangan, waktu_validasi)
                     VALUES (?, ?, 'divalidasi', 'Tervalidasi', NOW())`,
                    [item.id_logbook, supId]
                );
                if (noteText) {
                    await connection.execute(
                        `INSERT INTO review_logbook (id_logbook, id_peninjau, komentar, catatan_revisi, status_review, waktu)
                         VALUES (?, ?, ?, ?, 'disetujui', NOW())`,
                        [item.id_logbook, supId, noteText, noteText]
                    );
                }
            }
        } else if (action === "revisi") {
            if (!noteText || noteText.length < 5 || noteText.length > 1000) {
                const err = new Error("Catatan revisi wajib diisi minimal 5 dan maksimal 1000 karakter.");
                err.statusCode = 400;
                throw err;
            }
            const aspekText = Array.isArray(aspekRevisi)
                ? aspekRevisi.map((a) => String(a || "").trim()).filter(Boolean).join(", ")
                : String(aspekRevisi || "").trim();
            if (!aspekText || aspekText.length > 255) {
                const err = new Error("Aspek revisi wajib diisi secara manual.");
                err.statusCode = 400;
                throw err;
            }
            const deadlineDate = typeof tenggatRevisi === "string" && /^\d{4}-\d{2}-\d{2}$/.test(tenggatRevisi)
                ? new Date(`${tenggatRevisi}T00:00:00Z`)
                : null;
            if (!deadlineDate || Number.isNaN(deadlineDate.getTime()) || deadlineDate.toISOString().slice(0, 10) !== tenggatRevisi) {
                const err = new Error("Tenggat waktu revisi wajib diisi dengan tanggal yang valid.");
                err.statusCode = 400;
                throw err;
            }

            for (const item of entries) {
                await connection.execute(
                    `UPDATE logbook SET status = 'perlu_revisi', id_peninjau_aktif = ? WHERE id_logbook = ?`,
                    [supId, item.id_logbook]
                );
                await connection.execute(
                    `INSERT INTO review_logbook
                        (id_logbook, id_peninjau, komentar, catatan_revisi, aspek_revisi,
                         tenggat_revisi, nama_berkas_revisi, status_review, waktu)
                     VALUES (?, ?, ?, ?, ?, ?, NULL, 'revisi', NOW())`,
                    [item.id_logbook, supId, noteText, noteText, aspekText, tenggatRevisi]
                );
            }
        } else {
            const err = new Error("Aksi worksheet harus 'validasi' atau 'revisi'.");
            err.statusCode = 400;
            throw err;
        }

        await catatAudit({
            id_pengguna: supId,
            jenis_aktivitas: action === "revisi" ? "REVISI_WORKSHEET_LOGBOOK" : "VALIDASI_WORKSHEET_LOGBOOK",
            objek_diubah: "logbook",
            id_objek: entries[0].id_logbook,
            data_sesudah: { tanggal: safeDate, jumlah_entri: entries.length, action, catatan: noteText },
            keterangan: `${action === "revisi" ? "Meminta revisi" : "Memvalidasi"} worksheet tanggal ${safeDate} (${entries.length} entri) milik ${owner.nama}.`,
        }, connection);

        await connection.commit();
        return {
            ownerName: owner.nama,
            ownerEmail: owner.username,
            reviewerName: reviewer.nama,
            tanggal: safeDate,
            affectedCount: entries.length,
            action,
        };
    } catch (err) {
        await connection.rollback();
        throw err;
    } finally {
        connection.release();
    }
}

/**
 * Modul 7 (#73): Auto-sync tugas kepanitiaan yang mencapai progres 100% ke tabel logbook (kategori 'Kepanitiaan').
 * Cegah duplikasi per (id_penugasan, id_pengguna, id_kepanitiaan), penuhi constraint fk_logbook_penugasan,
 * fk_logbook_anggota, dan ck_logbook_ajukan.
 */
async function syncCompletedCommitteeTaskToLogbook(connection, { idKepanitiaan, idTugas, idPengguna, catatanProgres = "", bukti = null }) {
    let savedImagePath = null;
    try {
        const [[task]] = await connection.execute(
            `SELECT pg.id_penugasan, pg.id_pemberi, pg.id_penerima, pg.id_kepanitiaan, pg.deskripsi,
                    k.nama_kegiatan, k.dasar_penugasan,
                    ak.peran AS peran_anggota,
                    chair.id_pengguna AS id_ketua
             FROM penugasan pg
             INNER JOIN kepanitiaan k ON k.id_kepanitiaan = pg.id_kepanitiaan
             INNER JOIN anggota_kepanitiaan ak ON ak.id_kepanitiaan = pg.id_kepanitiaan AND ak.id_pengguna = pg.id_penerima
             LEFT JOIN anggota_kepanitiaan chair ON chair.id_kepanitiaan = pg.id_kepanitiaan AND chair.peran = 'Ketua'
             WHERE pg.id_penugasan = ? AND pg.id_kepanitiaan = ? AND pg.id_penerima = ?
             LIMIT 1 FOR UPDATE`,
            [Number(idTugas), Number(idKepanitiaan), Number(idPengguna)]
        );
        if (!task) {
            return { synced: false, reason: "TASK_NOT_FOUND" };
        }

        const [[existing]] = await connection.execute(
            `SELECT id_logbook, status
             FROM logbook
             WHERE id_penugasan = ? AND id_pengguna = ? AND id_kepanitiaan = ?
             ORDER BY id_logbook DESC LIMIT 1`,
            [Number(idTugas), Number(idPengguna), Number(idKepanitiaan)]
        );

        const hasilText = String(catatanProgres || "").trim() || "Tugas kepanitiaan diselesaikan (100%).";
        const before = existing ? await logbookAuditData(connection, existing.id_logbook) : null;
        let idLogbook;
        let created = false;

        if (existing) {
            idLogbook = existing.id_logbook;
            await connection.execute(
                `UPDATE logbook
                 SET hasil = ?, tgl_pengajuan = COALESCE(tgl_pengajuan, NOW())
                 WHERE id_logbook = ?`,
                [hasilText, idLogbook]
            );
        } else {
            const isKetua = task.peran_anggota === "Ketua";
            const initialStatus = isKetua ? "divalidasi" : "diajukan";
            const reviewerId = isKetua ? null : (task.id_ketua || task.id_pemberi || null);
            const judul = String(task.deskripsi || `Tugas Kepanitiaan #${idTugas}`).trim().slice(0, 255);
            const nomorSk = String(task.dasar_penugasan || task.nama_kegiatan || "Kepanitiaan").slice(0, 255);

            const [ins] = await connection.execute(
                `INSERT INTO logbook
                    (id_pengguna, id_tupoksi, id_penugasan, id_kepanitiaan, tgl_kegiatan, waktu, kategori, judul, nomor_sk,
                     uraian, target, hasil, kuantitas, satuan_kuantitas, status, id_peninjau_aktif, tgl_pengajuan)
                 VALUES (?, NULL, ?, ?, CURRENT_DATE, '08:00 - 16:00', 'Kepanitiaan', ?, ?, ?, 'Selesai 100%', ?, 1, 'tugas', ?, ?, NOW())`,
                [
                    Number(idPengguna),
                    Number(idTugas),
                    Number(idKepanitiaan),
                    judul,
                    nomorSk,
                    task.deskripsi || judul,
                    hasilText,
                    initialStatus,
                    reviewerId,
                ]
            );
            idLogbook = ins.insertId;
            created = true;
        }

        let evidence = null;
        if (bukti && bukti.berkasDataBase64 && bukti.jenisBerkas) {
            evidence = await saveEvidenceBuffer(connection, idLogbook, {
                berkasDataBase64: bukti.berkasDataBase64,
                jenisBerkas: bukti.jenisBerkas,
                berkasNama: bukti.berkasNama || `bukti-kepanitiaan-${idTugas}`,
                keteranganEviden: bukti.keteranganEviden || `Bukti tugas kepanitiaan #${idTugas}`,
            });
            savedImagePath = evidence.savedImagePath;
        }

        await auditLogbookChange(connection, {
            idLogbook, idPengguna, before, evidence,
            type: created ? "TAMBAH_LOGBOOK" : "UBAH_LOGBOOK",
            description: `${created ? "Membuat" : "Memperbarui"} logbook #${idLogbook} otomatis dari tugas kepanitiaan #${idTugas}`,
        });
        return { synced: true, created, idLogbook, savedImagePath };
    } catch (err) {
        if (savedImagePath) await fs.unlink(savedImagePath).catch(() => {});
        throw err;
    }
}

/**
 * Modul 7 (#73 & #78): Ambil daftar Logbook Kepanitiaan milik pengguna dikelompokkan per kepanitiaan.
 * Berlaku untuk semua anggota kepanitiaan (termasuk Dosen, Tendik, Kasi, Kepala Kantor).
 */
async function getMyCommitteeLogbooks(idPengguna) {
    const uid = Number(idPengguna);
    const [committees] = await db.execute(
        `SELECT k.id_kepanitiaan, k.nama_kegiatan, k.dasar_penugasan,
                DATE_FORMAT(k.periode_mulai, '%Y-%m-%d') AS periode_mulai,
                DATE_FORMAT(k.periode_selesai, '%Y-%m-%d') AS periode_selesai,
                k.status_kepanitiaan,
                ak.peran, ak.status_respons,
                chairUser.nama AS nama_ketua
         FROM anggota_kepanitiaan ak
         INNER JOIN kepanitiaan k ON k.id_kepanitiaan = ak.id_kepanitiaan
         LEFT JOIN anggota_kepanitiaan chair ON chair.id_kepanitiaan = k.id_kepanitiaan AND chair.peran = 'Ketua'
         LEFT JOIN pengguna chairUser ON chairUser.id_pengguna = chair.id_pengguna
         WHERE ak.id_pengguna = ?
           AND (ak.peran = 'Ketua' OR ak.status_respons = 'diterima')
         ORDER BY (k.status_kepanitiaan = 'aktif') DESC, k.id_kepanitiaan DESC`,
        [uid]
    );

    const [entries] = await db.execute(
        `SELECT l.id_logbook AS id, l.id_kepanitiaan, l.id_penugasan,
                DATE_FORMAT(l.tgl_kegiatan, '%d %b %Y') AS tanggal,
                DATE_FORMAT(l.tgl_kegiatan, '%Y-%m-%d') AS tglRaw,
                l.judul, l.nomor_sk AS nomorSk, l.uraian, l.target, l.hasil, l.status,
                b.id_bukti AS berkasId, b.nama_berkas AS berkasNama, b.jenis_berkas AS berkasJenis,
                v.keputusan AS validasiKeputusan,
                DATE_FORMAT(v.waktu_validasi, '%d %b %Y %H:%i') AS waktuValidasi,
                validator.nama AS namaValidator,
                rev.catatan_revisi AS catatanRevisi,
                rev.aspek_revisi AS aspekRevisi,
                DATE_FORMAT(rev.tenggat_revisi, '%Y-%m-%d') AS tenggatRevisi
         FROM logbook l
         LEFT JOIN (
             SELECT id_logbook, id_bukti, nama_berkas, jenis_berkas,
                    ROW_NUMBER() OVER (PARTITION BY id_logbook ORDER BY id_bukti DESC) AS rn
             FROM bukti_logbook
         ) b ON b.id_logbook = l.id_logbook AND b.rn = 1
         LEFT JOIN (
             SELECT id_logbook, id_validator, keputusan, waktu_validasi,
                    ROW_NUMBER() OVER (PARTITION BY id_logbook ORDER BY id_validasi DESC) AS rn
             FROM validasi_logbook
         ) v ON v.id_logbook = l.id_logbook AND v.rn = 1
         LEFT JOIN pengguna validator ON validator.id_pengguna = v.id_validator
         LEFT JOIN (
             SELECT id_logbook, catatan_revisi, aspek_revisi, tenggat_revisi,
                    ROW_NUMBER() OVER (PARTITION BY id_logbook ORDER BY id_review DESC) AS rn
             FROM review_logbook
             WHERE status_review = 'revisi'
         ) rev ON rev.id_logbook = l.id_logbook AND rev.rn = 1
         WHERE l.id_pengguna = ?
           AND l.id_kepanitiaan IS NOT NULL
         ORDER BY l.tgl_kegiatan DESC, l.id_logbook DESC`,
        [uid]
    );

    const isKetuaOfAny = committees.some((c) => c.peran === "Ketua");
    const grouped = committees.map((c) => {
        const items = entries.filter((e) => Number(e.id_kepanitiaan) === Number(c.id_kepanitiaan));
        return {
            ...c,
            items,
            totalItems: items.length,
            validatedItems: items.filter((i) => i.status === "divalidasi").length,
            pendingItems: items.filter((i) => ["diajukan", "direview"].includes(i.status)).length,
            revisiItems: items.filter((i) => i.status === "perlu_revisi").length,
        };
    });

    return { isKetuaOfAny, committees: grouped };
}

/**
 * Modul 7 (#73): Unggah bukti pendukung menyusul (atau kirim ulang revisi) pada Logbook Kepanitiaan.
 */
async function uploadCommitteeLogbookEvidence({ idLogbook, idPengguna, hasil, berkasDataBase64, jenisBerkas, berkasNama }) {
    const connection = await db.getConnection();
    let savedImagePath = null;
    try {
        await connection.beginTransaction();
        const [[existing]] = await connection.execute(
            `SELECT l.id_logbook, l.id_kepanitiaan, l.status, l.judul, l.hasil,
                    k.status_kepanitiaan,
                    chair.id_pengguna AS id_ketua
             FROM logbook l
             LEFT JOIN kepanitiaan k ON k.id_kepanitiaan = l.id_kepanitiaan
             LEFT JOIN anggota_kepanitiaan chair ON chair.id_kepanitiaan = l.id_kepanitiaan AND chair.peran = 'Ketua'
             WHERE l.id_logbook = ? AND l.id_pengguna = ? AND l.id_kepanitiaan IS NOT NULL
             LIMIT 1 FOR UPDATE`,
            [Number(idLogbook), Number(idPengguna)]
        );
        if (!existing) {
            const err = new Error("Entri logbook kepanitiaan tidak ditemukan.");
            err.statusCode = 404;
            throw err;
        }
        if (existing.status_kepanitiaan === "selesai") {
            const err = new Error("Kepanitiaan ini sudah ditutup sehingga logbook tidak dapat diubah atau diunggah bukti baru.");
            err.statusCode = 400;
            throw err;
        }
        if (existing.status === "divalidasi") {
            const err = new Error("Logbook kepanitiaan yang sudah tervalidasi tidak dapat diubah.");
            err.statusCode = 400;
            throw err;
        }

        const nextHasil = typeof hasil === "string" && hasil.trim() ? hasil.trim() : existing.hasil;
        const nextStatus = existing.status === "perlu_revisi" ? "diajukan" : existing.status;
        const before = await logbookAuditData(connection, idLogbook);

        await connection.execute(
            `UPDATE logbook
             SET hasil = ?, status = ?, id_peninjau_aktif = COALESCE(id_peninjau_aktif, ?), tgl_pengajuan = COALESCE(tgl_pengajuan, NOW())
             WHERE id_logbook = ?`,
            [nextHasil, nextStatus, existing.id_ketua || null, Number(idLogbook)]
        );

        let evidence = null;
        if (berkasDataBase64 && jenisBerkas) {
            evidence = await saveEvidenceBuffer(connection, Number(idLogbook), {
                berkasDataBase64,
                jenisBerkas,
                berkasNama: berkasNama || `bukti-kepanitiaan-${idLogbook}`,
                keteranganEviden: existing.judul,
            });
            savedImagePath = evidence.savedImagePath;
        }

        const resubmitted = nextStatus !== existing.status;
        const action = resubmitted ? "Mengirim ulang" : evidence ? "Mengunggah bukti" : "Mengubah hasil";
        await auditLogbookChange(connection, {
            idLogbook, idPengguna, before, evidence,
            type: resubmitted ? "KIRIM_ULANG_LOGBOOK" : "UBAH_LOGBOOK",
            description: `${action} logbook kepanitiaan #${idLogbook}`,
        });
        await connection.commit();
        return { idLogbook: Number(idLogbook), status: nextStatus };
    } catch (err) {
        await connection.rollback();
        if (savedImagePath) await fs.unlink(savedImagePath).catch(() => {});
        throw err;
    } finally {
        connection.release();
    }
}

module.exports = {
    findByUserId,
    getSummary,
    createLogbook,
    getDailyWorksheet,
    saveWorksheetItem,
    reviewDailyWorksheet,
    syncCompletedAssignmentToLogbook,
    syncCompletedCommitteeTaskToLogbook,
    getMyCommitteeLogbooks,
    uploadCommitteeLogbookEvidence,
    getCompletedAssignments,
    getLogbookAssignments,
    getCommitteeReviewQueue,
    resolveLogbookReviewer,
    resubmitRevision,
    seedSampleLogbooks,
    getSubordinates,
    getUnifiedMonitoringLogbooks,
    getDekanAssignedLogbooks,
    getSubordinateLogbookData,
    reviewAndValidateLogbook,
    getLogbookDetail,
    getEvidenceFile,
    getEvidenceContentType
};
