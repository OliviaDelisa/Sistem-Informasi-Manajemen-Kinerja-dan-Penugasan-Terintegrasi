const bcrypt = require("bcryptjs");
const penggunaModel = require("../models/penggunaModel");
const roleModel = require("../models/roleModel");
const unitKerjaModel = require("../models/unitKerjaModel");
const jabatanModel = require("../models/jabatanModel");
const tupoksiModel = require("../models/tupoksiModel");
const dashboardModel = require("../models/dashboardModel");
const presensiModel = require("../models/presensiModel");
const imporPresensiModel = require("../models/imporPresensiModel");
const db = require("../config/database");
const crypto = require("node:crypto");
const { catatAudit } = require("../services/auditService");
const emailService = require("../services/emailService");
const { invalidateUserProfileCache } = require("./authController");
const { invalidateAuthCache } = require("../middleware/authMiddleware");
const { appCache } = require("../utils/memoryCache");

const SINGLE_SEAT_STRUCTURAL_POSITIONS = new Set([
    "dekan",
    "wakil dekan i",
    "wakil dekan ii",
    "kepala kantor",
    "kepala kantor sekretariat",
    "kasi administrasi dan umum",
    "kasi keuangan dan aset",
    "kepala seksi keuangan dan aset",
]);

function invalidateHierarchyCaches(userId = null, username = null) {
    invalidateUserProfileCache(username);
    invalidateAuthCache(userId);
    appCache.invalidatePrefix("penugasan:user:");
}

