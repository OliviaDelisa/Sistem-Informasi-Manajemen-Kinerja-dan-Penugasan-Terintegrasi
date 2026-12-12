require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });
const db = require("../config/database");

const DEFAULT_PASSWORD_HASH =
    "$2b$10$54tXygE7XRyOQqb7iy7LfeMuSEy5oUdtO0SCmuEZNvxx.3G27eXMG";

const OFFICIAL_TENDIK_POSITIONS = [
    { name: "Kepala Kantor Sekretariat", type: "tendik" },
    { name: "Kasi Administrasi dan Umum", type: "tendik" },
    { name: "Kepala Seksi Keuangan dan Aset", type: "tendik" },
    { name: "Pengadministrasi Persuratan", type: "tendik" },
    { name: "Keamanan", type: "tendik" },
    { name: "Pengelola Keuangan", type: "tendik" },
    { name: "Teknisi Laboratorium", type: "tendik" },
    { name: "Pengadministrasi Umum", type: "tendik" },
    { name: "Pengelola Informasi Akademik", type: "tendik" },
    { name: "Pengadministrasi Akademik Jurusan Sistem Informasi", type: "tendik" },
    { name: "Pengadministrasi Akademik Jurusan Sistem Komputer", type: "tendik" },
    { name: "Pengolah Data dan Informasi Departemen Informatika", type: "tendik" },
    { name: "Pengadministrasi Akademik", type: "tendik" },
    { name: "Pengadministrasi Kepegawaian", type: "tendik" },
    { name: "Staff U&K FTI Unand", type: "tendik" },
    { name: "Staff A&K FTI Unand", type: "tendik" },
];

