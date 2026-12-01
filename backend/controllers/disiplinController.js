const fs = require("fs");
const path = require("path");
const db = require("../config/database");
const { getScopedEmployees } = require("../services/rbacScopeService");
const { catatAudit } = require("../services/auditService");

const UPLOAD_DIR = path.join(__dirname, "..", "uploads", "disiplin");
if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function removeUploadedFile(relPath) {
    if (!relPath) return;
    try {
        const full = path.join(__dirname, "..", relPath);
        if (fs.existsSync(full)) fs.unlinkSync(full);
    } catch (_) {}
}

/**
 * GET /api/disiplin
 * UC-21: Khusus Kepala Kantor — daftar pelanggaran disiplin pegawai di bawah pengawasannya.
 */
async function listDisiplin(req, res) {
    try {
        const bawahan = await getScopedEmployees(req.user, { includeSelf: false });
        const bawahanIds = bawahan.map((b) => b.id_pengguna);

        let rows = [];
        if (bawahanIds.length > 0) {
            const placeholders = bawahanIds.map(() => "?").join(",");
            const where = [`pd.id_pegawai IN (${placeholders})`];
            const params = [...bawahanIds];

            if (req.query.id_pegawai) {
                const targetId = Number(req.query.id_pegawai);
                if (!bawahanIds.includes(targetId)) {
                    return res.status(403).json({
                        message: "Akses ditolak. Pegawai tidak berada di bawah pengawasan Anda.",
                    });
                }
                where.push("pd.id_pegawai = ?");
                params.push(targetId);
            }

            if (req.query.search && String(req.query.search).trim()) {
                const kw = `%${String(req.query.search).trim()}%`;
                where.push("(p.nama LIKE ? OR pd.jenis_pelanggaran LIKE ? OR pd.uraian LIKE ?)");
                params.push(kw, kw, kw);
            }

            const [result] = await db.execute(
                `SELECT pd.id_pelanggaran, pd.id_pegawai, pd.id_pencatat, pd.jenis_pelanggaran,
                        pd.tgl_kejadian, pd.uraian, pd.bukti, pd.bukti_nama_asli,
                        pd.created_at, pd.updated_at,
                        p.nama AS nama_pegawai, p.username AS email_pegawai,
                        j.nama_jabatan, u.nama_unit,
                        pc.nama AS nama_pencatat
                 FROM pelanggaran_disiplin pd
                 INNER JOIN pengguna p ON p.id_pengguna = pd.id_pegawai
                 INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
                 INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
                 LEFT JOIN pengguna pc ON pc.id_pengguna = pd.id_pencatat
                 WHERE ${where.join(" AND ")}
                 ORDER BY pd.tgl_kejadian DESC, pd.id_pelanggaran DESC`,
                params,
            );
            rows = result;
        }

        return res.json({
            data: rows,
            pegawaiBawahan: bawahan.map((b) => ({
                id_pengguna: b.id_pengguna,
                nama: b.nama,
                nama_jabatan: b.nama_jabatan,
                nama_unit: b.nama_unit,
                nama_role: b.nama_role,
            })),
        });
    } catch (error) {
        console.error("[disiplinController] Gagal memuat catatan disiplin:", error);
        return res.status(500).json({ message: "Gagal memuat daftar pelanggaran disiplin." });
    }
}

/**
 * POST /api/disiplin
 * UC-21: Mencatat pelanggaran disiplin baru (bukti opsional) + catat ke AUDIT_TRAIL.
 */