async function withManagementTransaction(work) {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const result = await work(connection);
        await connection.commit();
        return result;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

function auditManagement(req, connection, { type, object, id, description, before, after }) {
    return catatAudit({
        id_pengguna: req.user.id_pengguna,
        jenis_aktivitas: type,
        objek_diubah: object,
        id_objek: id,
        keterangan: description,
        data_sebelum: before,
        data_sesudah: after,
    }, connection);
}

function accountAuditData(user) {
    const { nama, username, jenis_pengguna, id_unit, id_jabatan, id_atasan, id_role, status_akun } = user;
    return { nama, username, jenis_pengguna, id_unit, id_jabatan, id_atasan, id_role, status_akun };
}

const positionRoles = new Map([
    ["dekan", "Dekan / Wakil Dekan"],
    ["wakil dekan i", "Dekan / Wakil Dekan"],
    ["wakil dekan ii", "Dekan / Wakil Dekan"],
    ["kepala kantor", "Kepala Kantor"],
    ["kepala kantor sekretariat", "Kepala Kantor"],
    ["kasi keuangan dan aset", "Kasi"],
    ["kepala seksi keuangan dan aset", "Kasi"],
    ["kasi administrasi dan umum", "Kasi"],
]);
const departmentPositions = new Set(["kepala departemen", "dosen"]);
const preferredSupervisorJobs = new Map([
    ["kasi keuangan dan aset", ["Kepala Kantor Sekretariat", "Kepala Kantor"]],
    ["kasi administrasi dan umum", ["Kepala Kantor Sekretariat", "Kepala Kantor"]],
    ["kepala kantor", ["Dekan", "Wakil Dekan I", "Wakil Dekan II"]],
    ["kepala kantor sekretariat", ["Dekan", "Wakil Dekan I", "Wakil Dekan II"]],
    ["kepala departemen", ["Dekan", "Wakil Dekan I", "Wakil Dekan II"]],
    ["dosen", ["Kepala Departemen"]],
]);

function positionRole(position) {
    return positionRoles.get(position.nama_jabatan.toLowerCase()) ||
        (position.untuk_jenis === "dosen" ? "Dosen" : "Tendik");
}

function hasSamePlacement(data, current) {
    return Boolean(current &&
        Number(data.idUnit) === Number(current.id_unit) &&
        Number(data.idJabatan) === Number(current.id_jabatan));
}

async function getAccountSupervisors(data, position, current, connection = db) {
    const supervisors = await jabatanModel.findEligibleSupervisors({
        idJabatan: Number(data.idJabatan),
        idUnit: Number(data.idUnit),
        excludeUserId: current?.id_pengguna,
    }, connection);
    const requested = data.idAtasan
        ? supervisors.find((candidate) => Number(candidate.id_pengguna) === Number(data.idAtasan))
        : null;
    const existing = hasSamePlacement(data, current)
        ? supervisors.find((candidate) => Number(candidate.id_pengguna) === Number(current.id_atasan))
        : null;
    const preferredJobs = preferredSupervisorJobs.get(position.nama_jabatan.toLowerCase()) || [];
    let preferred = [];
    for (const jobName of preferredJobs) {
        const matches = supervisors.filter((candidate) => candidate.nama_jabatan === jobName);
        if (matches.length) {
            preferred = matches;
            break;
        }
    }
    const candidates = preferred.length ? preferred : supervisors;

    // Hotfix 8B: Jika jabatan eksisting punya >1 calon atasan di jabatan_atasan (mis. 2 Kasi),
    // cek apakah pemegang akun aktif jabatan yang sama saat ini semuanya merujuk ke 1 atasan yang sama.
    let inferredFromPeers = null;
    if (!requested && !existing && candidates.length > 1) {
        const [peerSupervisors] = await connection.execute(
            `SELECT DISTINCT id_atasan
             FROM pengguna
             WHERE id_jabatan = ? AND status_akun = 'aktif' AND id_atasan IS NOT NULL`,
            [Number(data.idJabatan)],
        );
        if (peerSupervisors.length === 1) {
            inferredFromPeers = candidates.find(
                (candidate) => Number(candidate.id_pengguna) === Number(peerSupervisors[0].id_atasan),
            ) || null;
        }
    }

    const automaticSupervisor =
        requested ||
        existing ||
        (candidates.length === 1 ? candidates[0] : null) ||
        inferredFromPeers;
    return { supervisors, automaticSupervisor, ambiguous: !automaticSupervisor && candidates.length > 1 };
}

async function resolveAccountPlacement(data, current = null, connection = db) {
    const [unit, position, roles] = await Promise.all([
        unitKerjaModel.findById(Number(data.idUnit), connection),
        jabatanModel.findById(Number(data.idJabatan), connection),
        roleModel.findAll(connection),
    ]);
    if (!unit) throw new Error("Unit kerja tidak valid.");
    if (!unit.aktif) throw new Error("Pilih unit kerja yang masih aktif.");
    if (!position) throw new Error("Jabatan tidak valid.");
    if (!position.aktif) throw new Error("Pilih jabatan yang masih aktif.");
    if (position.untuk_jenis !== data.jenisPengguna) {
        throw new Error("Jenis pengguna tidak sesuai dengan jabatan.");
    }
    if (!hasSamePlacement(data, current) || data.jenisPengguna !== current?.jenis_pengguna) {
        if (data.jenisPengguna === "tendik" && unit.kode_unit !== "kantor_fti") {
            throw new Error("Unit kerja Tendik harus Kantor FTI.");
        }
        if (data.jenisPengguna === "dosen" && (unit.kode_unit?.startsWith("departemen_") || /^Departemen\b/i.test(unit.nama_unit)) &&
            !departmentPositions.has(position.nama_jabatan.toLowerCase())) {
            throw new Error("Jabatan di Departemen harus Kepala Departemen atau Dosen.");
        }
        if (data.jenisPengguna === "dosen" && unit.kode_unit === "kantor_fti" &&
            positionRole(position) !== "Dekan / Wakil Dekan") {
            throw new Error("Jabatan untuk jenis pengguna Dosen di Kantor FTI harus Dekan atau Wakil Dekan.");
        }
    }
    const existingRole = roles.find((role) => Number(role.id_role) === Number(current?.id_role));
    const roleName = existingRole?.nama_role === "Superadmin" && Number(current.id_jabatan) === Number(data.idJabatan)
        ? existingRole.nama_role
        : positionRole(position);
    const role = roles.find((candidate) => candidate.nama_role === roleName);
    if (!role) throw new Error("Hak akses untuk jabatan ini belum tersedia.");

    // Hotfix 8B: Proteksi single-seat khusus jabatan struktural tunggal; jabatan Tendik bebas multi-seat
    const isSingleSeat = SINGLE_SEAT_STRUCTURAL_POSITIONS.has(position.nama_jabatan.toLowerCase().trim());
    const willBeActive = (data.statusAkun || current?.status_akun || "aktif") === "aktif";
    if (isSingleSeat && willBeActive) {
        const [holders] = await connection.execute(
            `SELECT id_pengguna, nama
             FROM pengguna
             WHERE id_jabatan = ? AND status_akun = 'aktif'
               AND (? IS NULL OR id_pengguna <> ?)
             LIMIT 1`,
            [position.id_jabatan, current?.id_pengguna || null, current?.id_pengguna || null],
        );
        if (holders.length > 0) {
            throw new Error(
                `Jabatan struktural "${position.nama_jabatan}" hanya dapat diisi oleh 1 akun aktif (saat ini dipegang oleh ${holders[0].nama}). Nonaktifkan atau pindahkan akun lama terlebih dahulu.`,
            );
        }
    }

    const { automaticSupervisor, ambiguous } = await getAccountSupervisors(data, position, current, connection);
    if (ambiguous) {
        throw new Error("Ada beberapa calon atasan langsung. Periksa aturan jabatan sebelum menyimpan akun.");
    }
    if (!current && !automaticSupervisor && (await jabatanModel.findParentJobs(position.id_jabatan, connection)).length) {
        throw new Error("Belum ada akun atasan langsung yang aktif untuk jabatan ini.");
    }
    return { idRole: role.id_role, idAtasan: automaticSupervisor?.id_pengguna ?? null };
}

function friendlyDatabaseError(error) {
    const messages = {
        "Pindahkan akunnya dulu": "Pindahkan akun aktif dari unit atau jabatan ini dulu.",
        "Pindahkan bawahan dulu": "Akun yang masih memiliki bawahan aktif belum dapat dinonaktifkan.",
        "Jenis pengguna tidak sesuai dengan jabatan": "Jenis pengguna tidak sesuai dengan jabatan yang dipilih.",
        "Akun atasan sudah tidak aktif": "Atasan yang dipilih sudah tidak aktif. Pilih atasan aktif.",
        "Jabatan atasan tidak sesuai aturan hierarki jabatan": "Atasan yang dipilih tidak sesuai aturan hierarki jabatan.",
        "Atasan harus berada di unit kerja yang sama": "Pilih atasan dari unit kerja yang sama.",
        "Atasan membentuk lingkaran": "Pilihan atasan membentuk lingkaran. Pilih atasan lain.",
        "Jabatan atau Unit kerja sudah tidak aktif": "Jabatan atau unit kerja yang dipilih sudah tidak aktif.",
        "Tupoksi sudah tidak aktif": "Tupoksi nonaktif tidak dapat dipakai untuk logbook baru.",
        "Unit induk tidak aktif": "Pilih unit induk yang masih aktif.",
        "Unit kerja membentuk lingkaran": "Unit induk tidak dapat membentuk lingkaran dengan unit ini.",
        "Hierarki unit kerja terlalu panjang": "Periksa kembali susunan unit kerja.",
        "Jabatan tidak dapat menjadi atasannya sendiri": "Jabatan tidak dapat menjadi atasannya sendiri.",
        "Akun atasan tidak ditemukan": "Akun atasan tidak ditemukan. Pilih akun lain.",
        "Rantai atasan terlalu panjang atau membentuk lingkaran": "Rantai atasan membentuk lingkaran. Pilih atasan lain.",
    };
    return messages[error.message] || error.message;
}

async function listUsers(req, res) {
    try {
        const [users, roles] = await Promise.all([penggunaModel.findAll(), roleModel.findAll()]);
        return res.json({ users, roles });
    } catch (error) {
        console.error("Gagal mengambil akun:", error);
        return res.status(500).json({ message: "Data akun tidak dapat diambil." });
    }
}

async function createUser(req, res) {
    try {
        const { password = "", username, ...data } = req.body;
        const normalizedPassword = typeof password === "string" ? password : "";

        if (typeof username !== "string" || !username.trim()) {
            return res.status(400).json({ message: "Username wajib diisi." });
        }
        if (!Number(data.idUnit) || !Number(data.idJabatan)) {
            return res.status(400).json({ message: "Unit kerja dan jabatan wajib dipilih." });
        }
        if (normalizedPassword.length < 12) {
            return res.status(400).json({ message: "Buat password sementara minimal 12 karakter." });
        }

        data.username = username;
        data.passwordHash = await bcrypt.hash(normalizedPassword, 10);
        const user = await withManagementTransaction(async (connection) => {
            Object.assign(data, await resolveAccountPlacement(data, null, connection));
            const created = await penggunaModel.create(data, connection);
            await auditManagement(req, connection, {
                type: "TAMBAH_AKUN", object: "pengguna", id: created.id_pengguna,
                description: `Menambahkan akun ${created.nama} (${created.username}).`,
                after: accountAuditData(created),
            });
            return created;
        });
        // Invalidate cache profil login, auth middleware, & daftar penugasan/bawahan
        invalidateHierarchyCaches(user.id_pengguna, user.username);

        // Notifikasi email kredensial awal ke pengguna baru (non-blocking, fail-safe)
        emailService.sendNewAccountEmail({
            to: user.username,
            nama: user.nama,
            username: user.username,
            temporaryPassword: normalizedPassword,
            namaJabatan: user.nama_jabatan,
            namaUnit: user.nama_unit,
        });

        return res.status(201).json({ user });
    } catch (error) {
        console.error("Gagal membuat akun:", error);
        return res.status(400).json({
            message: error.code === "ER_DUP_ENTRY"
                ? "Username atau NIDN sudah digunakan."
                : friendlyDatabaseError(error),
        });
    }
}

async function updateUser(req, res) {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) return res.status(400).json({ message: "ID akun tidak valid." });

        const { password, ...data } = req.body;
        const payload = { ...data };

        if (typeof password === 'string' && password.trim()) {
            if (password.length < 8) {
                return res.status(400).json({ message: 'Password minimal 8 karakter.' });
            }
            payload.passwordHash = await bcrypt.hash(password, 10);
        }

        const user = await withManagementTransaction(async (connection) => {
            const current = await penggunaModel.findById(id, connection, true);
            if (!current) return null;
            Object.assign(payload, await resolveAccountPlacement({
                jenisPengguna: payload.jenisPengguna || current.jenis_pengguna,
                idUnit: payload.idUnit || current.id_unit,
                idJabatan: payload.idJabatan || current.id_jabatan,
            }, current, connection));
            const updated = await penggunaModel.updateById(id, payload, connection);
            const changedStatus = updated.status_akun !== current.status_akun;
            const action = changedStatus
                ? (updated.status_akun === "aktif" ? "Mengaktifkan" : "Menonaktifkan")
                : "Mengubah data";
            await auditManagement(req, connection, {
                type: changedStatus ? "UBAH_STATUS_AKUN" : "UBAH_AKUN", object: "pengguna", id,
                description: `${action} akun ${updated.nama} (${updated.username}).`,
                before: accountAuditData(current),
                after: {
                    ...accountAuditData(updated),
                    ...(updated.nidn !== current.nidn ? { nidn_diubah: true } : {}),
                    ...(payload.passwordHash ? { password_diubah: true } : {}),
                },
            });
            return updated;
        });
        if (!user) return res.status(404).json({ message: 'Akun tidak ditemukan.' });
        invalidateHierarchyCaches(id);
        return res.json({ message: 'Akun berhasil diperbarui.', user });
    } catch (error) {
        console.error('Gagal memperbarui akun:', error);
        return res.status(400).json({ message: friendlyDatabaseError(error) || 'Akun tidak dapat diperbarui.' });
    }
}