// 19 Tenaga Kependidikan Resmi FTI Universitas Andalas
const OFFICIAL_TENDIK_ACCOUNTS = [
    {
        nama: "Eka Arianti, S.Kom., M.M.",
        role: "Kepala Kantor",
        jabatan: "Kepala Kantor Sekretariat",
        unit: "Kantor FTI",
        statusKepegawaian: "PNS",
        nip: "198002282002122001",
        email: "eka.arianti@fti.unand.ac.id",
        atasanEmail: "husnil.kamil@fti.unand.ac.id",
    },
    {
        nama: "Yuhendra, S.E., M.M.",
        role: "Kasi",
        jabatan: "Kasi Administrasi dan Umum",
        unit: "Kantor FTI",
        statusKepegawaian: "PNS",
        nip: "197606222007011001",
        email: "yuhendra@fti.unand.ac.id",
        atasanEmail: "eka.arianti@fti.unand.ac.id",
    },
    {
        nama: "Widya Astuti, SE., M.Si",
        role: "Kasi",
        jabatan: "Kepala Seksi Keuangan dan Aset",
        unit: "Kantor FTI",
        statusKepegawaian: "PNS",
        nip: "198404202010122004",
        email: "widya.astuti@fti.unand.ac.id",
        atasanEmail: "eka.arianti@fti.unand.ac.id",
    },
    {
        nama: "Afdal",
        role: "Tendik",
        jabatan: "Pengadministrasi Persuratan",
        unit: "Kantor FTI",
        statusKepegawaian: "PNS",
        nip: "196901072014091001",
        email: "afdal@fti.unand.ac.id",
        atasanEmail: "yuhendra@fti.unand.ac.id",
    },
    {
        nama: "Derison",
        role: "Tendik",
        jabatan: "Keamanan",
        unit: "Kantor FTI",
        statusKepegawaian: "Honorer",
        nip: "19850808201501161001",
        email: "derison@fti.unand.ac.id",
        atasanEmail: "yuhendra@fti.unand.ac.id",
    },
    {
        nama: "Dewi Herlina, A.Md",
        role: "Tendik",
        jabatan: "Pengelola Keuangan",
        unit: "Kantor FTI",
        statusKepegawaian: "PNS",
        nip: "197803222001122002",
        email: "dewi.herlina@fti.unand.ac.id",
        atasanEmail: "widya.astuti@fti.unand.ac.id",
    },
    {
        nama: "Diva Jannatul Makwa, A.Md.T",
        role: "Tendik",
        jabatan: "Teknisi Laboratorium",
        unit: "Kantor FTI",
        statusKepegawaian: "Pegawai Tetap Non PNS",
        nip: "210200108202405201",
        email: "diva.jannatul@fti.unand.ac.id",
        atasanEmail: "widya.astuti@fti.unand.ac.id",
    },
    {
        nama: "Erizal",
        role: "Tendik",
        jabatan: "Pengadministrasi Umum",
        unit: "Kantor FTI",
        statusKepegawaian: "PNS",
        nip: "196811012014091002",
        email: "erizal@fti.unand.ac.id",
        atasanEmail: "yuhendra@fti.unand.ac.id",
    },
    {
        nama: "Khalifatul Amin, A.Md",
        role: "Tendik",
        jabatan: "Teknisi Laboratorium",
        unit: "Kantor FTI",
        statusKepegawaian: "Pegawai Tetap Non PNS",
        nip: "2101992122024051001",
        email: "khalifatul.amin@fti.unand.ac.id",
        atasanEmail: "widya.astuti@fti.unand.ac.id",
    },
    {
        nama: "Miranda Syafitri, SE",
        role: "Tendik",
        jabatan: "Pengelola Informasi Akademik",
        unit: "Kantor FTI",
        statusKepegawaian: "Honorer",
        nip: "220199201201501201",
        email: "miranda.syafitri@fti.unand.ac.id",
        atasanEmail: "yuhendra@fti.unand.ac.id",
    },
    {
        nama: "Nindy Malisha, SE",
        role: "Tendik",
        jabatan: "Pengadministrasi Akademik Jurusan Sistem Informasi",
        unit: "Departemen Sistem Informasi",
        statusKepegawaian: "Honorer",
        nip: "220199206201501201",
        email: "nindy.malisha@fti.unand.ac.id",
        atasanEmail: "yuhendra@fti.unand.ac.id",
    },
    {
        nama: "Nur Kumala Sari, S.Kom",
        role: "Tendik",
        jabatan: "Pengadministrasi Akademik Jurusan Sistem Komputer",
        unit: "Departemen Teknik Komputer",
        statusKepegawaian: "Honorer",
        nip: "220198907201601201",
        email: "nur.kumala@fti.unand.ac.id",
        atasanEmail: "yuhendra@fti.unand.ac.id",
    },
    {
        nama: "Qadriasih Wina Putri, MM",
        role: "Tendik",
        jabatan: "Pengolah Data dan Informasi Departemen Informatika",
        unit: "Departemen Informatika",
        statusKepegawaian: "Honorer",
        nip: "220198805201601201",
        email: "qadriasih.wina@fti.unand.ac.id",
        atasanEmail: "yuhendra@fti.unand.ac.id",
    },
    {
        nama: "Resnia Vilda, A.Md",
        role: "Tendik",
        jabatan: "Pengadministrasi Akademik",
        unit: "Kantor FTI",
        statusKepegawaian: "Honorer",
        nip: "220199307201601201",
        email: "resnia.vilda@fti.unand.ac.id",
        atasanEmail: "yuhendra@fti.unand.ac.id",
    },
    {
        nama: "Sri Madona, S.Kom",
        role: "Tendik",
        jabatan: "Pengadministrasi Kepegawaian",
        unit: "Kantor FTI",
        statusKepegawaian: "Honorer",
        nip: "220198507201006201",
        email: "sri.madona@fti.unand.ac.id",
        atasanEmail: "yuhendra@fti.unand.ac.id",
    },
    {
        nama: "Sri Wahyu Hasni, A.Md",
        role: "Tendik",
        jabatan: "Pengadministrasi Umum",
        unit: "Kantor FTI",
        statusKepegawaian: "Honorer",
        nip: "220199101201302201",
        email: "sri.wahyu@fti.unand.ac.id",
        atasanEmail: "yuhendra@fti.unand.ac.id",
    },
    {
        nama: "Yogi Pratama Fikri",
        role: "Tendik",
        jabatan: "Staff U&K FTI Unand",
        unit: "Kantor FTI",
        statusKepegawaian: "Honorer",
        nip: "220199804201912101",
        email: "yogi.pratama@fti.unand.ac.id",
        atasanEmail: "yuhendra@fti.unand.ac.id",
    },
    {
        nama: "Zaharman",
        role: "Tendik",
        jabatan: "Staff A&K FTI Unand",
        unit: "Kantor FTI",
        statusKepegawaian: "PNS",
        nip: "196810142007011002",
        email: "zaharman@fti.unand.ac.id",
        atasanEmail: "yuhendra@fti.unand.ac.id",
    },
    {
        nama: "Zufrial",
        role: "Tendik",
        jabatan: "Keamanan",
        unit: "Kantor FTI",
        statusKepegawaian: "Honorer",
        nip: "19821125201302161001",
        email: "zufrial@fti.unand.ac.id",
        atasanEmail: "yuhendra@fti.unand.ac.id",
    },
];