async function createDisiplin(req, res) {
    const body = req.body || {};
    const idPegawai = Number(body.id_pegawai);
    const jenisPelanggaran = String(body.jenis_pelanggaran || "").trim();
    const tglKejadian = String(body.tgl_kejadian || "").trim();
    const uraian = String(body.uraian || "").trim();

    const uploadedFile = req.file || null;
    const buktiRelPath = uploadedFile ? path.join("uploads", "disiplin", uploadedFile.filename).replace(/\\/g, "/") : null;
    const buktiNamaAsli = uploadedFile ? uploadedFile.originalname : null;

    if (!Number.isInteger(idPegawai) || idPegawai <= 0) {
        removeUploadedFile(buktiRelPath);
        return res.status(400).json({ message: "Pegawai wajib dipilih." });
    }
    if (!jenisPelanggaran || !tglKejadian || !uraian) {
        removeUploadedFile(buktiRelPath);
        return res.status(400).json({
            message: "Field id_pegawai, jenis_pelanggaran, tgl_kejadian, dan uraian wajib diisi.",
        });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tglKejadian)) {
        removeUploadedFile(buktiRelPath);
        return res.status(400).json({ message: "Format tanggal kejadian harus YYYY-MM-DD." });
    }

    try {
        // Pastikan pegawai berada di bawah pengawasan Kepala Kantor
        const bawahan = await getScopedEmployees(req.user, { includeSelf: false });
        const targetPegawai = bawahan.find((b) => b.id_pengguna === idPegawai);
        if (!targetPegawai) {
            removeUploadedFile(buktiRelPath);
            return res.status(403).json({
                message: "Akses ditolak. Pegawai yang dipilih tidak berada di bawah pengawasan Anda.",
            });
        }

        const [insertResult] = await db.execute(
            `INSERT INTO pelanggaran_disiplin
                (id_pegawai, id_pencatat, jenis_pelanggaran, tgl_kejadian, uraian, bukti, bukti_nama_asli)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                idPegawai,
                req.user.id_pengguna,
                jenisPelanggaran.slice(0, 120),
                tglKejadian,
                uraian,
                buktiRelPath,
                buktiNamaAsli,
            ],
        );

        const newId = insertResult.insertId;
        const [rows] = await db.execute(
            `SELECT pd.*, p.nama AS nama_pegawai, j.nama_jabatan, u.nama_unit, pc.nama AS nama_pencatat
             FROM pelanggaran_disiplin pd
             INNER JOIN pengguna p ON p.id_pengguna = pd.id_pegawai
             INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
             LEFT JOIN pengguna pc ON pc.id_pengguna = pd.id_pencatat
             WHERE pd.id_pelanggaran = ?`,
            [newId],
        );

        const created = rows[0];

        await catatAudit({
            id_pengguna: req.user.id_pengguna,
            jenis_aktivitas: "CATAT_PELANGGARAN_DISIPLIN",
            objek_diubah: "pelanggaran_disiplin",
            id_objek: newId,
            data_sebelum: null,
            data_sesudah: {
                id_pelanggaran: newId,
                id_pegawai: idPegawai,
                nama_pegawai: targetPegawai.nama,
                jenis_pelanggaran: jenisPelanggaran,
                tgl_kejadian: tglKejadian,
                uraian,
                bukti: buktiNamaAsli || null,
            },
            keterangan: `Kepala Kantor (${req.user.nama}) mencatat pelanggaran disiplin "${jenisPelanggaran}" untuk ${targetPegawai.nama}.`,
        });

        return res.status(201).json({
            message: "Catatan pelanggaran disiplin berhasil disimpan dan direkam pada Audit Trail.",
            data: created,
        });
    } catch (error) {
        removeUploadedFile(buktiRelPath);
        console.error("[disiplinController] Gagal menyimpan pelanggaran disiplin:", error);
        return res.status(500).json({ message: "Gagal menyimpan catatan pelanggaran disiplin." });
    }
}

/**
 * PUT /api/disiplin/:id
 * UC-21: Memperbarui catatan pelanggaran disiplin + catat data_sebelum & data_sesudah ke AUDIT_TRAIL.
 */
async function updateDisiplin(req, res) {
    const idPelanggaran = Number(req.params.id);
    const uploadedFile = req.file || null;
    const newBuktiRelPath = uploadedFile
        ? path.join("uploads", "disiplin", uploadedFile.filename).replace(/\\/g, "/")
        : null;
    const newBuktiNamaAsli = uploadedFile ? uploadedFile.originalname : null;

    if (!Number.isInteger(idPelanggaran) || idPelanggaran <= 0) {
        removeUploadedFile(newBuktiRelPath);
        return res.status(400).json({ message: "ID pelanggaran tidak valid." });
    }

    const body = req.body || {};
    const idPegawai = Number(body.id_pegawai);
    const jenisPelanggaran = String(body.jenis_pelanggaran || "").trim();
    const tglKejadian = String(body.tgl_kejadian || "").trim();
    const uraian = String(body.uraian || "").trim();

    if (!Number.isInteger(idPegawai) || idPegawai <= 0 || !jenisPelanggaran || !tglKejadian || !uraian) {
        removeUploadedFile(newBuktiRelPath);
        return res.status(400).json({
            message: "Field id_pegawai, jenis_pelanggaran, tgl_kejadian, dan uraian wajib diisi.",
        });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tglKejadian)) {
        removeUploadedFile(newBuktiRelPath);
        return res.status(400).json({ message: "Format tanggal kejadian harus YYYY-MM-DD." });
    }

    try {
        const [existingRows] = await db.execute(
            `SELECT pd.*, p.nama AS nama_pegawai
             FROM pelanggaran_disiplin pd
             INNER JOIN pengguna p ON p.id_pengguna = pd.id_pegawai
             WHERE pd.id_pelanggaran = ? LIMIT 1`,
            [idPelanggaran],
        );
        const existing = existingRows[0];
        if (!existing) {
            removeUploadedFile(newBuktiRelPath);
            return res.status(404).json({ message: "Data pelanggaran disiplin tidak ditemukan." });
        }

        const bawahan = await getScopedEmployees(req.user, { includeSelf: false });
        const existingInScope = bawahan.some((b) => b.id_pengguna === Number(existing.id_pegawai));
        const targetPegawai = bawahan.find((b) => b.id_pengguna === idPegawai);
        if (!existingInScope || !targetPegawai) {
            removeUploadedFile(newBuktiRelPath);
            return res.status(403).json({
                message: "Akses ditolak. Pegawai berada di luar lingkup pengawasan Anda.",
            });
        }

        const finalBukti = newBuktiRelPath || existing.bukti;
        const finalBuktiNama = newBuktiNamaAsli || existing.bukti_nama_asli;

        await db.execute(
            `UPDATE pelanggaran_disiplin
             SET id_pegawai = ?, jenis_pelanggaran = ?, tgl_kejadian = ?, uraian = ?,
                 bukti = ?, bukti_nama_asli = ?
             WHERE id_pelanggaran = ?`,
            [
                idPegawai,
                jenisPelanggaran.slice(0, 120),
                tglKejadian,
                uraian,
                finalBukti,
                finalBuktiNama,
                idPelanggaran,
            ],
        );

        if (newBuktiRelPath && existing.bukti && existing.bukti !== newBuktiRelPath) {
            removeUploadedFile(existing.bukti);
        }

        const [updatedRows] = await db.execute(
            `SELECT pd.*, p.nama AS nama_pegawai, j.nama_jabatan, u.nama_unit, pc.nama AS nama_pencatat
             FROM pelanggaran_disiplin pd
             INNER JOIN pengguna p ON p.id_pengguna = pd.id_pegawai
             INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
             LEFT JOIN pengguna pc ON pc.id_pengguna = pd.id_pencatat
             WHERE pd.id_pelanggaran = ?`,
            [idPelanggaran],
        );

        await catatAudit({
            id_pengguna: req.user.id_pengguna,
            jenis_aktivitas: "UBAH_PELANGGARAN_DISIPLIN",
            objek_diubah: "pelanggaran_disiplin",
            id_objek: idPelanggaran,
            data_sebelum: {
                id_pelanggaran: existing.id_pelanggaran,
                id_pegawai: existing.id_pegawai,
                nama_pegawai: existing.nama_pegawai,
                jenis_pelanggaran: existing.jenis_pelanggaran,
                tgl_kejadian: String(existing.tgl_kejadian).slice(0, 10),
                uraian: existing.uraian,
                bukti: existing.bukti_nama_asli || null,
            },
            data_sesudah: {
                id_pelanggaran: idPelanggaran,
                id_pegawai: idPegawai,
                nama_pegawai: targetPegawai.nama,
                jenis_pelanggaran: jenisPelanggaran,
                tgl_kejadian: tglKejadian,
                uraian,
                bukti: finalBuktiNama || null,
            },
            keterangan: `Kepala Kantor (${req.user.nama}) memperbarui catatan pelanggaran disiplin #${idPelanggaran} milik ${targetPegawai.nama}.`,
        });

        return res.json({
            message: "Catatan pelanggaran disiplin berhasil diperbarui dan direkam pada Audit Trail.",
            data: updatedRows[0],
        });
    } catch (error) {
        removeUploadedFile(newBuktiRelPath);
        console.error("[disiplinController] Gagal memperbarui pelanggaran disiplin:", error);
        return res.status(500).json({ message: "Gagal memperbarui catatan pelanggaran disiplin." });
    }
}