async function resetUserPassword(req, res) {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) return res.status(400).json({ message: "ID akun tidak valid." });
        const temporaryPassword = crypto.randomBytes(12).toString("base64url");
        const passwordHash = await bcrypt.hash(temporaryPassword, 10);
        const user = await withManagementTransaction(async (connection) => {
            const current = await penggunaModel.findById(id, connection, true);
            if (!current) return null;
            const updated = await penggunaModel.updatePassword(id, passwordHash, connection);
            await auditManagement(req, connection, {
                type: "RESET_PASSWORD_AKUN", object: "pengguna", id,
                description: `Mereset password akun ${updated.nama} (${updated.username}).`,
                before: { wajib_ganti_password: Boolean(current.wajib_ganti_password) },
                after: { wajib_ganti_password: Boolean(updated.wajib_ganti_password), password_direset: true },
            });
            return updated;
        });
        if (!user) return res.status(404).json({ message: "Akun tidak ditemukan." });
        invalidateUserProfileCache(user.username);
        invalidateAuthCache(id);

        // Reset sudah tersimpan. Hasil pengiriman email dilaporkan terpisah.
        const delivery = await emailService.sendResetPasswordEmail({
            to: user.username,
            nama: user.nama,
            username: user.username,
            temporaryPassword,
        }).catch(() => ({ sent: false, reason: "SEND_FAILED" }));

        return res.set("Cache-Control", "no-store").json({
            message: "Password berhasil direset. Pengguna wajib menggantinya saat masuk.",
            user,
            temporaryPassword,
            email: { sent: delivery.sent, reason: delivery.reason ?? null },
        });
    } catch (error) {
        console.error("Gagal mereset password:", error);
        return res.status(500).json({ message: "Password tidak dapat direset." });
    }
}

