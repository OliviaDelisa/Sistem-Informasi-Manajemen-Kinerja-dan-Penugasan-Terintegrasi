const db = require("../config/database");
const { verifyJwt } = require("../utils/jwtUtil");

const AUTH_CACHE_TTL_MS = 15 * 1000;
const AUTH_CACHE_MAX_SIZE = 500;
const authUserCache = new Map();

function getCachedUser(userId) {
    const entry = authUserCache.get(userId);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
        authUserCache.delete(userId);
        return null;
    }
    return entry.user;
}

function setCachedUser(userId, userObj) {
    if (authUserCache.size >= AUTH_CACHE_MAX_SIZE) {
        const firstKey = authUserCache.keys().next().value;
        if (firstKey !== undefined) authUserCache.delete(firstKey);
    }
    authUserCache.set(userId, { user: userObj, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });
}

function invalidateAuthCache(userId) {
    if (userId) authUserCache.delete(Number(userId));
    else authUserCache.clear();
}

const ROLE_SLUG_MAP = {
    "Superadmin": "superadmin",
    "Dekan / Wakil Dekan": "dekan",
    "Dekan/Wakil Dekan": "dekan",
    "Kepala Kantor": "kepalaKantor",
    "Kasi": "kasi",
    "Dosen": "dosen",
    "Tendik": "tendik",
};

function toRoleKey(roleName) {
    return ROLE_SLUG_MAP[String(roleName || "").trim()] || null;
}

/**
 * Middleware autentikasi berbasis header x-user-id (konsisten dengan modul penugasan, logbook, kepanitiaan).
 * Memverifikasi keberadaan akun aktif di database dan menempelkan profil lengkap pada req.user.
 */
async function authenticate(req, res, next) {
    let userId = null;

    const authHeader = req.headers.authorization;
    if (typeof authHeader === "string" && authHeader.trim() !== "") {
        if (!authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                message: "Format header Authorization tidak valid. Gunakan skema 'Bearer <token>'.",
            });
        }
        const token = authHeader.slice(7).trim();
        const verified = verifyJwt(token);
        if (!verified.valid) {
            return res.status(401).json({
                message: verified.error || "Token autentikasi tidak valid atau telah kedaluwarsa.",
            });
        }
        userId = Number(verified.payload?.id);
    } else {
        const rawUserId = req.headers["x-user-id"] || req.query.userId;
        userId = Number(rawUserId);
    }

    if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(401).json({
            message: "Autentikasi diperlukan. Token Bearer atau header x-user-id tidak valid.",
        });
    }

    const cached = getCachedUser(userId);
    if (cached) {
        req.user = cached;
        return next();
    }

    try {
        const [rows] = await db.execute(
            `SELECT p.id_pengguna, p.nama, p.username, p.jenis_pengguna, p.status_akun,
                    p.id_role, p.id_jabatan, p.id_unit, p.id_atasan,
                    r.nama_role, j.nama_jabatan, u.nama_unit
             FROM pengguna p
             INNER JOIN \`role\` r ON r.id_role = p.id_role
             INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
             WHERE p.id_pengguna = ?
             LIMIT 1`,
            [userId],
        );

        const user = rows[0];
        if (!user || user.status_akun !== "aktif") {
            return res.status(401).json({
                message: "Sesi tidak valid atau akun pengguna tidak aktif.",
            });
        }

        const roleKey = toRoleKey(user.nama_role);
        if (!roleKey) {
            return res.status(403).json({
                message: "Peran pengguna tidak dikenali oleh sistem.",
            });
        }

        req.user = {
            id_pengguna: Number(user.id_pengguna),
            nama: user.nama,
            username: user.username,
            jenis_pengguna: user.jenis_pengguna,
            id_role: Number(user.id_role),
            nama_role: user.nama_role,
            roleKey,
            id_jabatan: Number(user.id_jabatan),
            nama_jabatan: user.nama_jabatan,
            id_unit: Number(user.id_unit),
            nama_unit: user.nama_unit,
            id_atasan: user.id_atasan ? Number(user.id_atasan) : null,
        };
        setCachedUser(userId, req.user);

        return next();
    } catch (error) {
        console.error("[authMiddleware] Gagal memverifikasi pengguna:", error);
        return res.status(500).json({ message: "Gagal memverifikasi identitas pengguna." });
    }
}

/**
 * Middleware otorisasi RBAC berdasarkan daftar roleKey yang diizinkan.
 */
function authorizeRoles(...allowedRoles) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ message: "Autentikasi diperlukan." });
        }
        if (!allowedRoles.includes(req.user.roleKey)) {
            return res.status(403).json({
                message: "Akses ditolak. Peran Anda tidak memiliki hak akses untuk fitur ini.",
            });
        }
        return next();
    };
}

module.exports = {
    authenticate,
    authorizeRoles,
    toRoleKey,
    invalidateAuthCache,
};