async function ensureColumn(connection, tableName, columnName, definitionSql) {
    const [rows] = await connection.execute(
        `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = ?
           AND COLUMN_NAME = ?
         LIMIT 1`,
        [tableName, columnName]
    );
    if (rows.length === 0) {
        await connection.execute(`ALTER TABLE \`${tableName}\` ADD COLUMN ${definitionSql}`);
    }
}

async function ensureTendikColumns(connection) {
    await ensureColumn(connection, "pengguna", "nip", "nip VARCHAR(30) NULL AFTER nidn");
    await ensureColumn(
        connection,
        "pengguna",
        "status_kepegawaian",
        "status_kepegawaian VARCHAR(50) NULL AFTER nip"
    );
}

async function ensureOfficialPositionsAndHierarchy(connection) {
    for (const pos of OFFICIAL_TENDIK_POSITIONS) {
        await connection.execute(
            "INSERT IGNORE INTO jabatan (nama_jabatan, untuk_jenis, aktif) VALUES (?, ?, TRUE)",
            [pos.name, pos.type]
        );
        await connection.execute(
            "UPDATE jabatan SET untuk_jenis = ?, aktif = TRUE WHERE nama_jabatan = ?",
            [pos.type, pos.name]
        );
    }

    const hierarchyRules = [
        ["Kepala Kantor Sekretariat", "Dekan", false],
        ["Kepala Kantor Sekretariat", "Wakil Dekan I", false],
        ["Kepala Kantor Sekretariat", "Wakil Dekan II", false],
        ["Kepala Seksi Keuangan dan Aset", "Kepala Kantor Sekretariat", false],
        ["Kepala Seksi Keuangan dan Aset", "Kepala Kantor", false],
        ["Kasi Administrasi dan Umum", "Kepala Kantor Sekretariat", false],
        ["Kasi Administrasi dan Umum", "Kepala Kantor", false],
        ["Kasi Keuangan dan Aset", "Kepala Kantor Sekretariat", false],
    ];

    const tendikPosNames = OFFICIAL_TENDIK_POSITIONS
        .map((p) => p.name)
        .filter((n) => !["Kepala Kantor Sekretariat", "Kasi Administrasi dan Umum", "Kepala Seksi Keuangan dan Aset"].includes(n));

    for (const childPos of tendikPosNames) {
        hierarchyRules.push([childPos, "Kasi Administrasi dan Umum", false]);
        hierarchyRules.push([childPos, "Kepala Seksi Keuangan dan Aset", false]);
        hierarchyRules.push([childPos, "Kasi Keuangan dan Aset", false]);
    }

    for (const [child, parent, sameUnit] of hierarchyRules) {
        await connection.execute(
            `INSERT INTO jabatan_atasan (id_jabatan, id_jabatan_atasan, wajib_unit_sama)
             SELECT child.id_jabatan, parent.id_jabatan, ?
             FROM jabatan child CROSS JOIN jabatan parent
             WHERE child.nama_jabatan = ? AND parent.nama_jabatan = ?
             ON DUPLICATE KEY UPDATE wajib_unit_sama = VALUES(wajib_unit_sama)`,
            [sameUnit, child, parent]
        );
    }
}