async function getDashboardSummary(req, res) {
    try {
        return res.json({ summary: await dashboardModel.getSummary() });
    } catch (error) {
        console.error("Gagal mengambil ringkasan dashboard:", error);
        return res.status(500).json({ message: "Ringkasan dashboard tidak dapat diambil." });
    }
}

async function listUnits(req, res) {
    try {
        return res.json({ units: await unitKerjaModel.findAll() });
    } catch (error) {
        console.error("Gagal mengambil unit kerja:", error);
        return res.status(500).json({ message: "Data unit kerja tidak dapat diambil." });
    }
}

async function createUnit(req, res) {
    try {
        const { namaUnit, idInduk } = req.body;
        if (idInduk && !await unitKerjaModel.findById(Number(idInduk))) {
            return res.status(400).json({ message: "Unit induk tidak ditemukan." });
        }
        const unit = await withManagementTransaction(async (connection) => {
            const created = await unitKerjaModel.create(namaUnit, idInduk ? Number(idInduk) : null, connection);
            await auditManagement(req, connection, {
                type: "TAMBAH_UNIT_KERJA", object: "unit_kerja", id: created.id_unit,
                description: `Menambahkan unit kerja ${created.nama_unit}.`, after: created,
            });
            return created;
        });
        return res.status(201).json({ unit });
    } catch (error) {
        console.error("Gagal membuat unit:", error);
        return res.status(400).json({
            message: error.code === "ER_DUP_ENTRY" ? "Nama unit sudah digunakan." : friendlyDatabaseError(error),
        });
    }
}

async function updateUnit(req, res) {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) return res.status(400).json({ message: "ID unit tidak valid." });
        const unit = await withManagementTransaction(async (connection) => {
            const current = await unitKerjaModel.findById(id, connection, true);
            if (!current) return null;
            const updated = await unitKerjaModel.update(id, req.body, connection);
            await auditManagement(req, connection, {
                type: "UBAH_UNIT_KERJA", object: "unit_kerja", id,
                description: `Mengubah unit kerja ${updated.nama_unit}.`,
                before: current, after: updated,
            });
            return updated;
        });
        if (!unit) return res.status(404).json({ message: "Unit kerja tidak ditemukan." });
        return res.json({ unit });
    } catch (error) {
        console.error("Gagal memperbarui unit:", error);
        return res.status(400).json({
            message: error.code === "ER_DUP_ENTRY" ? "Nama unit sudah digunakan." : friendlyDatabaseError(error),
        });
    }
}

async function setUnitActive(req, res) {
    try {
        const id = Number(req.params.id);
        const unit = await withManagementTransaction(async (connection) => {
            const current = await unitKerjaModel.findById(id, connection, true);
            if (!current) return null;
            const updated = await unitKerjaModel.setActive(id, req.body.aktif, connection);
            await auditManagement(req, connection, {
                type: "UBAH_STATUS_UNIT_KERJA", object: "unit_kerja", id,
                description: `${updated.aktif ? "Mengaktifkan" : "Menonaktifkan"} unit kerja ${updated.nama_unit}.`,
                before: current, after: updated,
            });
            return updated;
        });
        if (!unit) return res.status(404).json({ message: "Unit kerja tidak ditemukan." });
        return res.json({ unit });
    } catch (error) {
        console.error("Gagal mengubah status unit:", error);
        return res.status(400).json({ message: friendlyDatabaseError(error) });
    }
}

async function listPositions(req, res) {
    try {
        const positions = await jabatanModel.findAll({
            jenisPengguna: req.query.jenisPengguna,
            includeInactive: req.query.includeInactive !== "false",
        });
        const tupoksiByJabatan = positions.some((position) => position.untuk_jenis === "tendik")
            ? await tupoksiModel.findAllGroupedByJabatan()
            : new Map();
        const withTupoksi = positions.map((position) => {
            const tupoksi = position.untuk_jenis === "tendik"
                ? (tupoksiByJabatan.get(Number(position.id_jabatan)) || [])
                : [];
            return {
                ...position,
                nama_role_bawaan: positionRole(position),
                untuk_departemen: departmentPositions.has(position.nama_jabatan.toLowerCase()),
                tupoksi,
                uraian_tupoksi: tupoksi.map((item) => item.uraian_tupoksi).join("\n"),
            };
        });
        return res.json({ positions: withTupoksi });
    } catch (error) {
        console.error("Gagal mengambil jabatan:", error);
        return res.status(500).json({ message: "Data jabatan tidak dapat diambil." });
    }
}

async function createPosition(req, res) {
    try {
        const { namaJabatan, untukJenis, bolehDiBawah = [] } = req.body;
        if (!Array.isArray(bolehDiBawah)) throw new Error("Aturan jabatan atasan tidak valid.");
        const position = await withManagementTransaction(async (connection) => {
            const created = await jabatanModel.create({ namaJabatan, untukJenis }, connection);
            await jabatanModel.replaceSupervisors(created.id_jabatan, bolehDiBawah, connection);
            await auditManagement(req, connection, {
                type: "TAMBAH_JABATAN", object: "jabatan", id: created.id_jabatan,
                description: `Menambahkan jabatan ${created.nama_jabatan}.`,
                after: { ...created, jabatan_atasan: await jabatanModel.findSupervisorRules(created.id_jabatan, connection) },
            });
            return created;
        });
        invalidateHierarchyCaches();
        return res.status(201).json({ position });
    } catch (error) {
        console.error("Gagal membuat jabatan:", error);
        return res.status(400).json({
            message: error.code === "ER_DUP_ENTRY" ? "Nama jabatan sudah tersedia." : friendlyDatabaseError(error),
        });
    }
}

