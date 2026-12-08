const defaultPasswordHash = "$2b$10$54tXygE7XRyOQqb7iy7LfeMuSEy5oUdtO0SCmuEZNvxx.3G27eXMG";
const units = [
    { name: "Fakultas Teknologi Informasi", parent: null },
    { name: "Kantor FTI", parent: "Fakultas Teknologi Informasi" },
    { name: "Departemen Sistem Informasi", parent: "Fakultas Teknologi Informasi" },
    { name: "Departemen Teknik Komputer", parent: "Fakultas Teknologi Informasi" },
    { name: "Departemen Informatika", parent: "Fakultas Teknologi Informasi" },
];
const roles = ["Superadmin", "Dekan / Wakil Dekan", "Kepala Kantor", "Kasi", "Dosen", "Tendik"];
const positions = [
    { name: "Dekan", type: "dosen" },
    { name: "Wakil Dekan I", type: "dosen" },
    { name: "Wakil Dekan II", type: "dosen" },
    { name: "Kepala Departemen", type: "dosen" },
    { name: "Dosen", type: "dosen" },
    { name: "Kepala Kantor", type: "tendik" },
    { name: "Kasi Keuangan dan Aset", type: "tendik" },
    { name: "Kasi Administrasi dan Umum", type: "tendik" },
    { name: "Staf Keuangan dan Aset", type: "tendik" },
    { name: "Staf Administrasi dan Umum", type: "tendik" },
    { name: "Staf SDM", type: "tendik" },
];
const positionAliases = [
    ["Superadmin", "Staf SDM"],
    ["Kasi", "Kasi Keuangan dan Aset"],
    ["Tendik", "Staf Keuangan dan Aset"],
];

async function findUnit(connection, name) {
    const [rows] = await connection.execute(
        "SELECT id_unit FROM unit_kerja WHERE nama_unit = ? LIMIT 1",
        [name],
    );
    return rows[0] || null;
}

async function findPosition(connection, name) {
    const [rows] = await connection.execute(
        "SELECT id_jabatan FROM jabatan WHERE nama_jabatan = ? LIMIT 1",
        [name],
    );
    return rows[0] || null;
}

async function migrateLegacyUnits(connection) {
    const oldFaculty = await findUnit(connection, "Dekanat FTI");
    const newFaculty = await findUnit(connection, "Fakultas Teknologi Informasi");
    if (oldFaculty && !newFaculty) {
        await connection.execute(
            "UPDATE unit_kerja SET nama_unit = ? WHERE id_unit = ?",
            ["Fakultas Teknologi Informasi", oldFaculty.id_unit],
        );
    } else if (oldFaculty && newFaculty && oldFaculty.id_unit !== newFaculty.id_unit) {
        await connection.execute("UPDATE pengguna SET id_unit = ? WHERE id_unit = ?", [
            newFaculty.id_unit, oldFaculty.id_unit,
        ]);
        await connection.execute(
            "UPDATE unit_kerja SET id_induk = ? WHERE id_induk = ? AND id_unit <> ?",
            [newFaculty.id_unit, oldFaculty.id_unit, newFaculty.id_unit],
        );
        await connection.execute("UPDATE unit_kerja SET id_induk = NULL WHERE id_unit = ?", [
            newFaculty.id_unit,
        ]);
        await connection.execute("DELETE FROM unit_kerja WHERE id_unit = ?", [oldFaculty.id_unit]);
    }

    for (const unit of units) {
        await connection.execute(
            "INSERT IGNORE INTO unit_kerja (nama_unit, aktif) VALUES (?, TRUE)",
            [unit.name],
        );
    }
    const unitIds = new Map();
    for (const unit of units) {
        unitIds.set(unit.name, (await findUnit(connection, unit.name)).id_unit);
    }
    for (const unit of units.filter((item) => item.parent)) {
        await connection.execute(
            `UPDATE unit_kerja SET id_induk = ?
             WHERE id_unit = ?`,
            [unitIds.get(unit.parent), unitIds.get(unit.name)],
        );
    }
    return unitIds;
}

async function migrateLegacyPositions(connection) {
    for (const position of positions) {
        await connection.execute(
            `INSERT IGNORE INTO jabatan (nama_jabatan, untuk_jenis, aktif)
             VALUES (?, ?, TRUE)`,
            [position.name, position.type],
        );
        await connection.execute(
            "UPDATE jabatan SET untuk_jenis = ? WHERE nama_jabatan = ?",
            [position.type, position.name],
        );
    }

    for (const [alias, canonical] of positionAliases) {
        const oldPosition = await findPosition(connection, alias);
        const canonicalPosition = await findPosition(connection, canonical);
        if (!oldPosition || !canonicalPosition || oldPosition.id_jabatan === canonicalPosition.id_jabatan) {
            continue;
        }
        await connection.execute("UPDATE pengguna SET id_jabatan = ? WHERE id_jabatan = ?", [
            canonicalPosition.id_jabatan, oldPosition.id_jabatan,
        ]);
        await connection.execute("UPDATE tupoksi SET id_jabatan = ? WHERE id_jabatan = ?", [
            canonicalPosition.id_jabatan, oldPosition.id_jabatan,
        ]);
        await connection.execute(
            `UPDATE IGNORE jabatan_atasan SET id_jabatan = ? WHERE id_jabatan = ?`,
            [canonicalPosition.id_jabatan, oldPosition.id_jabatan],
        );
        await connection.execute(
            `UPDATE IGNORE jabatan_atasan SET id_jabatan_atasan = ? WHERE id_jabatan_atasan = ?`,
            [canonicalPosition.id_jabatan, oldPosition.id_jabatan],
        );
        await connection.execute(
            "DELETE FROM jabatan_atasan WHERE id_jabatan = ? OR id_jabatan_atasan = ?",
            [oldPosition.id_jabatan, oldPosition.id_jabatan],
        );
        await connection.execute("DELETE FROM jabatan WHERE id_jabatan = ?", [oldPosition.id_jabatan]);
    }
}