async function migrateLegacyRikiBasra(connection) {
    const [[riki]] = await connection.execute(
        "SELECT id_pengguna FROM pengguna WHERE username = 'riki.basra@fti.unand.ac.id' LIMIT 1"
    );
    if (!riki) return { status: "not_found" };

    const [[widya]] = await connection.execute(
        "SELECT id_pengguna FROM pengguna WHERE username = 'widya.astuti@fti.unand.ac.id' LIMIT 1"
    );
    if (!widya) return { status: "skipped_no_replacement" };

    const oldId = riki.id_pengguna;
    const newId = widya.id_pengguna;

    // Alihkan seluruh relasi atasan & transaksi dari Riki Basra ke Widya Astuti secara aman
    const fkUpdates = [
        ["pengguna", "id_atasan"],
        ["penugasan", "id_pemberi"],
        ["penugasan", "id_penerima"],
        ["delegasi_penugasan", "id_pemberi_delegasi"],
        ["delegasi_penugasan", "id_penerima_delegasi"],
        ["respons_penugasan", "id_penerima"],
        ["riwayat_penugasan", "id_pengguna"],
        ["notifikasi", "id_penerima"],
        ["notifikasi", "id_pengirim"],
        ["logbook", "id_pengguna"],
        ["logbook", "id_peninjau_aktif"],
        ["validasi_logbook", "id_validator"],
        ["review_logbook", "id_reviewer"],
        ["kepanitiaan", "id_pembuat"],
        ["kepanitiaan", "id_penutup"],
        ["pengajuan_sk_kepanitiaan", "submitted_by"],
        ["presensi", "id_pengguna"],
        ["impor_presensi", "id_pengunggah"],
        ["audit_trail", "id_pengguna"],
    ];

    for (const [table, col] of fkUpdates) {
        try {
            await connection.execute(
                `UPDATE \`${table}\` SET \`${col}\` = ? WHERE \`${col}\` = ?`,
                [newId, oldId]
            );
        } catch {
            // Abaikan jika tabel/kolom opsional tidak ada
        }
    }

    // Khusus anggota_kepanitiaan (bisa ada unique constraint id_kepanitiaan + id_pengguna)
    try {
        await connection.execute(
            `UPDATE IGNORE anggota_kepanitiaan SET id_pengguna = ? WHERE id_pengguna = ?`,
            [newId, oldId]
        );
        await connection.execute(
            `DELETE FROM anggota_kepanitiaan WHERE id_pengguna = ?`,
            [oldId]
        );
    } catch {
        // Abaikan jika tabel tidak ada
    }

    try {
        await connection.execute("DELETE FROM pengguna WHERE id_pengguna = ?", [oldId]);
        return { status: "migrated_and_deleted", oldId, newId };
    } catch {
        await connection.execute(
            "UPDATE pengguna SET status_akun = 'nonaktif', id_atasan = NULL WHERE id_pengguna = ?",
            [oldId]
        );
        return { status: "migrated_and_deactivated", oldId, newId };
    }
}

async function cleanupKasiUmumPosition(connection) {
    const [[oldPos]] = await connection.execute(
        "SELECT id_jabatan FROM jabatan WHERE nama_jabatan = 'Kasi Umum' LIMIT 1"
    );
    if (!oldPos) return { status: "not_found" };

    const [[targetPos]] = await connection.execute(
        "SELECT id_jabatan FROM jabatan WHERE nama_jabatan = 'Kasi Administrasi dan Umum' LIMIT 1"
    );
    if (!targetPos) return { status: "skipped_no_target" };

    const oldId = oldPos.id_jabatan;
    const newId = targetPos.id_jabatan;

    await connection.execute("UPDATE pengguna SET id_jabatan = ? WHERE id_jabatan = ?", [newId, oldId]);
    await connection.execute("UPDATE tupoksi SET id_jabatan = ? WHERE id_jabatan = ?", [newId, oldId]);
    await connection.execute("UPDATE IGNORE jabatan_atasan SET id_jabatan = ? WHERE id_jabatan = ?", [newId, oldId]);
    await connection.execute("UPDATE IGNORE jabatan_atasan SET id_jabatan_atasan = ? WHERE id_jabatan_atasan = ?", [newId, oldId]);
    await connection.execute("DELETE FROM jabatan_atasan WHERE id_jabatan = ? OR id_jabatan_atasan = ?", [oldId, oldId]);

    try {
        await connection.execute("DELETE FROM jabatan WHERE id_jabatan = ?", [oldId]);
        return { status: "remapped_and_deleted", oldId, newId };
    } catch {
        await connection.execute("UPDATE jabatan SET aktif = FALSE WHERE id_jabatan = ?", [oldId]);
        return { status: "remapped_and_deactivated", oldId, newId };
    }
}