async function updatePosition(req, res) {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) return res.status(400).json({ message: "ID jabatan tidak valid." });
        const position = await withManagementTransaction(async (connection) => {
            const current = await jabatanModel.findById(id, connection, true);
            if (!current) return null;
            const { namaJabatan = current.nama_jabatan, untukJenis = current.untuk_jenis, bolehDiBawah = [] } = req.body;
            if (!Array.isArray(bolehDiBawah)) throw new Error("Aturan jabatan atasan tidak valid.");
            const previousRules = await jabatanModel.findSupervisorRules(id, connection);
            const updated = await jabatanModel.update(id, { namaJabatan, untukJenis }, connection);
            if (current.untuk_jenis === "tendik" && untukJenis !== "tendik") {
                await connection.execute("UPDATE tupoksi SET aktif = FALSE WHERE id_jabatan = ? AND aktif = TRUE", [id]);
            }
            await jabatanModel.replaceSupervisors(id, bolehDiBawah, connection);
            await auditManagement(req, connection, {
                type: "UBAH_JABATAN", object: "jabatan", id,
                description: `Mengubah jabatan ${updated.nama_jabatan}.`,
                before: { ...current, jabatan_atasan: previousRules },
                after: { ...updated, jabatan_atasan: await jabatanModel.findSupervisorRules(id, connection) },
            });
            return updated;
        });
        if (!position) return res.status(404).json({ message: "Jabatan tidak ditemukan." });
        invalidateHierarchyCaches();
        return res.json({ position });
    } catch (error) {
        console.error("Gagal memperbarui jabatan:", error);
        return res.status(400).json({
            message: error.code === "ER_DUP_ENTRY" ? "Nama jabatan sudah digunakan." : friendlyDatabaseError(error),
        });
    }
}

async function setPositionActive(req, res) {
    try {
        const id = Number(req.params.id);
        const position = await withManagementTransaction(async (connection) => {
            const current = await jabatanModel.findById(id, connection, true);
            if (!current) return null;
            const updated = await jabatanModel.setActive(id, req.body.aktif, connection);
            await auditManagement(req, connection, {
                type: "UBAH_STATUS_JABATAN", object: "jabatan", id,
                description: `${updated.aktif ? "Mengaktifkan" : "Menonaktifkan"} jabatan ${updated.nama_jabatan}.`,
                before: current, after: updated,
            });
            return updated;
        });
        if (!position) return res.status(404).json({ message: "Jabatan tidak ditemukan." });
        invalidateHierarchyCaches();
        return res.json({ position });
    } catch (error) {
        console.error("Gagal mengubah status jabatan:", error);
        return res.status(400).json({ message: friendlyDatabaseError(error) });
    }
}

async function createTupoksi(req, res) {
    try {
        const tupoksi = await withManagementTransaction(async (connection) => {
            const position = await jabatanModel.findById(Number(req.params.id), connection, true);
            if (position?.untuk_jenis !== "tendik") throw new Error("Tupoksi hanya tersedia untuk jabatan Tendik.");
            const created = await tupoksiModel.create({
                idJabatan: Number(req.params.id),
                uraianTupoksi: req.body.uraianTupoksi,
            }, connection);
            const after = await tupoksiModel.findById(created.idTupoksi, connection);
            await auditManagement(req, connection, {
                type: "TAMBAH_TUPOKSI", object: "tupoksi", id: created.idTupoksi,
                description: `Menambahkan tupoksi #${created.idTupoksi}.`, after,
            });
            return created;
        });
        return res.status(201).json({ tupoksi });
    } catch (error) {
        console.error("Gagal menambah tupoksi:", error);
        return res.status(400).json({ message: friendlyDatabaseError(error) });
    }
}

async function updateTupoksi(req, res) {
    try {
        const id = Number(req.params.id);
        const updated = await withManagementTransaction(async (connection) => {
            const before = await tupoksiModel.findById(id, connection, true);
            if (!before) return false;
            const position = await jabatanModel.findById(before.id_jabatan, connection);
            if (position?.untuk_jenis !== "tendik") throw new Error("Tupoksi hanya tersedia untuk jabatan Tendik.");
            await tupoksiModel.update(id, req.body.uraianTupoksi, connection);
            const after = await tupoksiModel.findById(id, connection);
            await auditManagement(req, connection, {
                type: "UBAH_TUPOKSI", object: "tupoksi", id,
                description: `Mengubah tupoksi #${id}.`, before, after,
            });
            return true;
        });
        if (!updated) return res.status(404).json({ message: "Butir tupoksi tidak ditemukan." });
        return res.json({ message: "Tupoksi diperbarui." });
    } catch (error) {
        console.error("Gagal memperbarui tupoksi:", error);
        return res.status(400).json({ message: friendlyDatabaseError(error) });
    }
}

async function setTupoksiActive(req, res) {
    try {
        const id = Number(req.params.id);
        const updated = await withManagementTransaction(async (connection) => {
            const before = await tupoksiModel.findById(id, connection, true);
            if (!before) return false;
            if (req.body.aktif) {
                const position = await jabatanModel.findById(before.id_jabatan, connection);
                if (position?.untuk_jenis !== "tendik") throw new Error("Tupoksi hanya tersedia untuk jabatan Tendik.");
            }
            await tupoksiModel.setActive(id, req.body.aktif, connection);
            const after = await tupoksiModel.findById(id, connection);
            await auditManagement(req, connection, {
                type: "UBAH_STATUS_TUPOKSI", object: "tupoksi", id,
                description: `${after.aktif ? "Mengaktifkan" : "Menonaktifkan"} tupoksi #${id}.`, before, after,
            });
            return true;
        });
        if (!updated) return res.status(404).json({ message: "Butir tupoksi tidak ditemukan." });
        const logbooks = await tupoksiModel.countUsedByLogbook(Number(req.params.id));
        return res.json({ message: "Status tupoksi diperbarui.", jumlahLogbook: logbooks });
    } catch (error) {
        console.error("Gagal mengubah status tupoksi:", error);
        return res.status(400).json({ message: friendlyDatabaseError(error) });
    }
}