async function seedHierarchy(connection) {
    // Hapus relasi skip-level lama (misal Kasi langsung ke Dekan/Wadek) agar mematuhi Strict 1-Level Down
    await connection.execute(
        `DELETE ja FROM jabatan_atasan ja
         INNER JOIN jabatan child ON child.id_jabatan = ja.id_jabatan
         INNER JOIN jabatan parent ON parent.id_jabatan = ja.id_jabatan_atasan
         WHERE child.nama_jabatan IN ('Kasi Keuangan dan Aset', 'Kasi Administrasi dan Umum')
           AND parent.nama_jabatan IN ('Dekan', 'Wakil Dekan I', 'Wakil Dekan II')`
    );

    const rules = [
        ["Wakil Dekan I", "Dekan", false],
        ["Wakil Dekan II", "Dekan", false],
        ["Kepala Departemen", "Dekan", false],
        ["Kepala Departemen", "Wakil Dekan I", false],
        ["Kepala Departemen", "Wakil Dekan II", false],
        ["Dosen", "Kepala Departemen", true],
        ["Dosen", "Dekan", false],
        ["Kepala Kantor", "Dekan", false],
        ["Kepala Kantor", "Wakil Dekan I", false],
        ["Kepala Kantor", "Wakil Dekan II", false],
        ["Kasi Keuangan dan Aset", "Kepala Kantor", false],
        ["Kasi Administrasi dan Umum", "Kepala Kantor", false],
        ["Staf Keuangan dan Aset", "Kasi Keuangan dan Aset", false],
        ["Staf Administrasi dan Umum", "Kasi Administrasi dan Umum", false],
    ];
    for (const [child, parent, sameUnit] of rules) {
        await connection.execute(
            `INSERT INTO jabatan_atasan (id_jabatan, id_jabatan_atasan, wajib_unit_sama)
             SELECT child.id_jabatan, parent.id_jabatan, ?
             FROM jabatan child CROSS JOIN jabatan parent
             WHERE child.nama_jabatan = ? AND parent.nama_jabatan = ?
             ON DUPLICATE KEY UPDATE wajib_unit_sama = VALUES(wajib_unit_sama)`,
            [sameUnit, child, parent],
        );
    }
}

async function assignLegacyUsers(connection, unitIds) {
    const facultyJobs = ["Dekan", "Wakil Dekan I", "Wakil Dekan II"];
    const officeJobs = [
        "Kepala Kantor", "Kasi Keuangan dan Aset", "Kasi Administrasi dan Umum",
        "Staf Keuangan dan Aset", "Staf Administrasi dan Umum", "Staf SDM",
    ];
    const facultyMarks = facultyJobs.map(() => "?").join(", ");
    const officeMarks = officeJobs.map(() => "?").join(", ");
    await connection.execute(
        `UPDATE pengguna p INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         SET p.id_unit = ? WHERE j.nama_jabatan IN (${facultyMarks})`,
        [unitIds.get("Fakultas Teknologi Informasi"), ...facultyJobs],
    );
    await connection.execute(
        `UPDATE pengguna p INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         SET p.id_unit = ?
         WHERE j.nama_jabatan IN (${officeMarks})
           AND p.id_unit NOT IN (?, ?, ?, ?)`,
        [
            unitIds.get("Kantor FTI"),
            ...officeJobs,
            unitIds.get("Kantor FTI"),
            unitIds.get("Departemen Sistem Informasi"),
            unitIds.get("Departemen Teknik Komputer"),
            unitIds.get("Departemen Informatika"),
        ],
    );
    await connection.execute(
        `UPDATE pengguna p INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         SET p.id_unit = ?
         WHERE j.nama_jabatan IN ('Kepala Departemen', 'Dosen')
           AND p.id_unit NOT IN (?, ?, ?)`,
        [
            unitIds.get("Departemen Sistem Informasi"),
            unitIds.get("Departemen Sistem Informasi"),
            unitIds.get("Departemen Teknik Komputer"),
            unitIds.get("Departemen Informatika"),
        ],
    );
    await connection.execute(
        `UPDATE pengguna p INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         SET p.jenis_pengguna = j.untuk_jenis,
             p.nidn = CASE WHEN j.untuk_jenis = 'dosen' THEN p.nidn ELSE NULL END`,
    );
}

async function repairLegacySupervisors(connection) {
    await connection.execute(
        `UPDATE pengguna child
         LEFT JOIN pengguna parent ON parent.id_pengguna = child.id_atasan
         LEFT JOIN jabatan_atasan allowed
           ON allowed.id_jabatan = child.id_jabatan
          AND allowed.id_jabatan_atasan = parent.id_jabatan
         SET child.id_atasan = NULL
         WHERE child.id_atasan IS NOT NULL
           AND (parent.id_pengguna IS NULL OR parent.status_akun <> 'aktif'
                OR allowed.id_jabatan IS NULL
                OR (allowed.wajib_unit_sama = TRUE AND child.id_unit <> parent.id_unit))`,
    );
    const [rows] = await connection.execute(
        "SELECT id_pengguna, id_atasan FROM pengguna WHERE id_atasan IS NOT NULL",
    );
    const parents = new Map(rows.map((row) => [Number(row.id_pengguna), Number(row.id_atasan)]));
    const repaired = new Set();
    for (const [userId] of parents) {
        const path = new Set();
        let current = userId;
        while (parents.has(current) && !path.has(current)) {
            path.add(current);
            current = parents.get(current);
        }
        if (path.has(current) && !repaired.has(current)) {
            await connection.execute("UPDATE pengguna SET id_atasan = NULL WHERE id_pengguna = ?", [current]);
            repaired.add(current);
        }
    }
}

