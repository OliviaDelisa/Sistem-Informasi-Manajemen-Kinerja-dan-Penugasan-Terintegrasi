const express = require("express");
const db = require("../config/database");
const { authenticate } = require("../middleware/authMiddleware");
const { streamTupoksiPdf } = require("../services/tupoksiPdfService");

const router = express.Router();

// FR-02 (Tahap 7A) & Hotfix 8B: GET /api/jabatan — daftar master jabatan aktif beserta relasi atasan & pemegang atasan aktif
router.get("/jabatan", authenticate, async (_req, res) => {
    try {
        const [rows] = await db.execute(
            `SELECT j.id_jabatan, j.nama_jabatan, j.untuk_jenis, j.aktif,
                    ja.id_jabatan_atasan,
                    jp.nama_jabatan AS nama_jabatan_atasan,
                    sup.id_pengguna AS atasan_user_id,
                    sup.nama AS nama_atasan_user
             FROM jabatan j
             LEFT JOIN jabatan_atasan ja ON ja.id_jabatan = j.id_jabatan
             LEFT JOIN jabatan jp ON jp.id_jabatan = ja.id_jabatan_atasan AND jp.aktif = TRUE
             LEFT JOIN pengguna sup ON sup.id_jabatan = jp.id_jabatan AND sup.status_akun = 'aktif'
             WHERE j.aktif = TRUE
               AND LOWER(TRIM(j.nama_jabatan)) <> 'kasi umum'
             ORDER BY j.nama_jabatan ASC, jp.nama_jabatan ASC, sup.id_pengguna ASC`
        );
        const byJabatan = new Map();
        for (const r of rows) {
            const jid = Number(r.id_jabatan);
            if (!byJabatan.has(jid)) {
                byJabatan.set(jid, {
                    id: jid,
                    id_jabatan: jid,
                    nama_jabatan: r.nama_jabatan,
                    untuk_jenis: r.untuk_jenis,
                    aktif: Boolean(r.aktif),
                    atasan_jabatan_id: r.id_jabatan_atasan ? Number(r.id_jabatan_atasan) : null,
                    nama_jabatan_atasan: r.nama_jabatan_atasan || null,
                    atasan_user_id: r.atasan_user_id ? Number(r.atasan_user_id) : null,
                    nama_atasan_user: r.nama_atasan_user || null,
                });
            }
        }
        return res.json({
            success: true,
            data: Array.from(byJabatan.values()),
        });
    } catch (error) {
        console.error("[hierarchyRoutes] Gagal mengambil daftar jabatan:", error);
        return res.status(500).json({ message: "Gagal memuat daftar jabatan aktif." });
    }
});

// FR-03 (Tahap 7A): GET /api/users/kasi-units — daftar Kasi aktif beserta unit/seksinya untuk cascading dropdown Langkah 2
router.get("/users/kasi-units", authenticate, async (_req, res) => {
    try {
        const [rows] = await db.execute(
            `SELECT p.id_pengguna, p.nama, p.username, j.nama_jabatan, u.nama_unit,
                    (SELECT COUNT(*)
                     FROM pengguna s
                     INNER JOIN \`role\` sr ON sr.id_role = s.id_role
                     WHERE s.status_akun = 'aktif'
                       AND sr.nama_role = 'Tendik'
                       AND (
                           s.id_atasan = p.id_pengguna
                           OR (
                               s.id_atasan IS NULL
                               AND EXISTS (
                                   SELECT 1 FROM jabatan_atasan ja
                                   WHERE ja.id_jabatan = s.id_jabatan
                                     AND ja.id_jabatan_atasan = p.id_jabatan
                               )
                           )
                       )) AS jumlah_staf
             FROM pengguna p
             INNER JOIN \`role\` r ON r.id_role = p.id_role
             INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
             WHERE p.status_akun = 'aktif'
               AND r.nama_role = 'Kasi'
               AND j.aktif = TRUE
               AND LOWER(TRIM(j.nama_jabatan)) <> 'kasi umum'
             ORDER BY j.nama_jabatan ASC, p.nama ASC`
        );
        return res.json({
            success: true,
            data: rows.map((r) => ({
                id: Number(r.id_pengguna),
                id_pengguna: Number(r.id_pengguna),
                nama: r.nama,
                email: r.username,
                jabatan: r.nama_jabatan,
                nama_jabatan: r.nama_jabatan,
                unit_kerja: r.nama_unit,
                nama_unit: r.nama_unit,
                jumlah_staf: Number(r.jumlah_staf || 0),
            })),
        });
    } catch (error) {
        console.error("[hierarchyRoutes] Gagal mengambil daftar Kasi aktif:", error);
        return res.status(500).json({ message: "Gagal memuat daftar Unit / Kasi aktif." });
    }
});