async function eligibleSupervisors(req, res) {
    try {
        const { idJabatan, idUnit, excludeUserId } = req.query;
        if (!idJabatan || !idUnit) {
            return res.status(400).json({ message: "Jabatan dan unit harus dipilih lebih dulu." });
        }
        const [position, current, parentJobs] = await Promise.all([
            jabatanModel.findById(Number(idJabatan)),
            excludeUserId ? penggunaModel.findById(Number(excludeUserId)) : null,
            jabatanModel.findParentJobs(Number(idJabatan)),
        ]);
        if (!position) return res.status(404).json({ message: "Jabatan tidak ditemukan." });
        const resolution = await getAccountSupervisors({ idJabatan, idUnit }, position, current);
        return res.json({ ...resolution, parentJobs });
    } catch (error) {
        console.error("Gagal mengambil pilihan atasan:", error);
        return res.status(500).json({ message: "Pilihan atasan tidak dapat diambil." });
    }
}

async function checkUsername(req, res) {
    try {
        if (typeof req.query.username !== "string" || !req.query.username.trim()) {
            return res.status(400).json({ message: "Username wajib diisi." });
        }
        return res.json({
            available: await penggunaModel.isUsernameAvailable(req.query.username, req.query.excludeId),
        });
    } catch (error) {
        console.error("Gagal memeriksa username:", error);
        return res.status(500).json({ message: "Username tidak dapat diperiksa." });
    }
}

async function listPresensi(req, res) {
    try {
        const { periode, tanggal, tanggalMulai, tanggalSelesai, search } = req.query;
        const { employees, summary } = await presensiModel.findEmployeeSummary({
            periode,
            tanggal,
            tanggalMulai,
            tanggalSelesai,
            search,
        });
        const periods = await presensiModel.listAvailablePeriods();
        const imports = await imporPresensiModel.findAll();
        return res.json({ employees, summary, periods, imports: imports.slice(0, 10) });
    } catch (error) {
        console.error("Gagal mengambil data presensi:", error);
        return res.status(500).json({ message: "Data presensi tidak dapat diambil." });
    }
}

async function getPresensiByEmployee(req, res) {
    try {
        const { nomorPegawai } = req.params;
        const { periode, tanggalMulai, tanggalSelesai } = req.query;
        if (!nomorPegawai) {
            return res.status(400).json({ message: "Nomor pegawai wajib diisi." });
        }
        const sessions = await presensiModel.findAll({ nomorPegawai, periode, tanggalMulai, tanggalSelesai });
        if (!sessions.length) {
            if (!periode && !tanggalMulai && !tanggalSelesai) {
                return res.status(404).json({ message: "Data presensi pegawai tidak ditemukan." });
            }
            return res.json({ employee: null, sessions: [] });
        }
        const latest = sessions[0];
        const employee = {
            nomor_pegawai: latest.nomor_pegawai,
            nama_pegawai: latest.nama_pegawai,
            email: latest.email,
            unit: latest.unit,
            status_kepegawaian: latest.status_kepegawaian,
        };
        return res.json({ employee, sessions });
    } catch (error) {
        console.error("Gagal mengambil detail presensi pegawai:", error);
        return res.status(500).json({ message: "Detail presensi pegawai tidak dapat diambil." });
    }
}

async function importPresensi(req, res) {
    try {
        const { namaBerkas, rows } = req.body;
        const idPengimpor = req.user.id_pengguna;
        if (!Array.isArray(rows) || rows.length === 0) {
            return res.status(400).json({ message: "Tidak ada baris data presensi untuk diimpor." });
        }

        const result = await presensiModel.importBatch({ idPengimpor, namaBerkas, rows });
        const parts = [];
        if (result.baru > 0) parts.push(`${result.baru} data baru disimpan`);
        if (result.diperbarui > 0) parts.push(`${result.diperbarui} data diperbarui`);
        if (result.duplikat > 0) parts.push(`${result.duplikat} data duplikat dilewati`);
        const message = parts.length
            ? `Impor selesai: ${parts.join(", ")}.`
            : "Semua data pada file sudah tersimpan sebelumnya (tidak ada data baru).";

        return res.status(201).json({ message, result });
    } catch (error) {
        console.error("Gagal mengimpor presensi:", error);
        return res.status(400).json({ message: friendlyDatabaseError(error) || "Gagal menyimpan data presensi." });
    }
}

function parseCsvLine(line, delimiter = ",") {
    const result = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
                current += '"';
                i += 1;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (ch === delimiter && !inQuotes) {
            result.push(current.trim());
            current = "";
        } else {
            current += ch;
        }
    }
    result.push(current.trim());
    return result;
}

function cellText(val) {
    if (val === null || val === undefined) return "";
    if (typeof val === "object") {
        if (Array.isArray(val.richText)) return val.richText.map((r) => r.text || "").join("").trim();
        if (val.text !== undefined) return String(val.text).trim();
        if (val.result !== undefined) return String(val.result).trim();
    }
    return String(val).trim();
}

async function downloadTupoksiImportTemplate(_req, res) {
    try {
        const ExcelJS = require("exceljs");
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet("Template Import Tupoksi");

        sheet.columns = [
            { header: "Nama Jabatan (Opsional)", key: "jabatan", width: 34 },
            { header: "Uraian Tupoksi", key: "uraian", width: 68 },
        ];

        const headerRow = sheet.getRow(1);
        headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
        headerRow.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FF0F5132" },
        };
        headerRow.alignment = { vertical: "middle", horizontal: "left" };
        headerRow.height = 24;

        sheet.addRow({
            jabatan: "",
            uraian: "Menyusun dan mengarsipkan surat masuk serta surat keluar unit kerja.",
        });
        sheet.addRow({
            jabatan: "",
            uraian: "Melaksanakan pemutakhiran data administrasi berkala sesuai jadwal.",
        });

        const buffer = await workbook.xlsx.writeBuffer();
        res.setHeader(
            "Content-Type",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        res.setHeader("Content-Disposition", 'attachment; filename="Template_Import_Tupoksi_FTI.xlsx"');
        return res.send(Buffer.from(buffer));
    } catch (error) {
        console.error("Gagal membuat template import tupoksi:", error);
        return res.status(500).json({ message: "Gagal membuat file template import Tupoksi." });
    }
}

