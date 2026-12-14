const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const db = require("../config/database");
const penggunaModel = require("../models/penggunaModel");
const { catatAudit, catatAuditBuffered } = require("../services/auditService");
const emailService = require("../services/emailService");
const { ROLE_SLUG_MAP, getRoleDefinition } = require("../config/rbacConfig");
const { MemoryCache } = require("../utils/memoryCache");
const { signJwt } = require("../utils/jwtUtil");

const LOGIN_PROFILE_TTL_MS = 10 * 1000;
const userProfileCache = new MemoryCache(500);
const verifiedCredCache = new MemoryCache(500);

function hashPasswordDigest(raw) {
    return crypto.createHash("sha256").update(String(raw)).digest("hex");
}

function invalidateUserProfileCache(username = null) {
    if (username) {
        const norm = String(username).trim().toLowerCase();
        userProfileCache.invalidatePrefix(`profile:${norm}`);
        verifiedCredCache.invalidatePrefix(`cred:${norm}:`);
    } else {
        userProfileCache.clear();
        verifiedCredCache.clear();
    }
}

function roleSlug(roleName) {
    return ROLE_SLUG_MAP[roleName] || null;
}

async function login(req, res) {
    let { username, password } = req.body;

    if (typeof username !== "string" || typeof password !== "string" || !username.trim() || !password) {
        return res.status(400).json({ message: "Username dan password wajib diisi." });
    }
    username = username.trim().toLowerCase();
    if (!username.includes("@")) username = `${username}@fti.unand.ac.id`;

    try {
        const profileKey = `profile:${username}`;
        let user = userProfileCache.get(profileKey);
        if (user === undefined) {
            user = await penggunaModel.findByUsername(username);
            if (user) {
                userProfileCache.set(profileKey, user, LOGIN_PROFILE_TTL_MS);
            }
        }
        if (!user) {
            return res.status(401).json({ message: "Username atau password tidak sesuai." });
        }

        if (user.status_akun !== "aktif") {
            return res.status(403).json({
                code: "ACCOUNT_INACTIVE",
                message: "Akun Anda sedang nonaktif. Silakan hubungi Superadmin.",
            });
        }

        if (user.akun_terkunci) {
            const sisaMenit = Math.max(1, Number(user.sisa_menit_terkunci) || 15);
            return res.status(423).json({
                code: "ACCOUNT_LOCKED",
                locked: true,
                gagalLogin: Number(user.gagal_login || 5),
                maxPercobaan: 5,
                sisaMenit,
                message: `Akun terkunci sementara karena 5 kali percobaan login gagal. Silakan tunggu ${sisaMenit} menit lagi atau hubungi Superadmin untuk reset password.`,
            });
        }

        const credKey = `cred:${username}:${user.password_hash}:${hashPasswordDigest(password)}`;
        let validPassword = Boolean(verifiedCredCache.get(credKey));
        if (!validPassword) {
            validPassword = await bcrypt.compare(password, user.password_hash)
                || (password !== password.trim() && await bcrypt.compare(password.trim(), user.password_hash));
            if (validPassword) {
                verifiedCredCache.set(credKey, true, LOGIN_PROFILE_TTL_MS);
            }
        }

        if (!validPassword) {
            invalidateUserProfileCache(username);
            const failure = await penggunaModel.recordLoginFailure(user.id_pengguna);
            if (failure.terkunci) {
                return res.status(423).json({
                    code: "ACCOUNT_LOCKED",
                    locked: true,
                    gagalLogin: failure.gagalLogin,
                    maxPercobaan: 5,
                    sisaMenit: failure.sisaMenit,
                    message: `Password salah (percobaan gagal ${failure.gagalLogin} dari 5). Akun Anda dikunci sementara selama ${failure.sisaMenit} menit. Silakan tunggu atau hubungi Superadmin untuk reset password.`,
                });
            }
            const sisaPercobaan = Math.max(0, 5 - failure.gagalLogin);
            return res.status(401).json({
                code: "INVALID_PASSWORD",
                locked: false,
                gagalLogin: failure.gagalLogin,
                maxPercobaan: 5,
                sisaPercobaan,
                message: `Password salah (percobaan gagal ${failure.gagalLogin} dari 5). Sisa ${sisaPercobaan} percobaan lagi sebelum akun terkunci 15 menit.`,
            });
        }

        // Jalankan pembersihan gagal_login (hanya jika perlu) secara non-blocking
        // dan catat audit login via buffered bulk insert + deduplikasi singkat (< 3 detik).
        if (Number(user.gagal_login || 0) > 0 || user.terkunci_sampai) {
            invalidateUserProfileCache(username);
            penggunaModel.clearLoginFailures(user.id_pengguna).catch((err) => {
                console.warn("[authController] Gagal reset gagal_login:", err.message);
            });
        }
        catatAuditBuffered({
            id_pengguna: user.id_pengguna,
            jenis_aktivitas: "LOGIN",
            objek_diubah: "pengguna",
            id_objek: user.id_pengguna,
            data_sebelum: null,
            data_sesudah: { username: user.username, role: user.nama_role },
            keterangan: `${user.nama} (${user.nama_role}) berhasil masuk ke sistem.`,
        });
        const roleDef = getRoleDefinition(user);
        const resolvedRoleKey = roleDef ? roleDef.roleKey : roleSlug(user.nama_role);
        const token = signJwt({
            id: Number(user.id_pengguna),
            username: user.username,
            role: user.nama_role,
            roleKey: resolvedRoleKey,
        });
        return res.json({
            message: "Login berhasil.",
            token,
            user: {
                id: user.id_pengguna,
                name: user.nama,
                username: user.username,
                roleId: user.id_role,
                roleName: user.nama_role,
                roleKey: resolvedRoleKey,
                hierarchyLevel: roleDef ? roleDef.level : null,
                canDelegate: roleDef ? roleDef.canDelegate : false,
                allowedTargetLevel: roleDef ? roleDef.allowedTargetLevel : null,
                allowedTargetLabel: roleDef ? roleDef.targetLabel : null,
                unit: user.nama_unit,
                position: user.nama_jabatan,
                jenisPengguna: user.jenis_pengguna,
                wajibGantiPassword: Boolean(user.wajib_ganti_password),
            },
        });
    } catch (error) {
        console.error("Login gagal diproses:", error);
        return res.status(500).json({ message: "Layanan login sedang bermasalah." });
    }
}

