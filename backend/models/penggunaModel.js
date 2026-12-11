const db = require("../config/database");
const { catatAudit } = require("../services/auditService");

async function findByUsername(username) {
    const [rows] = await db.execute(
        `SELECT
            p.id_pengguna, p.nama, p.username, p.password_hash, p.jenis_pengguna,
            p.status_akun, p.gagal_login, p.terkunci_sampai,
            (p.terkunci_sampai IS NOT NULL AND p.terkunci_sampai > NOW()) AS akun_terkunci,
            GREATEST(1, CEIL(TIMESTAMPDIFF(SECOND, NOW(), p.terkunci_sampai) / 60)) AS sisa_menit_terkunci,
            p.wajib_ganti_password,
            p.id_unit, p.id_jabatan, r.id_role, r.nama_role,
            u.nama_unit, j.nama_jabatan
         FROM pengguna p
         INNER JOIN \`role\` r ON r.id_role = p.id_role
         INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
         INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         WHERE p.username = ?
         LIMIT 1`,
        [username],
    );
    return rows[0] || null;
}

async function findById(id, connection = db, lock = false) {
    const [rows] = await connection.execute(
        `SELECT id_pengguna, nama, jenis_pengguna, nidn, username,
                id_unit, id_jabatan, id_atasan, id_role, status_akun,
                gagal_login, terkunci_sampai, wajib_ganti_password
         FROM pengguna WHERE id_pengguna = ?${lock ? " FOR UPDATE" : ""}`,
        [id],
    );
    return rows[0] || null;
}

async function findAuthById(id) {
    const [rows] = await db.execute(
        `SELECT id_pengguna, password_hash, status_akun, wajib_ganti_password
         FROM pengguna WHERE id_pengguna = ?`,
        [id],
    );
    return rows[0] || null;
}

async function findAll() {
    const [rows] = await db.execute(
        `SELECT p.id_pengguna, p.nama, p.jenis_pengguna, p.nidn, p.username,
                p.id_unit, p.id_jabatan, p.id_atasan, p.id_role, p.status_akun,
                p.gagal_login, p.terkunci_sampai, r.nama_role,
                p.wajib_ganti_password, u.nama_unit, j.nama_jabatan,
                supervisor.nama AS nama_atasan, supervisorJob.nama_jabatan AS jabatan_atasan,
                (SELECT COUNT(*) FROM pengguna subordinate
                 WHERE subordinate.id_atasan = p.id_pengguna
                   AND subordinate.status_akun = 'aktif') AS bawahan_aktif
         FROM pengguna p
         INNER JOIN \`role\` r ON r.id_role = p.id_role
         INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
         INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         LEFT JOIN pengguna supervisor ON supervisor.id_pengguna = p.id_atasan
         LEFT JOIN jabatan supervisorJob ON supervisorJob.id_jabatan = supervisor.id_jabatan
         ORDER BY p.nama`,
    );
    return rows;
}

function normalizedUsername(username) {
    return typeof username === "string" ? username.trim().toLowerCase() : "";
}

function validateData(data) {
    if (!data || typeof data.nama !== "string" || !data.nama.trim()) {
        throw new Error("Nama pengguna wajib diisi.");
    }
    if (!["dosen", "tendik"].includes(data.jenisPengguna)) {
        throw new Error("Jenis pengguna harus dosen atau tendik.");
    }
    if (data.jenisPengguna === "dosen" && (!data.nidn || !/^\d{1,10}$/.test(data.nidn))) {
        throw new Error("NIDN wajib berupa angka maksimal 10 digit untuk dosen.");
    }
    if (data.jenisPengguna === "tendik" && data.nidn) {
        throw new Error("NIDN hanya boleh diisi untuk dosen.");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedUsername(data.username))) {
        throw new Error("Username harus berupa alamat email yang valid.");
    }
    if (data.statusAkun && !["aktif", "nonaktif"].includes(data.statusAkun)) {
        throw new Error("Status akun harus aktif atau nonaktif.");
    }
}

async function create(data, connection = db) {
    validateData(data);
    const [result] = await connection.execute(
        `INSERT INTO pengguna
            (nama, jenis_pengguna, nidn, username, password_hash,
             status_akun, wajib_ganti_password, id_unit, id_jabatan, id_atasan, id_role)
         VALUES (?, ?, ?, ?, ?, ?, TRUE, ?, ?, ?, ?)`,
        [
            data.nama.trim(), data.jenisPengguna, data.nidn || null,
            normalizedUsername(data.username), data.passwordHash,
            "aktif", data.idUnit, data.idJabatan,
            data.idAtasan || null, data.idRole,
        ],
    );
    return findById(result.insertId, connection);
}