async function importTupoksi(req, res) {
    try {
        if (!req.file || !req.file.buffer) {
            return res.status(400).json({ message: "File import (.xlsx atau .csv) wajib diunggah." });
        }

        const fallbackJabatanId = req.body?.idJabatan ? Number(req.body.idJabatan) : null;
        const ext = (req.file.originalname || "").toLowerCase();
        const rawRows = [];

        if (ext.endsWith(".csv")) {
            const text = req.file.buffer.toString("utf8").replace(/^\uFEFF/, "");
            const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
            const firstLine = lines[0] || "";
            const delimiter = firstLine.includes(";") && !firstLine.includes(",") ? ";" : ",";
            lines.forEach((line, idx) => {
                rawRows.push({ rowNumber: idx + 1, cols: parseCsvLine(line, delimiter) });
            });
        } else {
            const ExcelJS = require("exceljs");
            const workbook = new ExcelJS.Workbook();
            await workbook.xlsx.load(req.file.buffer);
            const sheet = workbook.worksheets[0];
            if (!sheet) {
                return res.status(400).json({ message: "File Excel tidak memiliki worksheet." });
            }
            sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
                const cols = [];
                const maxCol = Math.max(2, row.cellCount || 2);
                for (let c = 1; c <= maxCol; c += 1) {
                    cols.push(cellText(row.getCell(c).value));
                }
                rawRows.push({ rowNumber, cols });
            });
        }

        if (rawRows.length === 0) {
            return res.status(400).json({ message: "File import kosong. Tidak ada baris yang dapat diproses." });
        }

        // Deteksi header otomatis
        let startIndex = 0;
        let jabatanColIdx = -1;
        let uraianColIdx = 0;
        const firstColsLower = rawRows[0].cols.map((c) => c.toLowerCase());
        const hasHeader = firstColsLower.some((c) => c.includes("uraian") || c.includes("tupoksi") || c.includes("jabatan"));
        if (hasHeader) {
            startIndex = 1;
            const foundJab = firstColsLower.findIndex((c) => c.includes("jabatan"));
            const foundUraian = firstColsLower.findIndex((c) => c.includes("uraian") || c.includes("tupoksi"));
            jabatanColIdx = foundJab;
            uraianColIdx = foundUraian >= 0 ? foundUraian : (foundJab === 0 ? 1 : 0);
        } else if (rawRows[0].cols.length >= 2 && rawRows[0].cols[1]) {
            jabatanColIdx = 0;
            uraianColIdx = 1;
        }

        const summary = await withManagementTransaction(async (connection) => {
            const allPositions = await jabatanModel.findAll({ includeInactive: true }, connection);
            const tendikPositions = allPositions.filter((p) => p.untuk_jenis === "tendik");
            const byId = new Map(tendikPositions.map((p) => [Number(p.id_jabatan), p]));
            const byName = new Map(tendikPositions.map((p) => [String(p.nama_jabatan).trim().toLowerCase(), p]));

            const existingByJabatan = new Map();
            async function getExistingSet(idJab) {
                if (!existingByJabatan.has(idJab)) {
                    const list = await tupoksiModel.findByJabatanId(idJab, connection);
                    existingByJabatan.set(
                        idJab,
                        new Set(list.map((t) => String(t.uraian_tupoksi || "").trim().toLowerCase()))
                    );
                }
                return existingByJabatan.get(idJab);
            }

            let inserted = 0;
            let skipped = 0;
            const errors = [];

            for (let i = startIndex; i < rawRows.length; i += 1) {
                const { rowNumber, cols } = rawRows[i];
                const rawJabatan = jabatanColIdx >= 0 ? (cols[jabatanColIdx] || "").trim() : "";
                const uraian = (cols[uraianColIdx] || "").trim();

                if (!uraian && !rawJabatan) {
                    skipped += 1;
                    continue;
                }
                if (!uraian) {
                    errors.push(`Baris ${rowNumber}: kolom Uraian Tupoksi kosong.`);
                    continue;
                }

                let targetPos = null;
                if (rawJabatan) {
                    targetPos = byName.get(rawJabatan.toLowerCase()) || null;
                    if (!targetPos) {
                        errors.push(`Baris ${rowNumber}: jabatan Tendik "${rawJabatan}" tidak ditemukan.`);
                        continue;
                    }
                } else if (fallbackJabatanId && byId.has(fallbackJabatanId)) {
                    targetPos = byId.get(fallbackJabatanId);
                } else {
                    errors.push(`Baris ${rowNumber}: jabatan tujuan belum dipilih dan kolom Nama Jabatan kosong.`);
                    continue;
                }

                if (!targetPos.aktif) {
                    errors.push(`Baris ${rowNumber}: jabatan "${targetPos.nama_jabatan}" berstatus nonaktif.`);
                    continue;
                }

                const existingSet = await getExistingSet(Number(targetPos.id_jabatan));
                const normalizedUraian = uraian.toLowerCase();
                if (existingSet.has(normalizedUraian)) {
                    skipped += 1;
                    continue;
                }

                await tupoksiModel.create(
                    {
                        idJabatan: Number(targetPos.id_jabatan),
                        uraianTupoksi: uraian,
                    },
                    connection
                );
                existingSet.add(normalizedUraian);
                inserted += 1;
            }

            if (inserted > 0) {
                await auditManagement(req, connection, {
                    type: "IMPORT_TUPOKSI",
                    object: "tupoksi",
                    id: fallbackJabatanId || 0,
                    description: `Mengimpor ${inserted} butir tupoksi (${skipped} duplikat/kosong dilewati, ${errors.length} gagal).`,
                    after: { inserted, skipped, errorCount: errors.length },
                });
            }

            return { inserted, skipped, errors };
        });

        const parts = [];
        if (summary.inserted > 0) parts.push(`${summary.inserted} butir Tupoksi berhasil diimpor`);
        if (summary.skipped > 0) parts.push(`${summary.skipped} duplikat/kosong dilewati`);
        if (summary.errors.length > 0) parts.push(`${summary.errors.length} baris gagal`);
        const message = parts.length ? `Import selesai: ${parts.join(", ")}.` : "Tidak ada data Tupoksi baru yang diimpor.";

        return res.status(201).json({ success: true, message, summary });
    } catch (error) {
        console.error("Gagal mengimpor tupoksi:", error);
        return res.status(400).json({ message: friendlyDatabaseError(error) || "Gagal memproses file import Tupoksi." });
    }
}