/**
 * GET /api/disiplin/:id/bukti
 * Mengunduh berkas bukti pendukung pelanggaran disiplin.
 */
async function downloadBuktiDisiplin(req, res) {
    const idPelanggaran = Number(req.params.id);
    if (!Number.isInteger(idPelanggaran) || idPelanggaran <= 0) {
        return res.status(400).json({ message: "ID pelanggaran tidak valid." });
    }

    try {
        const [rows] = await db.execute(
            "SELECT id_pelanggaran, id_pegawai, bukti, bukti_nama_asli FROM pelanggaran_disiplin WHERE id_pelanggaran = ? LIMIT 1",
            [idPelanggaran],
        );
        const row = rows[0];
        if (!row || !row.bukti) {
            return res.status(404).json({ message: "Berkas bukti tidak ditemukan." });
        }

        const bawahan = await getScopedEmployees(req.user, { includeSelf: false });
        if (!bawahan.some((b) => b.id_pengguna === Number(row.id_pegawai))) {
            return res.status(403).json({ message: "Akses ditolak." });
        }

        const fullPath = path.join(__dirname, "..", row.bukti);
        if (!fs.existsSync(fullPath)) {
            return res.status(404).json({ message: "File bukti sudah tidak tersedia di server." });
        }

        return res.download(fullPath, row.bukti_nama_asli || path.basename(fullPath));
    } catch (error) {
        console.error("[disiplinController] Gagal mengunduh bukti:", error);
        return res.status(500).json({ message: "Gagal mengunduh bukti pelanggaran." });
    }
}

module.exports = {
    listDisiplin,
    createDisiplin,
    updateDisiplin,
    downloadBuktiDisiplin,
    UPLOAD_DIR,
};
