const db = require("../config/database");

const AUDIT_BATCH_THRESHOLD = 50;
const AUDIT_FLUSH_INTERVAL_MS = 500;
const AUDIT_DEFAULT_DEDUP_MS = 3000;
const AUDIT_DEDUP_MAX_SIZE = 1000;

const auditBuffer = [];
const dedupMap = new Map();
let flushTimer = null;
let flushInFlight = false;

function serializeAuditRow({
    id_pengguna = null,
    jenis_aktivitas,
    objek_diubah = null,
    id_objek = null,
    data_sebelum = null,
    data_sesudah = null,
    keterangan = null,
}) {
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

    return [
        id_pengguna ? Number(id_pengguna) : null,
        String(jenis_aktivitas).slice(0, 50),
        objek_diubah ? String(objek_diubah).slice(0, 50) : null,
        id_objek !== undefined && id_objek !== null && Number.isFinite(Number(id_objek))
            ? Number(id_objek)
            : null,
        beforeJson,
        afterJson,
        keterangan ? String(keterangan) : null,
    ];
}

async function flushAuditBuffer() {
    if (flushInFlight || auditBuffer.length === 0) return;
    flushInFlight = true;
    const batch = auditBuffer.splice(0, auditBuffer.length);
    try {
        await db.query(
            `INSERT INTO audit_trail
                (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sebelum, data_sesudah, keterangan)
             VALUES ?`,
            [batch],
        );
    } catch (error) {
        console.error("[auditService] Gagal bulk insert audit trail:", error.message);
    } finally {
        flushInFlight = false;
        if (auditBuffer.length >= AUDIT_BATCH_THRESHOLD) {
            flushAuditBuffer().catch(() => {});
        }
    }
}

function ensureFlushTimer() {
    if (flushTimer) return;
    flushTimer = setInterval(() => {
        if (auditBuffer.length > 0) {
            flushAuditBuffer().catch(() => {});
        }
    }, AUDIT_FLUSH_INTERVAL_MS);
    if (typeof flushTimer.unref === "function") {
        flushTimer.unref();
    }
}

/**
 * Buffered & deduplicated audit logger khusus trafik tinggi (mis. login massal):
 * - Deduplikasi singkat (< 3 detik) untuk kombinasi (id_pengguna, jenis_aktivitas) yang sama.
 * - Multi-row bulk insert otomatis setiap 500 ms atau saat antrean mencapai 50 entri.
 */
function catatAuditBuffered(payload, { dedupWindowMs = AUDIT_DEFAULT_DEDUP_MS } = {}) {
    if (!payload?.jenis_aktivitas || typeof payload.jenis_aktivitas !== "string") {
        return false;
    }

    const now = Date.now();
    if (dedupWindowMs > 0) {
        const dedupKey = `${payload.id_pengguna || "anon"}:${payload.jenis_aktivitas}`;
        const lastSeen = dedupMap.get(dedupKey);
        if (lastSeen && now - lastSeen < dedupWindowMs) {
            return false;
        }
        if (dedupMap.size >= AUDIT_DEDUP_MAX_SIZE) {
            for (const [k, ts] of dedupMap.entries()) {
                if (now - ts >= dedupWindowMs) dedupMap.delete(k);
                if (dedupMap.size < AUDIT_DEDUP_MAX_SIZE) break;
            }
            if (dedupMap.size >= AUDIT_DEDUP_MAX_SIZE) {
                const oldestKey = dedupMap.keys().next().value;
                if (oldestKey !== undefined) dedupMap.delete(oldestKey);
            }
        }
        dedupMap.set(dedupKey, now);
    }

    auditBuffer.push(serializeAuditRow(payload));
    ensureFlushTimer();

    if (auditBuffer.length >= AUDIT_BATCH_THRESHOLD) {
        flushAuditBuffer().catch(() => {});
    }
    return true;
}

for (const sig of ["SIGINT", "SIGTERM"]) {
    process.once(sig, () => {
        if (auditBuffer.length > 0) {
            flushAuditBuffer().catch(() => {});
        }
    });
}

/**
 * Helper INSERT-only untuk mencatat aktivitas ke tabel AUDIT_TRAIL (UC-25).
 * Catatan audit bersifat immutable (tidak menyediakan fungsi UPDATE atau DELETE).
 */
async function catatAudit(payload, connection = null) {
    if (!payload?.jenis_aktivitas || typeof payload.jenis_aktivitas !== "string") {
        return null;
    }

    const executor = connection || db;
    const row = serializeAuditRow(payload);

    try {
        const [result] = await executor.execute(
            `INSERT INTO audit_trail
                (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sebelum, data_sesudah, keterangan)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            row,
        );
        return result.insertId;
    } catch (error) {
        if (connection) throw error;
        console.error("[auditService] Gagal mencatat audit trail:", error.message);
        return null;
    }
}

module.exports = {
    catatAudit,
    catatAuditBuffered,
    flushAuditBuffer,
};