async function extractTupoksiFromFile(req, res) {
    try {
        if (!req.file || !req.file.buffer) {
            return res.status(400).json({ message: "File dokumen (PDF, JPG, atau PNG) wajib diunggah." });
        }
        const ext = (req.file.originalname || "").toLowerCase();
        if (![".pdf", ".jpg", ".jpeg", ".png"].some((suffix) => ext.endsWith(suffix))) {
            return res.status(400).json({ message: "Pemindaian otomatis hanya mendukung file PDF, JPG, atau PNG." });
        }
        const targetJabatanName = String(req.body?.namaJabatan || "").trim();
        const { extractTupoksiWithGemini } = require("../services/geminiOcrService");
        const items = await extractTupoksiWithGemini(req.file.buffer, req.file.mimetype, targetJabatanName);

        return res.json({
            success: true,
            sourceFileName: req.file.originalname,
            items,
            message: items.length
                ? `Berhasil membaca ${items.length} butir Tupoksi dari file. Silakan periksa sebelum menyimpan.`
                : "Tidak ditemukan butir Tupoksi yang terbaca dari file. Anda dapat menambahkannya secara manual.",
        });
    } catch (error) {
        console.error("Gagal memindai file tupoksi:", error);
        return res.status(400).json({
            message: error.message || "Gagal memindai file dokumen Tupoksi.",
        });
    }
}

async function bulkCreateTupoksi(req, res) {
    try {
        const idJabatan = Number(req.body?.idJabatan);
        const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
        if (!Number.isInteger(idJabatan) || idJabatan <= 0) {
            return res.status(400).json({ message: "Jabatan Tendik tujuan wajib dipilih." });
        }
        const cleanedItems = rawItems
            .map((item) => String(item || "").trim())
            .filter(Boolean);
        if (cleanedItems.length === 0) {
            return res.status(400).json({ message: "Minimal satu butir uraian Tupoksi wajib diisi." });
        }

        const summary = await withManagementTransaction(async (connection) => {
            const position = await jabatanModel.findById(idJabatan, connection, true);
            if (!position || position.untuk_jenis !== "tendik") {
                throw new Error("Tupoksi hanya tersedia untuk jabatan Tendik.");
            }
            if (!position.aktif) {
                throw new Error(`Jabatan "${position.nama_jabatan}" berstatus nonaktif.`);
            }

            const existingList = await tupoksiModel.findByJabatanId(idJabatan, connection);
            const existingSet = new Set(
                existingList.map((t) => String(t.uraian_tupoksi || "").trim().toLowerCase())
            );

            let inserted = 0;
            let skipped = 0;
            for (const uraian of cleanedItems) {
                const key = uraian.toLowerCase();
                if (existingSet.has(key)) {
                    skipped += 1;
                    continue;
                }
                await tupoksiModel.create({ idJabatan, uraianTupoksi: uraian }, connection);
                existingSet.add(key);
                inserted += 1;
            }

            if (inserted > 0) {
                await auditManagement(req, connection, {
                    type: "IMPORT_TUPOKSI",
                    object: "tupoksi",
                    id: idJabatan,
                    description: `Menyimpan ${inserted} butir tupoksi hasil scan/import untuk ${position.nama_jabatan} (${skipped} duplikat dilewati).`,
                    after: { idJabatan, inserted, skipped },
                });
            }

            return { inserted, skipped, errors: [] };
        });

        const parts = [];
        if (summary.inserted > 0) parts.push(`${summary.inserted} butir Tupoksi berhasil disimpan`);
        if (summary.skipped > 0) parts.push(`${summary.skipped} duplikat dilewati`);
        const message = parts.length ? `${parts.join(", ")}.` : "Seluruh butir Tupoksi sudah terdaftar sebelumnya.";

        return res.status(201).json({ success: true, message, summary });
    } catch (error) {
        console.error("Gagal menyimpan bulk tupoksi:", error);
        return res.status(400).json({ message: friendlyDatabaseError(error) || "Gagal menyimpan daftar Tupoksi." });
    }
}

module.exports = {
    listUsers,
    createUser,
    updateUser,
    resetUserPassword,
    listUnits,
    createUnit,
    updateUnit,
    setUnitActive,
    listPositions,
    createPosition,
    updatePosition,
    setPositionActive,
    createTupoksi,
    downloadTupoksiImportTemplate,
    importTupoksi,
    extractTupoksiFromFile,
    bulkCreateTupoksi,
    updateTupoksi,
    setTupoksiActive,
    eligibleSupervisors,
    checkUsername,
    listPresensi,
    getPresensiByEmployee,
    importPresensi,
    getDashboardSummary,
};
