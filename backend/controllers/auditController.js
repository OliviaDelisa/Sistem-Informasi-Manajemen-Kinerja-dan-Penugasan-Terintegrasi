const db = require("../config/database");
const { parseAndValidatePeriod } = require("../services/rbacScopeService");
const { appCache } = require("../utils/memoryCache");

const AUDIT_LIST_TTL_MS = 5 * 1000;
const AUDIT_COUNT_TTL_MS = 15 * 1000;
const AUDIT_FILTERS_TTL_MS = 30 * 1000;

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
 * Tahap 8: Deferred join, range waktu ramah index, serta cache TTL (list 5s, count 15s, filterOptions 30s).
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
        let hasSearch = false;

        if (period.startDate && period.endDate) {
            where.push("a.waktu >= ? AND a.waktu <= ?");
            params.push(`${period.startDate} 00:00:00`, `${period.endDate} 23:59:59`);
        }

        let uidParam = "semua";
        if (req.query.id_pengguna && req.query.id_pengguna !== "semua") {
            const uid = Number(req.query.id_pengguna);
            if (!Number.isInteger(uid) || uid <= 0) {
                return res.status(400).json({ message: "Filter id_pengguna tidak valid." });
            }
            uidParam = String(uid);
            where.push("a.id_pengguna = ?");
            params.push(uid);
        }

        let jenisParam = "semua";
        if (req.query.jenis_aktivitas && req.query.jenis_aktivitas !== "semua") {
            jenisParam = String(req.query.jenis_aktivitas).trim();
            where.push("a.jenis_aktivitas = ?");
            params.push(jenisParam);
        }

        const searchStr = req.query.search ? String(req.query.search).trim() : "";
        if (searchStr) {
            hasSearch = true;
            const kw = `%${searchStr}%`;
            where.push(
                "(a.jenis_aktivitas LIKE ? OR a.objek_diubah LIKE ? OR a.keterangan LIKE ? OR p.nama LIKE ? OR p.username LIKE ?)",
            );
            params.push(kw, kw, kw, kw, kw);
        }

        const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
        const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
        const page = Math.max(Number(req.query.page) || 1, 1);
        const offset = (page - 1) * limit;

        const filterSignature = `${period.startDate || ""}|${period.endDate || ""}|${uidParam}|${jenisParam}|${searchStr}`;
        const listCacheKey = `audit:list:${filterSignature}|${page}|${limit}`;
        const cachedList = appCache.get(listCacheKey);
        if (cachedList) {
            return res.json(cachedList);
        }

        const countCacheKey = `audit:count:${filterSignature}`;
        const cachedCount = appCache.get(countCacheKey);
        const countPromise =
            cachedCount !== undefined
                ? Promise.resolve(cachedCount)
                : db
                      .execute(
                          hasSearch
                              ? `SELECT COUNT(*) AS total
                                 FROM audit_trail a
                                 LEFT JOIN pengguna p ON p.id_pengguna = a.id_pengguna
                                 ${whereSql}`
                              : `SELECT COUNT(*) AS total
                                 FROM audit_trail a
                                 ${whereSql}`,
                          params,
                      )
                      .then(([[row]]) => {
                          const totalVal = Number(row?.total || 0);
                          appCache.set(countCacheKey, totalVal, AUDIT_COUNT_TTL_MS);
                          return totalVal;
                      });

        const rowsPromise = hasSearch
            ? db
                  .execute(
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
                  )
                  .then(([r]) => r)
            : db
                  .execute(
                      `SELECT a.id_aktivitas, a.id_pengguna, a.jenis_aktivitas, a.objek_diubah, a.id_objek,
                              a.data_sebelum, a.data_sesudah, a.keterangan, a.waktu,
                              p.nama AS nama_pengguna, p.username, r.nama_role
                       FROM (
                           SELECT a.id_aktivitas
                           FROM audit_trail a
                           ${whereSql}
                           ORDER BY a.waktu DESC, a.id_aktivitas DESC
                           LIMIT ? OFFSET ?
                       ) ids
                       INNER JOIN audit_trail a ON a.id_aktivitas = ids.id_aktivitas
                       LEFT JOIN pengguna p ON p.id_pengguna = a.id_pengguna
                       LEFT JOIN \`role\` r ON r.id_role = p.id_role
                       ORDER BY a.waktu DESC, a.id_aktivitas DESC`,
                      [...params, limit, offset],
                  )
                  .then(([r]) => r);

        const filtersCacheKey = "audit:filters:global";
        const cachedFilters = appCache.get(filtersCacheKey);
        const filtersPromise =
            cachedFilters !== undefined
                ? Promise.resolve(cachedFilters)
                : Promise.all([
                      db.execute("SELECT DISTINCT jenis_aktivitas FROM audit_trail ORDER BY jenis_aktivitas ASC"),
                      db.execute(
                          `SELECT p.id_pengguna, p.nama, p.username, r.nama_role
                           FROM pengguna p
                           INNER JOIN \`role\` r ON r.id_role = p.id_role
                           ORDER BY p.nama ASC`,
                      ),
                  ]).then(([[jenisRows], [userRows]]) => {
                      const opts = {
                          jenisAktivitas: jenisRows.map((j) => j.jenis_aktivitas),
                          pengguna: userRows,
                      };
                      appCache.set(filtersCacheKey, opts, AUDIT_FILTERS_TTL_MS);
                      return opts;
                  });

        const [total, rows, filterOptions] = await Promise.all([
            countPromise,
            rowsPromise,
            filtersPromise,
        ]);

        const payload = {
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
            filterOptions,
        };

        appCache.set(listCacheKey, payload, AUDIT_LIST_TTL_MS);
        return res.json(payload);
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
