require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });
const db = require("../config/database");

const DEFAULT_PASSWORD_HASH =
    "$2b$10$54tXygE7XRyOQqb7iy7LfeMuSEy5oUdtO0SCmuEZNvxx.3G27eXMG";

const OFFICIAL_TENDIK_POSITIONS = [
    { name: "Kepala Kantor Sekretariat", type: "tendik" },
    { name: "Kasi Administrasi dan Umum", type: "tendik" },
    { name: "Kasi Keuangan dan Aset", type: "tendik" },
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
        jabatan: "Kasi Keuangan dan Aset",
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
        ["Kasi Administrasi dan Umum", "Kepala Kantor Sekretariat", false],
        ["Kasi Administrasi dan Umum", "Kepala Kantor", false],
        ["Kasi Keuangan dan Aset", "Kepala Kantor Sekretariat", false],
        ["Kasi Keuangan dan Aset", "Kepala Kantor", false],
    ];

    const tendikPosNames = OFFICIAL_TENDIK_POSITIONS
        .map((p) => p.name)
        .filter((n) => !["Kepala Kantor Sekretariat", "Kasi Administrasi dan Umum", "Kasi Keuangan dan Aset"].includes(n));

    // Petakan setiap jabatan Tendik resmi ke Kasi atasan utamanya sesuai struktur FTI aktual
    // (hindari mendaftarkan kedua Kasi sekaligus pada jabatan yang hanya berada di bawah 1 Kasi agar auto-fill atasan tidak ambigu)
    const primaryKasiByPosition = new Map();
    for (const acc of OFFICIAL_TENDIK_ACCOUNTS) {
        if (acc.role !== "Tendik") continue;
        const kasiName =
            acc.atasanEmail === "widya.astuti@fti.unand.ac.id"
                ? "Kasi Keuangan dan Aset"
                : "Kasi Administrasi dan Umum";
        if (!primaryKasiByPosition.has(acc.jabatan)) {
            primaryKasiByPosition.set(acc.jabatan, new Set());
        }
        primaryKasiByPosition.get(acc.jabatan).add(kasiName);
    }

    for (const childPos of tendikPosNames) {
        const kasis = primaryKasiByPosition.get(childPos);
        if (kasis && kasis.size > 0) {
            for (const kasiName of kasis) {
                hierarchyRules.push([childPos, kasiName, false]);
            }
        } else {
            hierarchyRules.push([childPos, "Kasi Administrasi dan Umum", false]);
        }
    }

    for (const [child, parent, sameUnit] of hierarchyRules) {
        await connection.execute(
            `INSERT INTO jabatan_atasan (id_jabatan, id_jabatan_atasan, wajib_unit_sama)
             SELECT child.id_jabatan, parent.id_jabatan, ?
             FROM jabatan child CROSS JOIN jabatan parent
             WHERE child.nama_jabatan = ? AND parent.nama_jabatan = ?
               AND child.aktif = TRUE AND parent.aktif = TRUE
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

async function isSupervisorAllowed(connection, childJobId, childUnitId, parentJobId, parentUnitId) {
    if (!childJobId || !parentJobId) return false;
    const [[rule]] = await connection.execute(
        `SELECT wajib_unit_sama
         FROM jabatan_atasan
         WHERE id_jabatan = ? AND id_jabatan_atasan = ?
         LIMIT 1`,
        [childJobId, parentJobId]
    );
    if (!rule) return false;
    if (Boolean(rule.wajib_unit_sama) && Number(childUnitId) !== Number(parentUnitId)) {
        return false;
    }
    return true;
}

async function mergeDuplicatePosition(connection, oldName, canonicalName) {
    const [[oldPos]] = await connection.execute(
        "SELECT id_jabatan, untuk_jenis FROM jabatan WHERE nama_jabatan = ? LIMIT 1",
        [oldName]
    );
    if (!oldPos) return { status: "not_found", oldName };

    const [[targetPos]] = await connection.execute(
        "SELECT id_jabatan, untuk_jenis FROM jabatan WHERE nama_jabatan = ? LIMIT 1",
        [canonicalName]
    );
    if (!targetPos || Number(oldPos.id_jabatan) === Number(targetPos.id_jabatan)) {
        return { status: "skipped", oldName, canonicalName };
    }

    const oldId = Number(oldPos.id_jabatan);
    const newId = Number(targetPos.id_jabatan);

    // Pastikan jabatan kanonis aktif sebelum menyalin aturan hierarki
    await connection.execute("UPDATE jabatan SET aktif = TRUE WHERE id_jabatan = ?", [newId]);

    // 1. Salin aturan jabatan_atasan terlebih dahulu (sebelum memindahkan pengguna agar trigger trg_pengguna_bu lolos)
    await connection.execute(
        `INSERT IGNORE INTO jabatan_atasan (id_jabatan, id_jabatan_atasan, wajib_unit_sama)
         SELECT ?, ja.id_jabatan_atasan, ja.wajib_unit_sama
         FROM jabatan_atasan ja
         INNER JOIN jabatan parent ON parent.id_jabatan = ja.id_jabatan_atasan AND parent.aktif = TRUE
         WHERE ja.id_jabatan = ? AND ja.id_jabatan_atasan <> ?`,
        [newId, oldId, newId]
    );
    await connection.execute(
        `INSERT IGNORE INTO jabatan_atasan (id_jabatan, id_jabatan_atasan, wajib_unit_sama)
         SELECT ja.id_jabatan, ?, ja.wajib_unit_sama
         FROM jabatan_atasan ja
         INNER JOIN jabatan child ON child.id_jabatan = ja.id_jabatan AND child.aktif = TRUE
         WHERE ja.id_jabatan_atasan = ? AND ja.id_jabatan <> ?`,
        [newId, oldId, newId]
    );

    // 2. Putuskan id_atasan yang tidak cocok dengan aturan jabatan kanonis agar trigger pengguna tidak menolak pemindahan
    await connection.execute(
        `UPDATE pengguna child
         LEFT JOIN pengguna parent ON parent.id_pengguna = child.id_atasan
         LEFT JOIN jabatan_atasan allowed
           ON allowed.id_jabatan = ?
          AND allowed.id_jabatan_atasan = parent.id_jabatan
         SET child.id_atasan = NULL
         WHERE child.id_jabatan = ?
           AND child.id_atasan IS NOT NULL
           AND (parent.id_pengguna IS NULL OR parent.status_akun <> 'aktif'
                OR allowed.id_jabatan IS NULL
                OR (allowed.wajib_unit_sama = TRUE AND child.id_unit <> parent.id_unit))`,
        [newId, oldId]
    );
    await connection.execute(
        `UPDATE pengguna sub
         INNER JOIN pengguna sup ON sup.id_pengguna = sub.id_atasan
         LEFT JOIN jabatan_atasan allowed
           ON allowed.id_jabatan = sub.id_jabatan
          AND allowed.id_jabatan_atasan = ?
         SET sub.id_atasan = NULL
         WHERE sup.id_jabatan = ?
           AND (allowed.id_jabatan IS NULL
                OR (allowed.wajib_unit_sama = TRUE AND sub.id_unit <> sup.id_unit))`,
        [newId, oldId]
    );

    // 3. Pindahkan seluruh pengguna ke jabatan kanonis
    await connection.execute(
        "UPDATE pengguna SET id_jabatan = ?, jenis_pengguna = ? WHERE id_jabatan = ?",
        [newId, targetPos.untuk_jenis, oldId]
    );

    // 4. Pindahkan tupoksi secara aman (hindari duplikat uraian di jabatan tujuan)
    const [targetTupoksi] = await connection.execute(
        "SELECT id_tupoksi, uraian_tupoksi FROM tupoksi WHERE id_jabatan = ?",
        [newId]
    );
    const existingUraianMap = new Map(
        targetTupoksi.map((t) => [String(t.uraian_tupoksi || "").trim().toLowerCase(), t.id_tupoksi])
    );
    const [oldTupoksi] = await connection.execute(
        "SELECT id_tupoksi, uraian_tupoksi FROM tupoksi WHERE id_jabatan = ?",
        [oldId]
    );
    for (const item of oldTupoksi) {
        const key = String(item.uraian_tupoksi || "").trim().toLowerCase();
        const duplicateTargetId = existingUraianMap.get(key);
        if (duplicateTargetId) {
            await connection.execute(
                "UPDATE logbook SET id_tupoksi = ? WHERE id_tupoksi = ?",
                [duplicateTargetId, item.id_tupoksi]
            );
            await connection.execute("DELETE FROM tupoksi WHERE id_tupoksi = ?", [item.id_tupoksi]);
        } else {
            await connection.execute("UPDATE tupoksi SET id_jabatan = ? WHERE id_tupoksi = ?", [newId, item.id_tupoksi]);
            existingUraianMap.set(key, item.id_tupoksi);
        }
    }

    // 5. Bersihkan aturan jabatan_atasan lama lalu hapus jabatan duplikat
    await connection.execute(
        "DELETE FROM jabatan_atasan WHERE id_jabatan = ? OR id_jabatan_atasan = ?",
        [oldId, oldId]
    );

    try {
        await connection.execute("DELETE FROM jabatan WHERE id_jabatan = ?", [oldId]);
        return { status: "remapped_and_deleted", oldName, canonicalName, oldId, newId };
    } catch {
        await connection.execute("UPDATE jabatan SET aktif = FALSE WHERE id_jabatan = ?", [oldId]);
        return { status: "remapped_and_deactivated", oldName, canonicalName, oldId, newId };
    }
}

async function syncOfficialTendik(connection, { passwordHash = DEFAULT_PASSWORD_HASH } = {}) {
    await ensureTendikColumns(connection);
    await ensureOfficialPositionsAndHierarchy(connection);

    // Gabungkan & hapus jabatan duplikat Kasi/Seksi/Kepala Seksi sebelum menyinkronkan akun
    const mergedKepalaSeksi = await mergeDuplicatePosition(
        connection,
        "Kepala Seksi Keuangan dan Aset",
        "Kasi Keuangan dan Aset"
    );
    const mergedSeksiAdm = await mergeDuplicatePosition(
        connection,
        "Seksi Administrasi dan Umum",
        "Kasi Administrasi dan Umum"
    );
    const mergedKasiUmum = await mergeDuplicatePosition(
        connection,
        "Kasi Umum",
        "Kasi Administrasi dan Umum"
    );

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
            "SELECT id_pengguna, id_atasan FROM pengguna WHERE username = ? OR (nip IS NOT NULL AND nip = ?) LIMIT 1",
            [item.email, item.nip]
        );

        if (existing) {
            let keepSupervisor = Boolean(existing.id_atasan);
            if (existing.id_atasan) {
                const [[currentSup]] = await connection.execute(
                    "SELECT id_pengguna, id_jabatan, id_unit, status_akun FROM pengguna WHERE id_pengguna = ? LIMIT 1",
                    [existing.id_atasan]
                );
                keepSupervisor = Boolean(
                    currentSup &&
                    currentSup.status_akun === "aktif" &&
                    Number(currentSup.id_pengguna) !== Number(existing.id_pengguna) &&
                    (await isSupervisorAllowed(
                        connection,
                        jabatanRow.id_jabatan,
                        unitRow.id_unit,
                        currentSup.id_jabatan,
                        currentSup.id_unit
                    ))
                );
            }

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
                     id_role = ?${keepSupervisor ? "" : ", id_atasan = NULL"}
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

    // 2. Perbarui relasi id_atasan 1-level-down untuk seluruh 19 Tendik (cek hierarki agar tidak melanggar trigger)
    for (const item of OFFICIAL_TENDIK_ACCOUNTS) {
        if (!item.atasanEmail) continue;
        const [[child]] = await connection.execute(
            "SELECT id_pengguna, id_jabatan, id_unit FROM pengguna WHERE username = ? LIMIT 1",
            [item.email]
        );
        const [[sup]] = await connection.execute(
            "SELECT id_pengguna, id_jabatan, id_unit FROM pengguna WHERE username = ? AND status_akun = 'aktif' LIMIT 1",
            [item.atasanEmail]
        );
        if (!child || !sup || Number(child.id_pengguna) === Number(sup.id_pengguna)) continue;

        const allowed = await isSupervisorAllowed(
            connection,
            child.id_jabatan,
            child.id_unit,
            sup.id_jabatan,
            sup.id_unit
        );
        if (!allowed) {
            console.warn(
                `[syncOfficialTendik] Lewati id_atasan untuk ${item.email} -> ${item.atasanEmail}: aturan jabatan_atasan tidak cocok.`
            );
            continue;
        }
        await connection.execute(
            "UPDATE pengguna SET id_atasan = ? WHERE id_pengguna = ?",
            [sup.id_pengguna, child.id_pengguna]
        );
    }

    // 3. Tangani akun lama Riki Basra secara aman (migrasi FK ke Widya Astuti lalu hapus/nonaktifkan)
    const rikiResult = await migrateLegacyRikiBasra(connection);

    return {
        syncedCount: OFFICIAL_TENDIK_ACCOUNTS.length,
        rikiResult,
        mergedDuplicates: [mergedKepalaSeksi, mergedSeksiAdm, mergedKasiUmum],
    };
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
