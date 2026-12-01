const db = require("../config/database");
const { parseAndValidatePeriod } = require("../services/rbacScopeService");

function safeParseJson(val) {
    if (val === null || val === undefined) return null;
    if (typeof val === "object") return val;
    try {
        return JSON.parse(val);
    } catch {
        return val;
    }
}

/**
 * GET /api/audit?periode=...&startDate=...&endDate=...&id_pengguna=...&jenis_aktivitas=...&search=...
 * UC-25: Khusus Superadmin — jurnal Audit Trail bersifat Read-Only.
 */
async function listAuditTrail(req, res) {
    const period = parseAndValidatePeriod({
        periode: req.query.periode,
        startDate: req.query.startDate,
        endDate: req.query.endDate,
    });
    if (!period.valid) {
        return res.status(400).json({ message: period.error });
    }

    try {
        const where = [];
        const params = [];

        if (period.startDate && period.endDate) {
            where.push("DATE(a.waktu) BETWEEN ? AND ?");
            params.push(period.startDate, period.endDate);
        }

        if (req.query.id_pengguna && req.query.id_pengguna !== "semua") {
            const uid = Number(req.query.id_pengguna);
            if (!Number.isInteger(uid) || uid <= 0) {
                return res.status(400).json({ message: "Filter id_pengguna tidak valid." });
            }
            where.push("a.id_pengguna = ?");
            params.push(uid);
        }

        if (req.query.jenis_aktivitas && req.query.jenis_aktivitas !== "semua") {
            where.push("a.jenis_aktivitas = ?");
            params.push(String(req.query.jenis_aktivitas).trim());
        }

        if (req.query.search && String(req.query.search).trim()) {
            const kw = `%${String(req.query.search).trim()}%`;
            where.push(
                "(a.jenis_aktivitas LIKE ? OR a.objek_diubah LIKE ? OR a.keterangan LIKE ? OR p.nama LIKE ? OR p.username LIKE ?)",
            );
            params.push(kw, kw, kw, kw, kw);
        }

        const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
        const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
        const page = Math.max(Number(req.query.page) || 1, 1);
        const offset = (page - 1) * limit;

        const [[countRow]] = await db.execute(
            `SELECT COUNT(*) AS total
             FROM audit_trail a
             LEFT JOIN pengguna p ON p.id_pengguna = a.id_pengguna
             ${whereSql}`,
            params,
        );

        const [rows] = await db.execute(
            `SELECT a.id_aktivitas, a.id_pengguna, a.jenis_aktivitas, a.objek_diubah, a.id_objek,
                    a.data_sebelum, a.data_sesudah, a.keterangan, a.waktu,
                    p.nama AS nama_pengguna, p.username, r.nama_role
             FROM audit_trail a
             LEFT JOIN pengguna p ON p.id_pengguna = a.id_pengguna
             LEFT JOIN \`role\` r ON r.id_role = p.id_role
             ${whereSql}
             ORDER BY a.waktu DESC, a.id_aktivitas DESC
             LIMIT ? OFFSET ?`,
            [...params, limit, offset],
        );

        const [jenisRows] = await db.execute(
            "SELECT DISTINCT jenis_aktivitas FROM audit_trail ORDER BY jenis_aktivitas ASC",
        );
        const [userRows] = await db.execute(
            `SELECT p.id_pengguna, p.nama, p.username, r.nama_role
             FROM pengguna p
             INNER JOIN \`role\` r ON r.id_role = p.id_role
             ORDER BY p.nama ASC`,
        );

        const total = Number(countRow.total || 0);

        return res.json({
            data: rows.map((row) => ({
                ...row,
                data_sebelum: safeParseJson(row.data_sebelum),
                data_sesudah: safeParseJson(row.data_sesudah),
            })),
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / limit)),
            },
            filterOptions: {
                jenisAktivitas: jenisRows.map((j) => j.jenis_aktivitas),
                pengguna: userRows,
            },
        });
    } catch (error) {
        console.error("[auditController] Gagal memuat audit trail:", error);
        return res.status(500).json({ message: "Gagal memuat catatan Audit Trail." });
    }
}

/**
 * GET /api/audit/:idAktivitas
 * Detail satu entri Audit Trail termasuk perbandingan JSON data_sebelum & data_sesudah.
 */
async function getAuditDetail(req, res) {
    const idAktivitas = Number(req.params.idAktivitas);
    if (!Number.isInteger(idAktivitas) || idAktivitas <= 0) {
        return res.status(400).json({ message: "ID aktivitas tidak valid." });
    }

    try {
        const [rows] = await db.execute(
            `SELECT a.*, p.nama AS nama_pengguna, p.username, r.nama_role, j.nama_jabatan, u.nama_unit
             FROM audit_trail a
             LEFT JOIN pengguna p ON p.id_pengguna = a.id_pengguna
             LEFT JOIN \`role\` r ON r.id_role = p.id_role
             LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             LEFT JOIN unit_kerja u ON u.id_unit = p.id_unit
             WHERE a.id_aktivitas = ?
             LIMIT 1`,
            [idAktivitas],
        );

        const row = rows[0];
        if (!row) {
            return res.status(404).json({ message: "Catatan audit tidak ditemukan." });
        }

        return res.json({
            data: {
                ...row,
                data_sebelum: safeParseJson(row.data_sebelum),
                data_sesudah: safeParseJson(row.data_sesudah),
            },
        });
    } catch (error) {
        console.error("[auditController] Gagal memuat detail audit:", error);
        return res.status(500).json({ message: "Gagal memuat detail catatan Audit Trail." });
    }
}

/**
 * Proteksi Immutable: Menolak eksplisit PUT, PATCH, dan DELETE pada /api/audit/*.
 */
function rejectImmutableMutation(req, res) {
    res.setHeader("Allow", "GET");
    return res.status(405).json({
        message: "Catatan audit bersifat read-only dan tidak dapat diubah atau dihapus.",
    });
}

module.exports = {
    listAuditTrail,
    getAuditDetail,
    rejectImmutableMutation,
};