async function changePassword(req, res) {
    try {
        const id = Number(req.body.idPengguna);
        const { passwordSaatIni, passwordBaru } = req.body;
        if (!Number.isInteger(id) || typeof passwordSaatIni !== "string" ||
            typeof passwordBaru !== "string" || passwordBaru.length < 12) {
            return res.status(400).json({ message: "Password baru wajib minimal 12 karakter." });
        }
        if (passwordSaatIni === passwordBaru) {
            return res.status(400).json({ message: "Password baru harus berbeda dari password saat ini." });
        }

        const user = await penggunaModel.findAuthById(id);
        if (!user || user.status_akun !== "aktif" ||
            !(await bcrypt.compare(passwordSaatIni, user.password_hash))) {
            return res.status(401).json({ message: "Password saat ini tidak sesuai." });
        }
        const updated = await penggunaModel.updateOwnPassword(id, await bcrypt.hash(passwordBaru, 10));
        if (!updated) return res.status(400).json({ message: "Password tidak dapat diperbarui." });
        invalidateUserProfileCache();
        return res.json({ message: "Password berhasil diperbarui." });
    } catch (error) {
        console.error("Gagal mengganti password:", error);
        return res.status(500).json({ message: "Password tidak dapat diperbarui." });
    }
}

async function requestPasswordReset(req, res) {
    try {
        const rawUsername = typeof req.body?.username === "string" ? req.body.username.trim().toLowerCase() : "";
        const catatan = typeof req.body?.catatan === "string" ? req.body.catatan.trim().slice(0, 300) : "";

        if (!rawUsername) {
            return res.status(400).json({ message: "Email / username wajib diisi." });
        }

        let user = await penggunaModel.findByUsername(rawUsername);
        if (!user && !rawUsername.includes("@")) {
            user = await penggunaModel.findByUsername(`${rawUsername}@unand.ac.id`);
        }

        if (!user || user.status_akun !== "aktif") {
            return res.status(404).json({ message: "Akun dengan email tersebut tidak ditemukan atau tidak aktif." });
        }

        await catatAudit({
            id_pengguna: user.id_pengguna,
            jenis_aktivitas: "REQUEST_RESET_PASSWORD",
            objek_diubah: "pengguna",
            id_objek: user.id_pengguna,
            data_sebelum: null,
            data_sesudah: { username: user.username, catatan: catatan || null },
            keterangan: `${user.nama} (${user.username}) mengajukan permintaan reset password.${catatan ? ` Catatan: ${catatan}` : ""}`,
        });

        // Ambil seluruh Superadmin aktif untuk notifikasi in-app dan email
        const [admins] = await db.execute(
            `SELECT p.id_pengguna, p.nama, p.username
             FROM pengguna p
             INNER JOIN \`role\` r ON r.id_role = p.id_role
             WHERE r.nama_role = 'Superadmin' AND p.status_akun = 'aktif'`
        );

        const detailPengirim = `${user.nama} (${user.username}${user.nama_jabatan ? ` · ${user.nama_jabatan}` : ""})`;
        const pesanNotif = `${detailPengirim} mengajukan permintaan reset password.${catatan ? ` Catatan: ${catatan}` : ""}`;

        for (const admin of admins) {
            try {
                await db.execute(
                    `INSERT INTO notifikasi (id_penerima, id_pengirim, jenis, judul, pesan)
                     VALUES (?, ?, 'REQUEST_RESET_PASSWORD', 'Permintaan Reset Password', ?)`,
                    [admin.id_pengguna, user.id_pengguna, pesanNotif]
                );
            } catch (notifErr) {
                console.warn("Gagal menyimpan notifikasi reset password:", notifErr.message);
            }
        }

        // Kirim notifikasi email ke seluruh Superadmin aktif (non-blocking, fail-safe)
        (async () => {
            for (const admin of admins) {
                emailService.sendForgotPasswordRequestToAdminEmail({
                    to: admin.username,
                    adminName: admin.nama,
                    requesterName: user.nama,
                    requesterUsername: user.username,
                    requesterUnit: user.nama_unit,
                    requesterPosition: user.nama_jabatan,
                    note: catatan,
                });
            }
        })().catch(() => {});

        return res.json({
            message: "Permintaan reset password berhasil dikirim ke Superadmin. Password sementara akan dikirim ke email Anda setelah diproses.",
        });
    } catch (error) {
        console.error("Gagal memproses permintaan lupa password:", error);
        return res.status(500).json({ message: "Permintaan reset password belum dapat diproses." });
    }
}

module.exports = { login, changePassword, requestPasswordReset, invalidateUserProfileCache };