// FR-03 (Tahap 7A): GET /api/users/kasi/:kasiId/staff — hanya staf Tendik aktif di bawah Kasi terpilih (Langkah 3)
router.get("/users/kasi/:kasiId/staff", authenticate, async (req, res) => {
    const kasiId = Number(req.params.kasiId);
    if (!Number.isInteger(kasiId) || kasiId <= 0) {
        return res.status(400).json({ message: "ID Kasi tidak valid." });
    }

    try {
        const [[kasi]] = await db.execute(
            `SELECT p.id_pengguna, p.nama, p.id_jabatan, j.nama_jabatan
             FROM pengguna p
             INNER JOIN \`role\` r ON r.id_role = p.id_role
             INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             WHERE p.id_pengguna = ? AND p.status_akun = 'aktif' AND r.nama_role = 'Kasi'
             LIMIT 1`,
            [kasiId]
        );
        if (!kasi) {
            return res.status(404).json({ message: "Unit / Kasi aktif tidak ditemukan." });
        }

        const [rows] = await db.execute(
            `SELECT p.id_pengguna, p.nama, p.username, p.id_atasan, j.nama_jabatan, u.nama_unit
             FROM pengguna p
             INNER JOIN \`role\` r ON r.id_role = p.id_role
             INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
             WHERE p.status_akun = 'aktif'
               AND r.nama_role = 'Tendik'
               AND (
                   p.id_atasan = ?
                   OR (
                       p.id_atasan IS NULL
                       AND EXISTS (
                           SELECT 1 FROM jabatan_atasan ja
                           WHERE ja.id_jabatan = p.id_jabatan
                             AND ja.id_jabatan_atasan = ?
                       )
                   )
               )
             ORDER BY p.nama ASC`,
            [kasiId, kasi.id_jabatan]
        );

        return res.json({
            success: true,
            kasi: {
                id: Number(kasi.id_pengguna),
                nama: kasi.nama,
                jabatan: kasi.nama_jabatan,
            },
            data: rows.map((r) => ({
                id: Number(r.id_pengguna),
                id_pengguna: Number(r.id_pengguna),
                nama: r.nama,
                email: r.username,
                jabatan: r.nama_jabatan,
                nama_jabatan: r.nama_jabatan,
                unit_kerja: r.nama_unit,
                nama_unit: r.nama_unit,
                id_atasan: Number(r.id_atasan),
            })),
        });
    } catch (error) {
        console.error("[hierarchyRoutes] Gagal mengambil staf bawahan Kasi:", error);
        return res.status(500).json({ message: "Gagal memuat daftar staf Tendik." });
    }
});