async function syncOfficialTendik(connection, { passwordHash = DEFAULT_PASSWORD_HASH } = {}) {
    await ensureTendikColumns(connection);
    await ensureOfficialPositionsAndHierarchy(connection);

    // 1. Upsert 19 Tendik resmi FTI Unand (tanpa menyentuh Pimpinan & Superadmin)
    for (const item of OFFICIAL_TENDIK_ACCOUNTS) {
        const [[unitRow]] = await connection.execute(
            "SELECT id_unit FROM unit_kerja WHERE nama_unit = ? LIMIT 1",
            [item.unit]
        );
        const [[jabatanRow]] = await connection.execute(
            "SELECT id_jabatan FROM jabatan WHERE nama_jabatan = ? LIMIT 1",
            [item.jabatan]
        );
        const [[roleRow]] = await connection.execute(
            "SELECT id_role FROM `role` WHERE nama_role = ? LIMIT 1",
            [item.role]
        );
        if (!unitRow || !jabatanRow || !roleRow) {
            throw new Error(
                `Master data tidak lengkap untuk ${item.email}: unit=${item.unit}, jabatan=${item.jabatan}, role=${item.role}`
            );
        }

        const [[existing]] = await connection.execute(
            "SELECT id_pengguna FROM pengguna WHERE username = ? OR (nip IS NOT NULL AND nip = ?) LIMIT 1",
            [item.email, item.nip]
        );

        if (existing) {
            await connection.execute(
                `UPDATE pengguna
                 SET nama = ?,
                     jenis_pengguna = 'tendik',
                     nidn = NULL,
                     nip = ?,
                     status_kepegawaian = ?,
                     username = ?,
                     status_akun = 'aktif',
                     id_unit = ?,
                     id_jabatan = ?,
                     id_role = ?
                 WHERE id_pengguna = ?`,
                [
                    item.nama,
                    item.nip,
                    item.statusKepegawaian,
                    item.email,
                    unitRow.id_unit,
                    jabatanRow.id_jabatan,
                    roleRow.id_role,
                    existing.id_pengguna,
                ]
            );
        } else {
            await connection.execute(
                `INSERT INTO pengguna
                    (nama, jenis_pengguna, nidn, nip, status_kepegawaian, username, password_hash, wajib_ganti_password, status_akun, id_unit, id_jabatan, id_role)
                 VALUES (?, 'tendik', NULL, ?, ?, ?, ?, FALSE, 'aktif', ?, ?, ?)`,
                [
                    item.nama,
                    item.nip,
                    item.statusKepegawaian,
                    item.email,
                    passwordHash,
                    unitRow.id_unit,
                    jabatanRow.id_jabatan,
                    roleRow.id_role,
                ]
            );
        }
    }

    // 2. Perbarui relasi id_atasan 1-level-down untuk seluruh 19 Tendik
    for (const item of OFFICIAL_TENDIK_ACCOUNTS) {
        if (!item.atasanEmail) continue;
        const [[sup]] = await connection.execute(
            "SELECT id_pengguna FROM pengguna WHERE username = ? AND status_akun = 'aktif' LIMIT 1",
            [item.atasanEmail]
        );
        if (sup) {
            await connection.execute(
                "UPDATE pengguna SET id_atasan = ? WHERE username = ?",
                [sup.id_pengguna, item.email]
            );
        }
    }

    // 3. Tangani akun lama Riki Basra secara aman (migrasi FK ke Widya Astuti lalu hapus/nonaktifkan)
    const rikiResult = await migrateLegacyRikiBasra(connection);

    // 4. Hapus jabatan lama "Kasi Umum" dan alihkan seluruh referensi FK ke "Kasi Administrasi dan Umum" (FR-02 Tahap 7A)
    const kasiUmumResult = await cleanupKasiUmumPosition(connection);

    return { syncedCount: OFFICIAL_TENDIK_ACCOUNTS.length, rikiResult, kasiUmumResult };
}

if (require.main === module) {
    (async () => {
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const result = await syncOfficialTendik(connection);
            await connection.commit();
            console.log("Sinkronisasi 19 Tendik Resmi FTI Unand selesai:", JSON.stringify(result));

            const [activeUsers] = await connection.execute(
                `SELECT p.id_pengguna, p.nama, p.username, r.nama_role, j.nama_jabatan, u.nama_unit,
                        p.status_kepegawaian, p.nip, atasan.nama AS nama_atasan
                 FROM pengguna p
                 INNER JOIN \`role\` r ON r.id_role = p.id_role
                 INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
                 INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
                 LEFT JOIN pengguna atasan ON atasan.id_pengguna = p.id_atasan
                 WHERE p.status_akun = 'aktif'
                 ORDER BY FIELD(r.nama_role, 'Superadmin', 'Dekan / Wakil Dekan', 'Kepala Kantor', 'Kasi', 'Tendik', 'Dosen'), p.nama ASC`
            );
            console.table(activeUsers);
            process.exit(0);
        } catch (err) {
            await connection.rollback();
            console.error("Gagal sinkronisasi Tendik FTI:", err.message);
            process.exit(1);
        } finally {
            connection.release();
        }
    })();
}

module.exports = {
    DEFAULT_PASSWORD_HASH,
    OFFICIAL_TENDIK_POSITIONS,
    OFFICIAL_TENDIK_ACCOUNTS,
    ensureTendikColumns,
    ensureOfficialPositionsAndHierarchy,
    syncOfficialTendik,
};