async function seedDatabase(connection) {
    const unitIds = await migrateLegacyUnits(connection);
    for (const name of roles) {
        await connection.execute("INSERT IGNORE INTO `role` (nama_role) VALUES (?)", [name]);
    }
    await migrateLegacyPositions(connection);
    await seedHierarchy(connection);
    await assignLegacyUsers(connection, unitIds);
    await repairLegacySupervisors(connection);

    const legacyDummyUsernames = [
        "superadmin@unand.ac.id",
        "dekan@unand.ac.id",
        "wadek1@unand.ac.id",
        "wadek2@unand.ac.id",
        "kepalakantor@unand.ac.id",
        "kasi@unand.ac.id",
        "kasiadm@unand.ac.id",
        "dosen@unand.ac.id",
        "tendik@unand.ac.id",
        "rina.marlina@unand.ac.id",
        "dedi.kurniawan@unand.ac.id",
        "siti.rahmawati@unand.ac.id",
    ];
    const legacyMarks = legacyDummyUsernames.map(() => "?").join(", ");
    const [[legacyCheck]] = await connection.execute(
        `SELECT COUNT(*) AS cnt FROM pengguna WHERE username IN (${legacyMarks})`,
        legacyDummyUsernames,
    );
    if (Number(legacyCheck.cnt) > 0) {
        await connection.execute("DELETE FROM audit_trail");
        await connection.execute("DELETE FROM validasi_logbook");
        await connection.execute("DELETE FROM review_logbook");
        await connection.execute("DELETE FROM bukti_logbook");
        await connection.execute("DELETE FROM logbook");
        await connection.execute("DELETE FROM riwayat_penugasan");
        await connection.execute("DELETE FROM respons_penugasan");
        await connection.execute("DELETE FROM delegasi_penugasan");
        await connection.execute("UPDATE penugasan SET id_penugasan_asal = NULL");
        await connection.execute("DELETE FROM penugasan");
        await connection.execute("DELETE FROM anggota_kepanitiaan");
        await connection.execute("DELETE FROM kepanitiaan");
        await connection.execute("DELETE FROM presensi");
        await connection.execute("DELETE FROM impor_presensi");
        await connection.execute("UPDATE pengguna SET id_atasan = NULL");
        await connection.execute(
            `DELETE FROM pengguna WHERE username IN (${legacyMarks})`,
            legacyDummyUsernames,
        );
    }

    // Data Resmi Fakultas Teknologi Informasi (FTI) Universitas Andalas
    const defaultAccounts = [
        // Akun Administrator Sistem (Superadmin)
        ["Superadmin FTI", "tendik", null, "superadmin@fti.unand.ac.id", "Kantor FTI", "Staf SDM", "Superadmin", null],

        // Pimpinan (Dekanat)
        ["Dr. Eng. Lusi Susanti, S.T., M.Eng", "dosen", "0015087604", "lusi.susanti@fti.unand.ac.id", "Fakultas Teknologi Informasi", "Dekan", "Dekan / Wakil Dekan", null],
        ["Dr. Eng. Rian Ferdian, M.T.", "dosen", "0016098601", "rian.ferdian@fti.unand.ac.id", "Fakultas Teknologi Informasi", "Wakil Dekan I", "Dekan / Wakil Dekan", "lusi.susanti@fti.unand.ac.id"],
        ["Husnil Kamil, M.T.", "dosen", "0018018202", "husnil.kamil@fti.unand.ac.id", "Fakultas Teknologi Informasi", "Wakil Dekan II", "Dekan / Wakil Dekan", "lusi.susanti@fti.unand.ac.id"],

        // Pejabat Struktural (Kepala Kantor & Kasi)
        ["Eka Arianti, S.Kom", "tendik", null, "eka.arianti@fti.unand.ac.id", "Kantor FTI", "Kepala Kantor", "Kepala Kantor", "lusi.susanti@fti.unand.ac.id"],
        ["Yuhendra, S.E., M.M.", "tendik", null, "yuhendra@fti.unand.ac.id", "Kantor FTI", "Kasi Administrasi dan Umum", "Kasi", "eka.arianti@fti.unand.ac.id"],
        ["Riki Basra, A.Md", "tendik", null, "riki.basra@fti.unand.ac.id", "Kantor FTI", "Kasi Keuangan dan Aset", "Kasi", "eka.arianti@fti.unand.ac.id"],

        // Staf / Tenaga Kependidikan (Tendik) - 15 Orang
        ["Dewi Herlina, A.Md", "tendik", null, "dewi.herlina@fti.unand.ac.id", "Kantor FTI", "Staf Keuangan dan Aset", "Tendik", "riki.basra@fti.unand.ac.id"],
        ["Afdal", "tendik", null, "afdal@fti.unand.ac.id", "Kantor FTI", "Staf Administrasi dan Umum", "Tendik", "yuhendra@fti.unand.ac.id"],
        ["Erizal", "tendik", null, "erizal@fti.unand.ac.id", "Kantor FTI", "Staf Administrasi dan Umum", "Tendik", "yuhendra@fti.unand.ac.id"],
        ["Sri Madona, S.Kom", "tendik", null, "sri.madona@fti.unand.ac.id", "Kantor FTI", "Staf Administrasi dan Umum", "Tendik", "yuhendra@fti.unand.ac.id"],
        ["Sri Wahyu Hasni, A.Md", "tendik", null, "sri.wahyu@fti.unand.ac.id", "Kantor FTI", "Staf Administrasi dan Umum", "Tendik", "yuhendra@fti.unand.ac.id"],
        ["Yogi Pratama Fikri", "tendik", null, "yogi.pratama@fti.unand.ac.id", "Kantor FTI", "Staf Administrasi dan Umum", "Tendik", "yuhendra@fti.unand.ac.id"],
        ["Zaharman", "tendik", null, "zaharman@fti.unand.ac.id", "Kantor FTI", "Staf Administrasi dan Umum", "Tendik", "yuhendra@fti.unand.ac.id"],
        ["Miranda Syafitri, S.E.", "tendik", null, "miranda.syafitri@fti.unand.ac.id", "Kantor FTI", "Staf Administrasi dan Umum", "Tendik", "yuhendra@fti.unand.ac.id"],
        ["Nindy Malisha, S.E.", "tendik", null, "nindy.malisha@fti.unand.ac.id", "Departemen Sistem Informasi", "Staf Administrasi dan Umum", "Tendik", "yuhendra@fti.unand.ac.id"],
        ["Nur Kumala Sari, S.Kom", "tendik", null, "nur.kumala@fti.unand.ac.id", "Departemen Teknik Komputer", "Staf Administrasi dan Umum", "Tendik", "yuhendra@fti.unand.ac.id"],
        ["Qadriasih Wina Putri, M.M.", "tendik", null, "qadriasih.wina@fti.unand.ac.id", "Departemen Informatika", "Staf Administrasi dan Umum", "Tendik", "yuhendra@fti.unand.ac.id"],
        ["Diva Jannatul Makwa, A.Md.T", "tendik", null, "diva.jannatul@fti.unand.ac.id", "Kantor FTI", "Staf Keuangan dan Aset", "Tendik", "riki.basra@fti.unand.ac.id"],
        ["Khalifatul Amin, A.Md", "tendik", null, "khalifatul.amin@fti.unand.ac.id", "Kantor FTI", "Staf Keuangan dan Aset", "Tendik", "riki.basra@fti.unand.ac.id"],
        ["Derison", "tendik", null, "derison@fti.unand.ac.id", "Kantor FTI", "Staf Administrasi dan Umum", "Tendik", "yuhendra@fti.unand.ac.id"],
        ["Zufrial", "tendik", null, "zufrial@fti.unand.ac.id", "Kantor FTI", "Staf Administrasi dan Umum", "Tendik", "yuhendra@fti.unand.ac.id"],
    ];
    for (const [nama, jenis, nidn, email, unitName, posName, roleName] of defaultAccounts) {
        const [[rRow]] = await connection.execute("SELECT id_role FROM `role` WHERE nama_role = ?", [roleName]);
        const posRow = await findPosition(connection, posName);
        if (rRow && posRow && unitIds.get(unitName)) {
            await connection.execute(
                `INSERT INTO pengguna
                    (nama, jenis_pengguna, nidn, username, password_hash, wajib_ganti_password, status_akun, id_unit, id_jabatan, id_role)
                 VALUES (?, ?, ?, ?, ?, FALSE, 'aktif', ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                    nama = VALUES(nama),
                    jenis_pengguna = VALUES(jenis_pengguna),
                    nidn = VALUES(nidn),
                    id_unit = VALUES(id_unit),
                    id_jabatan = VALUES(id_jabatan),
                    id_role = VALUES(id_role),
                    wajib_ganti_password = FALSE,
                    status_akun = 'aktif',
                    gagal_login = 0,
                    terkunci_sampai = NULL`,
                [nama, jenis, nidn, email, defaultPasswordHash, unitIds.get(unitName), posRow.id_jabatan, rRow.id_role],
            );
        }
    }

    for (const [, , , email, , , , supervisorEmail] of defaultAccounts) {
        if (supervisorEmail) {
            const [[sup]] = await connection.execute("SELECT id_pengguna FROM pengguna WHERE username = ?", [supervisorEmail]);
            if (sup) {
                await connection.execute("UPDATE pengguna SET id_atasan = ? WHERE username = ?", [sup.id_pengguna, email]);
            }
        }
    }

    // Re-route every pending entry directly from the owner's role to its designated reviewer.
    // This also repairs entries created under the older multi-step approval flow.
    await connection.execute(
        `UPDATE logbook l
         JOIN pengguna owner ON owner.id_pengguna = l.id_pengguna
         JOIN \`role\` ownerRole ON ownerRole.id_role = owner.id_role
         LEFT JOIN pengguna directReviewer ON directReviewer.id_pengguna = owner.id_atasan
         LEFT JOIN \`role\` directReviewerRole ON directReviewerRole.id_role = directReviewer.id_role
         SET l.id_peninjau_aktif = COALESCE(
             CASE
                 WHEN directReviewer.status_akun = 'aktif'
                  AND directReviewerRole.nama_role = CASE ownerRole.nama_role
                     WHEN 'Dosen' THEN 'Kasi'
                     WHEN 'Tendik' THEN 'Kasi'
                     WHEN 'Kasi' THEN 'Kepala Kantor'
                     WHEN 'Kepala Kantor' THEN 'Dekan / Wakil Dekan'
                 END
                  AND (ownerRole.nama_role <> 'Tendik' OR directReviewer.id_unit = owner.id_unit)
                 THEN directReviewer.id_pengguna
             END,
             (
                 SELECT candidate.id_pengguna
                 FROM pengguna candidate
                 JOIN \`role\` candidateRole ON candidateRole.id_role = candidate.id_role
                 WHERE candidateRole.nama_role = CASE ownerRole.nama_role
                     WHEN 'Dosen' THEN 'Kasi'
                     WHEN 'Tendik' THEN 'Kasi'
                     WHEN 'Kasi' THEN 'Kepala Kantor'
                     WHEN 'Kepala Kantor' THEN 'Dekan / Wakil Dekan'
                 END
                   AND candidate.status_akun = 'aktif'
                   AND (ownerRole.nama_role <> 'Tendik' OR candidate.id_unit = owner.id_unit)
                 ORDER BY (candidate.id_unit = owner.id_unit) DESC, candidate.id_pengguna ASC
                 LIMIT 1
             )
         )
         WHERE l.status IN ('diajukan', 'direview')
           AND ownerRole.nama_role IN ('Dosen', 'Tendik', 'Kasi', 'Kepala Kantor')`,
    );

    // Bersihkan data contoh penugasan lama jika masih ditemukan penugasan yang melompati level (Dekan -> Wadek I/II -> Kepala Kantor -> Kasi -> Tendik)
    const [[skipLevelCheck]] = await connection.execute(
        `SELECT COUNT(*) AS cnt
         FROM penugasan pg
         INNER JOIN pengguna pemberi ON pemberi.id_pengguna = pg.id_pemberi
         INNER JOIN jabatan jp ON jp.id_jabatan = pemberi.id_jabatan
         INNER JOIN pengguna penerima ON penerima.id_pengguna = pg.id_penerima
         INNER JOIN jabatan jr ON jr.id_jabatan = penerima.id_jabatan
         WHERE (jp.nama_jabatan = 'Dekan' AND jr.nama_jabatan NOT IN ('Wakil Dekan I', 'Wakil Dekan II'))
            OR (jp.nama_jabatan IN ('Wakil Dekan I', 'Wakil Dekan II') AND jr.nama_jabatan <> 'Kepala Kantor')
            OR (jp.nama_jabatan = 'Kepala Kantor' AND jr.nama_jabatan NOT IN ('Kasi Administrasi dan Umum', 'Kasi Keuangan dan Aset'))
            OR (jp.nama_jabatan IN ('Kasi Administrasi dan Umum', 'Kasi Keuangan dan Aset') AND jr.nama_jabatan NOT IN ('Staf Administrasi dan Umum', 'Staf Keuangan dan Aset'))
            OR (jp.nama_jabatan IN ('Staf Administrasi dan Umum', 'Staf Keuangan dan Aset'))`
    );
    if (Number(skipLevelCheck.cnt) > 0) {
        await connection.execute("DELETE FROM audit_trail WHERE objek_diubah = 'PENUGASAN'");
        await connection.execute("DELETE FROM riwayat_penugasan");
        await connection.execute("DELETE FROM respons_penugasan");
        await connection.execute("DELETE FROM delegasi_penugasan");
        await connection.execute("UPDATE penugasan SET id_penugasan_asal = NULL");
        await connection.execute("DELETE FROM penugasan");
    }

    // Seed sample Penugasan, Delegasi, Respons, & Riwayat Penugasan (Strict 1-Level Down: Dekan -> Wadek -> Kepala Kantor -> Kasi -> Staff)
    const [[penCount]] = await connection.execute("SELECT COUNT(*) AS cnt FROM penugasan");
    if (Number(penCount.cnt) === 0) {
        const getUserId = async (uname) => {
            const [[u]] = await connection.execute("SELECT id_pengguna FROM pengguna WHERE username = ?", [uname]);
            return u ? u.id_pengguna : null;
        };
        const idDekan = await getUserId("lusi.susanti@fti.unand.ac.id");
        const idWadek1 = await getUserId("rian.ferdian@fti.unand.ac.id");
        const idWadek2 = await getUserId("husnil.kamil@fti.unand.ac.id");
        const idKaKantor = await getUserId("eka.arianti@fti.unand.ac.id");
        const idKasiKeu = await getUserId("riki.basra@fti.unand.ac.id");
        const idKasiAdm = await getUserId("yuhendra@fti.unand.ac.id");
        const idTendikDewi = await getUserId("dewi.herlina@fti.unand.ac.id");
        const idTendikDiva = await getUserId("diva.jannatul@fti.unand.ac.id");
        const idTendikAfdal = await getUserId("afdal@fti.unand.ac.id");
        const idTendikSriMadona = await getUserId("sri.madona@fti.unand.ac.id");

        if (idDekan && idWadek1 && idWadek2 && idKaKantor && idKasiKeu && idKasiAdm && idTendikDewi && idTendikDiva) {
            // 0. [Level 1 -> Level 2] Tugas dari Dekan (Dr. Eng. Lusi Susanti, S.T., M.Eng) ke Wakil Dekan II (Husnil Kamil, M.T.)
            const [res0] = await connection.execute(
                `INSERT INTO penugasan (id_pemberi, id_penerima, deskripsi, prioritas, tenggat, status, persen_progres, catatan_progres, tgl_penugasan)
                 VALUES (?, ?, ?, 'Tinggi', '2026-11-29', 'Dikerjakan', 65, 'Koordinasi rekapitulasi anggaran melalui Kepala Kantor sedang berjalan.', '2026-11-09')`,
                [idDekan, idWadek2, "Penyusunan Laporan Realisasi Anggaran & Evaluasi Serapan DIPA Triwulan IV FTI Unand"]
            );
            const p0 = res0.insertId;
            await connection.execute(
                `INSERT INTO respons_penugasan (id_penugasan, id_penerima, keputusan, tgl_respons)
                 VALUES (?, ?, 'Terima', '2026-11-09 10:00:00')`,
                [p0, idWadek2]
            );
            await connection.execute(
                `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                 VALUES
                 (?, ?, NULL, 'Ditugaskan', 0, 'Penugasan dibuat oleh Dekan FTI (Dr. Eng. Lusi Susanti, S.T., M.Eng) kepada Wakil Dekan II (Husnil Kamil, M.T.) [Level 1 → Level 2]', '2026-11-09 08:30:00'),
                 (?, ?, 'Ditugaskan', 'Diterima', 0, 'Penugasan diterima oleh Wakil Dekan II (Husnil Kamil, M.T.)', '2026-11-09 10:00:00'),
                 (?, ?, 'Diterima', 'Dikerjakan', 65, 'Koordinasi rekapitulasi anggaran melalui Kepala Kantor sedang berjalan.', '2026-11-12 14:20:00')`,
                [p0, idDekan, p0, idWadek2, p0, idWadek2]
            );

            // 1. [Level 2 -> Level 3] Delegasi dari Wakil Dekan II (Husnil Kamil, M.T.) ke Kepala Kantor (Eka Arianti, S.Kom)
            const [res1] = await connection.execute(
                `INSERT INTO penugasan (id_pemberi, id_penerima, id_penugasan_asal, deskripsi, prioritas, tenggat, status, persen_progres, catatan_progres, alasan_delegasi, tgl_penugasan)
                 VALUES (?, ?, ?, ?, 'Tinggi', '2026-11-28', 'Dikerjakan', 65, 'Koordinasi rekapitulasi anggaran lintas seksi sedang berjalan.', 'Mohon koordinasikan rekapitulasi serapan DIPA Triwulan IV bersama Kasi Keuangan dan Aset.', '2026-11-10')`,
                [idWadek2, idKaKantor, p0, "Penyusunan Laporan Realisasi Anggaran & Evaluasi Serapan DIPA Triwulan IV FTI Unand"]
            );
            const p1 = res1.insertId;
            await connection.execute(
                `INSERT INTO delegasi_penugasan (id_penugasan, id_pemberi_delegasi, id_penerima_delegasi, alasan_delegasi, status_delegasi, waktu)
                 VALUES (?, ?, ?, 'Mohon koordinasikan rekapitulasi serapan DIPA Triwulan IV bersama Kasi Keuangan dan Aset.', 'Diterima', '2026-11-10 08:15:00')`,
                [p0, idWadek2, idKaKantor]
            );
            await connection.execute(
                `INSERT INTO respons_penugasan (id_penugasan, id_penerima, keputusan, tgl_respons)
                 VALUES (?, ?, 'Terima', '2026-11-10 09:30:00')`,
                [p1, idKaKantor]
            );
            await connection.execute(
                `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                 VALUES
                 (?, ?, NULL, 'Ditugaskan', 0, 'Delegasi dari Wakil Dekan II (Husnil Kamil, M.T.) kepada Kepala Kantor (Eka Arianti, S.Kom) [Level 2 → Level 3]', '2026-11-10 08:15:00'),
                 (?, ?, 'Ditugaskan', 'Diterima', 0, 'Penugasan diterima oleh Kepala Kantor Sekretariat (Eka Arianti, S.Kom)', '2026-11-10 09:30:00'),
                 (?, ?, 'Diterima', 'Dikerjakan', 65, 'Koordinasi rekapitulasi anggaran lintas seksi sedang berjalan.', '2026-11-12 14:20:00')`,
                [p1, idWadek2, p1, idKaKantor, p1, idKaKantor]
            );

            // 2. [Level 2 -> Level 3] Delegasi dari Kepala Kantor (Eka Arianti, S.Kom) ke Kasi Keuangan & Aset (Riki Basra, A.Md)
            const [res2] = await connection.execute(
                `INSERT INTO penugasan (id_pemberi, id_penerima, id_penugasan_asal, deskripsi, prioritas, tenggat, status, persen_progres, catatan_progres, alasan_delegasi, tgl_penugasan)
                 VALUES (?, ?, ?, ?, 'Tinggi', '2026-11-25', 'Dikerjakan', 70, 'Verifikasi SPJ belanja modal dan barang sudah mencapai 70%.', 'Mohon segera siapkan kertas kerja rincian realisasi anggaran Seksi Keuangan & Aset.', '2026-11-11')`,
                [idKaKantor, idKasiKeu, p1, "Penyusunan Kertas Kerja Realisasi Anggaran & Verifikasi SPJ Seksi Keuangan dan Aset"]
            );
            const p2 = res2.insertId;
            await connection.execute(
                `INSERT INTO delegasi_penugasan (id_penugasan, id_pemberi_delegasi, id_penerima_delegasi, alasan_delegasi, status_delegasi, waktu)
                 VALUES (?, ?, ?, 'Mohon segera siapkan kertas kerja rincian realisasi anggaran Seksi Keuangan & Aset.', 'Diterima', '2026-11-11 10:00:00')`,
                [p1, idKaKantor, idKasiKeu]
            );
            await connection.execute(
                `INSERT INTO respons_penugasan (id_penugasan, id_penerima, keputusan, tgl_respons)
                 VALUES (?, ?, 'Terima', '2026-11-11 11:00:00')`,
                [p2, idKasiKeu]
            );
            await connection.execute(
                `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                 VALUES
                 (?, ?, NULL, 'Ditugaskan', 0, 'Delegasi penugasan dari Kepala Kantor (Eka Arianti, S.Kom) kepada Kasi Keuangan dan Aset (Riki Basra, A.Md) [Level 2 → Level 3]', '2026-11-11 10:00:00'),
                 (?, ?, 'Ditugaskan', 'Diterima', 0, 'Delegasi diterima oleh Kasi Keuangan dan Aset (Riki Basra, A.Md)', '2026-11-11 11:00:00'),
                 (?, ?, 'Diterima', 'Dikerjakan', 70, 'Verifikasi SPJ belanja modal dan barang sudah mencapai 70%.', '2026-11-14 15:10:00')`,
                [p2, idKaKantor, p2, idKasiKeu, p2, idKasiKeu]
            );

            // 3. [Level 3 -> Level 4] Sub-delegasi dari Kasi Keuangan (Riki Basra, A.Md) ke Staff/Tendik (Dewi Herlina, A.Md)
            const [res3] = await connection.execute(
                `INSERT INTO penugasan (id_pemberi, id_penerima, id_penugasan_asal, deskripsi, prioritas, tenggat, status, persen_progres, catatan_progres, alasan_delegasi, tgl_penugasan)
                 VALUES (?, ?, ?, ?, 'Tinggi', '2026-11-23', 'Dikerjakan', 80, 'Telah memeriksa 32 dari 40 berkas kuitansi perjalanan dinas.', 'Lakukan pengecekan bukti pengeluaran riil dan kelengkapan kuitansi SPJ.', '2026-11-12')`,
                [idKasiKeu, idTendikDewi, p2, "Verifikasi Kelengkapan Bukti Pengeluaran Riil & Kuitansi SPJ Perjalanan Dinas"]
            );
            const p3 = res3.insertId;
            await connection.execute(
                `INSERT INTO delegasi_penugasan (id_penugasan, id_pemberi_delegasi, id_penerima_delegasi, alasan_delegasi, status_delegasi, waktu)
                 VALUES (?, ?, ?, 'Lakukan pengecekan bukti pengeluaran riil dan kelengkapan kuitansi SPJ.', 'Diterima', '2026-11-12 09:00:00')`,
                [p2, idKasiKeu, idTendikDewi]
            );
            await connection.execute(
                `INSERT INTO respons_penugasan (id_penugasan, id_penerima, keputusan, tgl_respons)
                 VALUES (?, ?, 'Terima', '2026-11-12 09:45:00')`,
                [p3, idTendikDewi]
            );
            await connection.execute(
                `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                 VALUES
                 (?, ?, NULL, 'Ditugaskan', 0, 'Delegasi dari Kasi Keuangan dan Aset (Riki Basra, A.Md) kepada Pengelola Keuangan (Dewi Herlina, A.Md) [Level 3 → Level 4]', '2026-11-12 09:00:00'),
                 (?, ?, 'Ditugaskan', 'Diterima', 0, 'Tugas diterima oleh Dewi Herlina, A.Md (Pelaksana Akhir Level 4)', '2026-11-12 09:45:00'),
                 (?, ?, 'Diterima', 'Dikerjakan', 80, 'Telah memeriksa 32 dari 40 berkas kuitansi perjalanan dinas.', '2026-11-15 16:00:00')`,
                [p3, idKasiKeu, p3, idTendikDewi, p3, idTendikDewi]
            );

            // 4. [Level 1 -> Level 2] Tugas dari Wakil Dekan II (Husnil Kamil, M.T.) ke Kepala Kantor (Eka Arianti, S.Kom), lalu didelegasikan [Level 2 -> Level 3] ke Kasi Keuangan & Aset (Riki Basra, A.Md)
            const [res4] = await connection.execute(
                `INSERT INTO penugasan (id_pemberi, id_penerima, deskripsi, prioritas, tenggat, status, persen_progres, catatan_progres, tgl_penugasan)
                 VALUES (?, ?, ?, 'Tinggi', '2026-11-26', 'Diterima', 20, 'Telah diterima oleh Kepala Kantor dan didelegasikan ke Kasi Keuangan dan Aset.', '2026-11-16')`,
                [idWadek2, idKaKantor, "Rekonsiliasi Data Aset Laboratorium & Inventaris Barang Milik Negara (BMN) Semester Ganjil"]
            );
            const p4 = res4.insertId;
            await connection.execute(
                `INSERT INTO respons_penugasan (id_penugasan, id_penerima, keputusan, tgl_respons)
                 VALUES (?, ?, 'Terima', '2026-11-16 10:30:00')`,
                [p4, idKaKantor]
            );
            await connection.execute(
                `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                 VALUES
                 (?, ?, NULL, 'Ditugaskan', 0, 'Penugasan dibuat oleh Wakil Dekan II (Husnil Kamil, M.T.) kepada Kepala Kantor (Eka Arianti, S.Kom) [Level 1 → Level 2]', '2026-11-16 10:00:00'),
                 (?, ?, 'Ditugaskan', 'Diterima', 20, 'Diterima oleh Kepala Kantor dan diteruskan ke Kasi Keuangan dan Aset [Level 2 → Level 3]', '2026-11-16 10:30:00')`,
                [p4, idWadek2, p4, idKaKantor]
            );

            // 5. [Level 2 -> Level 3] Delegasi Tugas #4 dari Kepala Kantor (Eka Arianti, S.Kom) ke Kasi Keuangan & Aset (Riki Basra, A.Md)
            const [res5] = await connection.execute(
                `INSERT INTO penugasan (id_pemberi, id_penerima, id_penugasan_asal, deskripsi, prioritas, tenggat, status, persen_progres, alasan_delegasi, tgl_penugasan)
                 VALUES (?, ?, ?, ?, 'Tinggi', '2026-11-25', 'Ditugaskan', 0, 'Lakukan rekonsiliasi data aset laboratorium bersama teknisi lab di seksi Anda.', '2026-11-16')`,
                [idKaKantor, idKasiKeu, p4, "Rekonsiliasi Data Aset Laboratorium & Inventaris Barang Milik Negara (BMN) Semester Ganjil"]
            );
            const p5 = res5.insertId;
            await connection.execute(
                `INSERT INTO delegasi_penugasan (id_penugasan, id_pemberi_delegasi, id_penerima_delegasi, alasan_delegasi, status_delegasi, waktu)
                 VALUES (?, ?, ?, 'Lakukan rekonsiliasi data aset laboratorium bersama teknisi lab di seksi Anda.', 'Ditugaskan', '2026-11-16 10:45:00')`,
                [p4, idKaKantor, idKasiKeu]
            );
            await connection.execute(
                `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                 VALUES (?, ?, NULL, 'Ditugaskan', 0, 'Delegasi dari Kepala Kantor (Eka Arianti, S.Kom) kepada Kasi Keuangan dan Aset (Riki Basra, A.Md) [Level 2 → Level 3]', '2026-11-16 10:45:00')`,
                [p5, idKaKantor]
            );

            // 6. [Level 2 -> Level 3] Tugas Baru dari Kepala Kantor (Eka Arianti, S.Kom) ke Kasi Administrasi dan Umum (Yuhendra, S.E., M.M.)
            const [res6] = await connection.execute(
                `INSERT INTO penugasan (id_pemberi, id_penerima, deskripsi, prioritas, tenggat, status, persen_progres, tgl_penugasan)
                 VALUES (?, ?, ?, 'Sedang', '2026-11-29', 'Ditugaskan', 0, '2026-11-17')`,
                [idKaKantor, idKasiAdm, "Evaluasi Kebutuhan Bahan Habis Pakai (ATK) & Pemeliharaan Sarana Ruang Rapat Dekanat"]
            );
            await connection.execute(
                `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                 VALUES (?, ?, NULL, 'Ditugaskan', 0, 'Penugasan dibuat oleh Kepala Kantor Sekretariat (Eka Arianti, S.Kom) kepada Kasi Administrasi dan Umum (Yuhendra, S.E., M.M.) [Level 2 → Level 3]', '2026-11-17 08:40:00')`,
                [res6.insertId, idKaKantor]
            );

            // 7. [Level 1 -> Level 2] Tugas Baru dari Wakil Dekan I (Dr. Eng. Rian Ferdian, M.T.) ke Kepala Kantor (Eka Arianti, S.Kom)
            const [res7] = await connection.execute(
                `INSERT INTO penugasan (id_pemberi, id_penerima, deskripsi, prioritas, tenggat, status, persen_progres, tgl_penugasan)
                 VALUES (?, ?, ?, 'Tinggi', '2026-11-24', 'Ditugaskan', 0, '2026-11-17')`,
                [idWadek1, idKaKantor, "Penyiapan Dokumen Pendukung Audit Mutu Internal Administrasi Akademik & Kepegawaian FTI"]
            );
            await connection.execute(
                `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                 VALUES (?, ?, NULL, 'Ditugaskan', 0, 'Penugasan dibuat oleh Wakil Dekan I (Dr. Eng. Rian Ferdian, M.T.) kepada Kepala Kantor (Eka Arianti, S.Kom) [Level 1 → Level 2]', '2026-11-17 11:00:00')`,
                [res7.insertId, idWadek1]
            );

            // 8. [Level 3 -> Level 4] Tugas Baru dari Kasi Keuangan & Aset (Riki Basra, A.Md) ke Staff/Tendik (Dewi Herlina, A.Md)
            const [res8] = await connection.execute(
                `INSERT INTO penugasan (id_pemberi, id_penerima, deskripsi, prioritas, tenggat, status, persen_progres, tgl_penugasan)
                 VALUES (?, ?, ?, 'Sedang', '2026-11-27', 'Ditugaskan', 0, '2026-11-17')`,
                [idKasiKeu, idTendikDewi, "Penataan Arsip Bukti Potong Pajak PPh 21 & PPh 23 Honorarium Kegiatan Akademik"]
            );
            await connection.execute(
                `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                 VALUES (?, ?, NULL, 'Ditugaskan', 0, 'Penugasan dibuat oleh Kasi Keuangan dan Aset (Riki Basra, A.Md) kepada Dewi Herlina, A.Md [Level 3 → Level 4]', '2026-11-17 13:20:00')`,
                [res8.insertId, idKasiKeu]
            );

            // 9. [Level 3 -> Level 4] Tugas Selesai dari Kasi Keuangan & Aset (Riki Basra, A.Md) ke Diva Jannatul Makwa, A.Md.T
            const [res9] = await connection.execute(
                `INSERT INTO penugasan (id_pemberi, id_penerima, deskripsi, prioritas, tenggat, status, persen_progres, catatan_progres, tgl_penugasan, tgl_selesai)
                 VALUES (?, ?, ?, 'Rendah', '2026-11-14', 'Selesai', 100, 'Seluruh daftar inventaris ruangan dan laboratorium telah diperbarui dan diserahkan ke Kasi.', '2026-11-05', '2026-11-13')`,
                [idKasiKeu, idTendikDiva, "Pemutakhiran Kartu Inventaris Ruangan (KIR) Laboratorium dan Ruang Staf FTI"]
            );
            await connection.execute(
                `INSERT INTO respons_penugasan (id_penugasan, id_penerima, keputusan, tgl_respons)
                 VALUES (?, ?, 'Terima', '2026-11-05 10:00:00')`,
                [res9.insertId, idTendikDiva]
            );
            await connection.execute(
                `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                 VALUES
                 (?, ?, NULL, 'Ditugaskan', 0, 'Penugasan dibuat oleh Kasi Keuangan dan Aset (Riki Basra, A.Md) [Level 3 → Level 4]', '2026-11-05 09:00:00'),
                 (?, ?, 'Ditugaskan', 'Diterima', 0, 'Diterima oleh Diva Jannatul Makwa, A.Md.T', '2026-11-05 10:00:00'),
                 (?, ?, 'Diterima', 'Selesai', 100, 'Seluruh daftar inventaris ruangan dan laboratorium telah diperbarui dan diserahkan ke Kasi.', '2026-11-13 16:30:00')`,
                [res9.insertId, idKasiKeu, res9.insertId, idTendikDiva, res9.insertId, idTendikDiva]
            );

            // 10 & 11. [Level 3 -> Level 4] Tugas dari Kasi Administrasi & Umum (Yuhendra, S.E., M.M.) ke Sri Madona, S.Kom & Afdal
            if (idTendikSriMadona && idTendikAfdal) {
                const [res10] = await connection.execute(
                    `INSERT INTO penugasan (id_pemberi, id_penerima, deskripsi, prioritas, tenggat, status, persen_progres, catatan_progres, tgl_penugasan)
                     VALUES (?, ?, ?, 'Tinggi', '2026-11-26', 'Dikerjakan', 75, 'Pemutakhiran berkas kepegawaian 15 tendik FTI hampir rampung.', '2026-11-13')`,
                    [idKasiAdm, idTendikSriMadona, "Pemutakhiran Data Dosir Kepegawaian & Riwayat Jabatan Tendik FTI Unand"]
                );
                await connection.execute(
                    `INSERT INTO respons_penugasan (id_penugasan, id_penerima, keputusan, tgl_respons)
                     VALUES (?, ?, 'Terima', '2026-11-13 09:15:00')`,
                    [res10.insertId, idTendikSriMadona]
                );
                await connection.execute(
                    `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                     VALUES
                     (?, ?, NULL, 'Ditugaskan', 0, 'Penugasan dibuat oleh Kasi Administrasi dan Umum (Yuhendra, S.E., M.M.) [Level 3 → Level 4]', '2026-11-13 08:30:00'),
                     (?, ?, 'Ditugaskan', 'Diterima', 0, 'Diterima oleh Sri Madona, S.Kom', '2026-11-13 09:15:00'),
                     (?, ?, 'Diterima', 'Dikerjakan', 75, 'Pemutakhiran berkas kepegawaian 15 tendik FTI hampir rampung.', '2026-11-16 14:00:00')`,
                    [res10.insertId, idKasiAdm, res10.insertId, idTendikSriMadona, res10.insertId, idTendikSriMadona]
                );

                const [res11] = await connection.execute(
                    `INSERT INTO penugasan (id_pemberi, id_penerima, deskripsi, prioritas, tenggat, status, persen_progres, tgl_penugasan)
                     VALUES (?, ?, ?, 'Sedang', '2026-11-28', 'Ditugaskan', 0, '2026-11-18')`,
                    [idKasiAdm, idTendikAfdal, "Rekapitulasi Agenda Surat Masuk & Surat Keluar Dekanat FTI Bulan November"]
                );
                await connection.execute(
                    `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                     VALUES (?, ?, NULL, 'Ditugaskan', 0, 'Penugasan dibuat oleh Kasi Administrasi dan Umum (Yuhendra, S.E., M.M.) [Level 3 → Level 4]', '2026-11-18 09:00:00')`,
                    [res11.insertId, idKasiAdm]
                );
            }
        }
    }

    // Sinkronisasi tabel aturan_penugasan dengan Strict 1-Level Down RBAC
    await connection.execute("DELETE FROM aturan_penugasan");
    const assignments = [
        ["Dekan / Wakil Dekan", "Kepala Kantor", "tugas", true],
        ["Kepala Kantor", "Kasi", "tugas", true],
        ["Kasi", "Tendik", "tugas", false],
    ];
    for (const [giver, receiver, type, delegation] of assignments) {
        await connection.execute(
            `INSERT IGNORE INTO aturan_penugasan
                (id_role_pemberi, id_role_penerima, jenis_penugasan, boleh_delegasi)
             SELECT rp.id_role, rr.id_role, ?, ?
             FROM \`role\` rp CROSS JOIN \`role\` rr
             WHERE rp.nama_role = ? AND rr.nama_role = ?`,
            [type, delegation, giver, receiver],
        );
    }

    await connection.execute(
        `DELETE t FROM tupoksi t
         LEFT JOIN logbook l ON l.id_tupoksi = t.id_tupoksi
         WHERE LOWER(TRIM(t.uraian_tupoksi)) = 'tes' AND l.id_logbook IS NULL`,
    );
    await connection.execute(
        `UPDATE tupoksi SET aktif = FALSE
         WHERE LOWER(TRIM(uraian_tupoksi)) = 'tes'`,
    );
    const allowedUnitNames = units.map((unit) => unit.name.toLowerCase());
    await connection.execute(
        `UPDATE unit_kerja u
        LEFT JOIN (
            SELECT DISTINCT id_induk
            FROM unit_kerja
            WHERE aktif = TRUE AND id_induk IS NOT NULL
        ) child ON child.id_induk = u.id_unit
        SET u.aktif = FALSE
        WHERE LOWER(u.nama_unit) NOT IN (?, ?, ?, ?, ?)
        AND NOT EXISTS (SELECT 1 FROM pengguna p WHERE p.id_unit = u.id_unit AND p.status_akun = 'aktif')
        AND child.id_induk IS NULL`,
        allowedUnitNames,
    );
    const allowedPositionNames = positions.map((position) => position.name.toLowerCase());
    await connection.execute(
        `UPDATE jabatan j
         SET j.aktif = FALSE
         WHERE LOWER(j.nama_jabatan) NOT IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           AND NOT EXISTS (SELECT 1 FROM pengguna p WHERE p.id_jabatan = j.id_jabatan AND p.status_akun = 'aktif')`,
        allowedPositionNames,
    );

    // Seed sample logbook data jika tabel kosong
    try {
        const { seedSampleLogbooks } = require('../models/logbookModel');
        await seedSampleLogbooks(connection);
    } catch (err) {
        console.warn('Seed logbook dilewati (mungkin tabel belum siap):', err.message);
    }
}

module.exports = { seedDatabase };