// FR-03 (Tahap 7D): GET /api/tupoksi/export-pdf — Cetak PDF resmi berkop FTI Unand (per jabatan atau semua jabatan aktif)
router.get("/tupoksi/export-pdf", authenticate, async (req, res) => {
    try {
        const jabatanId = req.query.jabatan_id ? Number(req.query.jabatan_id) : null;
        const unitKerjaId = req.query.unit_kerja_id ? Number(req.query.unit_kerja_id) : null;

        if (jabatanId !== null && (!Number.isInteger(jabatanId) || jabatanId <= 0)) {
            return res.status(400).json({ message: "Parameter jabatan_id tidak valid." });
        }

        const params = [];
        let where = "WHERE j.aktif = TRUE AND LOWER(TRIM(j.nama_jabatan)) <> 'kasi umum'";
        if (jabatanId) {
            where += " AND j.id_jabatan = ?";
            params.push(jabatanId);
        }

        const [jabatanRows] = await db.execute(
            `SELECT j.id_jabatan, j.nama_jabatan, j.untuk_jenis
             FROM jabatan j
             ${where}
             ORDER BY j.nama_jabatan ASC`,
            params
        );

        if (jabatanId && jabatanRows.length === 0) {
            return res.status(404).json({ message: "Jabatan aktif tidak ditemukan." });
        }

        const [tupoksiRows] = await db.execute(
            `SELECT id_tupoksi, id_jabatan, uraian_tupoksi
             FROM tupoksi
             WHERE aktif = TRUE
             ORDER BY id_jabatan ASC, id_tupoksi ASC`
        );

        const unitParams = [];
        let unitWhere = "WHERE p.status_akun = 'aktif'";
        if (unitKerjaId && Number.isInteger(unitKerjaId) && unitKerjaId > 0) {
            unitWhere += " AND p.id_unit = ?";
            unitParams.push(unitKerjaId);
        }
        const [unitLinks] = await db.execute(
            `SELECT DISTINCT p.id_jabatan, u.nama_unit
             FROM pengguna p
             INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
             ${unitWhere}`,
            unitParams
        );

        const unitsByJabatan = new Map();
        for (const row of unitLinks) {
            const jid = Number(row.id_jabatan);
            if (!unitsByJabatan.has(jid)) unitsByJabatan.set(jid, []);
            unitsByJabatan.get(jid).push(row.nama_unit);
        }

        const tupoksiByJabatan = new Map();
        for (const t of tupoksiRows) {
            const jid = Number(t.id_jabatan);
            if (!tupoksiByJabatan.has(jid)) tupoksiByJabatan.set(jid, []);
            tupoksiByJabatan.get(jid).push(t);
        }

        let positions = jabatanRows.map((j) => {
            const jid = Number(j.id_jabatan);
            const units = unitsByJabatan.get(jid) || [];
            return {
                id_jabatan: jid,
                nama_jabatan: j.nama_jabatan,
                unit_label: units.join(", ") || (j.untuk_jenis === "tendik" ? "Kantor FTI" : "Fakultas Teknologi Informasi"),
                tupoksi: tupoksiByJabatan.get(jid) || [],
            };
        });

        if (unitKerjaId && Number.isInteger(unitKerjaId) && unitKerjaId > 0) {
            positions = positions.filter((p) => unitsByJabatan.has(p.id_jabatan));
        }

        // Ambil nama & NIP Kepala Kantor Sekretariat aktif sebagai penanda tangan resmi
        const [[kaKantor]] = await db.execute(
            `SELECT p.nama, p.nip
             FROM pengguna p
             INNER JOIN \`role\` r ON r.id_role = p.id_role
             WHERE r.nama_role = 'Kepala Kantor' AND p.status_akun = 'aktif'
             LIMIT 1`
        );

        const suffix = jabatanId && positions[0]
            ? positions[0].nama_jabatan.replace(/[^a-zA-Z0-9]+/g, "_")
            : "Semua_Jabatan";
        const filename = `Tupoksi_FTI_Unand_${suffix}.pdf`;

        return streamTupoksiPdf(res, {
            positions,
            signerName: kaKantor?.nama || "Eka Arianti, S.Kom., M.M.",
            signerNip: kaKantor?.nip || "198002282002122001",
            filename,
        });
    } catch (error) {
        console.error("[hierarchyRoutes] Gagal generate PDF Tupoksi:", error);
        if (!res.headersSent) {
            return res.status(500).json({ message: "Gagal membuat file PDF Tupoksi." });
        }
    }
});

module.exports = router;
