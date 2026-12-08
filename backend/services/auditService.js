const db = require("../config/database");

/**
 * Helper INSERT-only untuk mencatat aktivitas ke tabel AUDIT_TRAIL (UC-25).
 * Catatan audit bersifat immutable (tidak menyediakan fungsi UPDATE atau DELETE).
 */
async function catatAudit(
    {
        id_pengguna = null,
        jenis_aktivitas,
        objek_diubah = null,
        id_objek = null,
        data_sebelum = null,
        data_sesudah = null,
        keterangan = null,
    },
    connection = null,
) {
    if (!jenis_aktivitas || typeof jenis_aktivitas !== "string") {
        return null;
    }

    const executor = connection || db;
    const beforeJson =
        data_sebelum !== undefined && data_sebelum !== null
            ? typeof data_sebelum === "string"
                ? data_sebelum
                : JSON.stringify(data_sebelum)
            : null;
    const afterJson =
        data_sesudah !== undefined && data_sesudah !== null
            ? typeof data_sesudah === "string"
                ? data_sesudah
                : JSON.stringify(data_sesudah)
            : null;

    try {
        const [result] = await executor.execute(
            `INSERT INTO audit_trail
                (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sebelum, data_sesudah, keterangan)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                id_pengguna ? Number(id_pengguna) : null,
                String(jenis_aktivitas).slice(0, 50),
                objek_diubah ? String(objek_diubah).slice(0, 50) : null,
                id_objek !== undefined && id_objek !== null && Number.isFinite(Number(id_objek))
                    ? Number(id_objek)
                    : null,
                beforeJson,
                afterJson,
                keterangan ? String(keterangan) : null,
            ],
        );
        return result.insertId;
    } catch (error) {
        if (connection) throw error;
        console.error("[auditService] Gagal mencatat audit trail:", error.message);
        return null;
    }
}

module.exports = { catatAudit };