async function updateById(id, data, connection = db) {
    const current = await findById(id, connection);
    if (!current) return null;

    const next = {
        nama: data.nama === undefined ? current.nama : data.nama.trim(),
        jenisPengguna: data.jenisPengguna || current.jenis_pengguna,
        username: data.username === undefined ? current.username : normalizedUsername(data.username),
        nidn: data.nidn === undefined ? current.nidn : data.nidn || null,
        idUnit: data.idUnit || current.id_unit,
        idJabatan: data.idJabatan || current.id_jabatan,
        idAtasan: data.idAtasan === undefined ? current.id_atasan : data.idAtasan || null,
        idRole: data.idRole || current.id_role,
        statusAkun: data.statusAkun || current.status_akun,
    };
    validateData(next);
    if (Number(next.idAtasan) === Number(id)) {
        throw new Error("Pengguna tidak dapat menjadi atasannya sendiri.");
    }

    await connection.execute(
        `UPDATE pengguna
         SET nama = ?, jenis_pengguna = ?, nidn = ?, username = ?,
             id_unit = ?, id_jabatan = ?, id_atasan = ?, id_role = ?, status_akun = ?
         WHERE id_pengguna = ?`,
        [
            next.nama, next.jenisPengguna, next.nidn || null, next.username,
            next.idUnit, next.idJabatan, next.idAtasan, next.idRole, next.statusAkun, id,
        ],
    );
    if (data.passwordHash) {
        await connection.execute(
            "UPDATE pengguna SET password_hash = ?, wajib_ganti_password = TRUE, gagal_login = 0, terkunci_sampai = NULL WHERE id_pengguna = ?",
            [data.passwordHash, id],
        );
    }
    return findById(id, connection);
}

async function updatePassword(id, passwordHash, connection = db) {
    const [result] = await connection.execute(
        `UPDATE pengguna SET password_hash = ?, wajib_ganti_password = TRUE, gagal_login = 0, terkunci_sampai = NULL
         WHERE id_pengguna = ?`,
        [passwordHash, id],
    );
    return result.affectedRows ? findById(id, connection) : null;
}

async function recordLoginFailure(id) {
    await db.execute(
        `UPDATE pengguna
         SET gagal_login = 0, terkunci_sampai = NULL
         WHERE id_pengguna = ? AND terkunci_sampai IS NOT NULL AND terkunci_sampai <= NOW()`,
        [id],
    );
    await db.execute(
        `UPDATE pengguna
         SET terkunci_sampai = CASE
                 WHEN gagal_login + 1 >= 5 THEN DATE_ADD(NOW(), INTERVAL 15 MINUTE)
                 ELSE terkunci_sampai
             END,
             gagal_login = LEAST(gagal_login + 1, 5)
         WHERE id_pengguna = ? AND status_akun = 'aktif'
           AND (terkunci_sampai IS NULL OR terkunci_sampai <= NOW())`,
        [id],
    );
    const [rows] = await db.execute(
        `SELECT
            gagal_login,
            terkunci_sampai,
            (terkunci_sampai IS NOT NULL AND terkunci_sampai > NOW()) AS akun_terkunci,
            GREATEST(1, CEIL(TIMESTAMPDIFF(SECOND, NOW(), terkunci_sampai) / 60)) AS sisa_menit_terkunci
         FROM pengguna
         WHERE id_pengguna = ?
         LIMIT 1`,
        [id],
    );
    const row = rows[0] || {};
    return {
        gagalLogin: Number(row.gagal_login || 0),
        terkunci: Boolean(row.akun_terkunci),
        sisaMenit: row.akun_terkunci ? Math.max(1, Number(row.sisa_menit_terkunci) || 15) : 0,
    };
}

async function clearLoginFailures(id) {
    await db.execute(
        "UPDATE pengguna SET gagal_login = 0, terkunci_sampai = NULL WHERE id_pengguna = ?",
        [id],
    );
}

async function isUsernameAvailable(username, excludeUserId) {
    const [rows] = await db.execute(
        `SELECT id_pengguna FROM pengguna
         WHERE username = ? AND (? IS NULL OR id_pengguna <> ?) LIMIT 1`,
        [normalizedUsername(username), excludeUserId || null, excludeUserId || null],
    );
    return rows.length === 0;
}

async function updateOwnPassword(id, passwordHash) {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [result] = await connection.execute(
            `UPDATE pengguna
             SET password_hash = ?, wajib_ganti_password = FALSE,
                 gagal_login = 0, terkunci_sampai = NULL
             WHERE id_pengguna = ? AND status_akun = 'aktif'`,
            [passwordHash, id],
        );
        if (result.affectedRows) {
            await catatAudit({
                id_pengguna: id, jenis_aktivitas: "GANTI_PASSWORD", objek_diubah: "pengguna", id_objek: id,
                data_sesudah: { password_diubah: true },
                keterangan: "Pengguna mengganti password akunnya.",
            }, connection);
        }
        await connection.commit();
        return result.affectedRows > 0;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

module.exports = {
    findByUsername,
    findById,
    findAuthById,
    findAll,
    create,
    updateById,
    updatePassword,
    recordLoginFailure,
    clearLoginFailures,
    isUsernameAvailable,
    updateOwnPassword,
    validateData,
};
