
const mysql = require("mysql2/promise");
require("dotenv").config();

const config = {
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    port: process.env.DB_PORT,
};

const db = mysql.createPool({
    ...config,
    database: process.env.DB_NAME,
    charset: "utf8mb4_unicode_ci",
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 8),
    queueLimit: 0,
    connectTimeout: 15000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
});

async function exists(connection, table, column) {
    const [rows] = await connection.execute(
        `SELECT COUNT(*) AS total
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
        [table, column],
    );
    return Number(rows[0].total) > 0;
}

async function tableExists(connection, table) {
    const [rows] = await connection.execute(
        `SELECT COUNT(*) AS total
         FROM information_schema.TABLES
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [table],
    );
    return Number(rows[0].total) > 0;
}

async function indexExists(connection, table, index) {
    const [rows] = await connection.execute(
        `SELECT COUNT(*) AS total FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
        [table, index],
    );
    return Number(rows[0].total) > 0;
}

async function migrateLegacyParentRules(connection) {
    if (!(await tableExists(connection, "jabatan")) ||
        !(await exists(connection, "jabatan", "id_jabatan_atasan"))) {
        return;
    }

    await connection.query(
        `CREATE TABLE IF NOT EXISTS jabatan_atasan (
            id_jabatan INT UNSIGNED NOT NULL,
            id_jabatan_atasan INT UNSIGNED NOT NULL,
            wajib_unit_sama BOOLEAN NOT NULL DEFAULT FALSE,
            PRIMARY KEY (id_jabatan, id_jabatan_atasan),
            CONSTRAINT fk_jabatan_atasan_anak FOREIGN KEY (id_jabatan)
                REFERENCES jabatan (id_jabatan) ON DELETE CASCADE,
            CONSTRAINT fk_jabatan_atasan_induk FOREIGN KEY (id_jabatan_atasan)
                REFERENCES jabatan (id_jabatan) ON DELETE CASCADE,
            CONSTRAINT ck_jabatan_bukan_atasan_diri CHECK (id_jabatan <> id_jabatan_atasan)
        ) ENGINE=InnoDB`,
    );
    await connection.query(
        `INSERT IGNORE INTO jabatan_atasan (id_jabatan, id_jabatan_atasan, wajib_unit_sama)
         SELECT id_jabatan, id_jabatan_atasan, FALSE
         FROM jabatan
         WHERE id_jabatan_atasan IS NOT NULL AND id_jabatan <> id_jabatan_atasan`,
    );
    const [constraints] = await connection.execute(
        `SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'jabatan'
           AND COLUMN_NAME = 'id_jabatan_atasan' AND REFERENCED_TABLE_NAME = 'jabatan'`,
    );
    for (const { CONSTRAINT_NAME: name } of constraints) {
        await connection.query(`ALTER TABLE jabatan DROP FOREIGN KEY \`${name}\``);
    }
    await connection.query("ALTER TABLE jabatan DROP COLUMN id_jabatan_atasan");
}

async function migrateLegacySchema(connection) {
    await migrateLegacyParentRules(connection);

    if (await tableExists(connection, "jabatan") && await exists(connection, "jabatan", "id_unit")) {
        const [constraints] = await connection.execute(
            `SELECT CONSTRAINT_NAME
             FROM information_schema.KEY_COLUMN_USAGE
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'jabatan'
               AND COLUMN_NAME = 'id_unit' AND REFERENCED_TABLE_NAME IS NOT NULL`,
        );
        for (const { CONSTRAINT_NAME: name } of constraints) {
            await connection.query(`ALTER TABLE jabatan DROP FOREIGN KEY \`${name}\``);
        }

        await connection.query(
            `UPDATE pengguna p
             INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             INNER JOIN (
                 SELECT LOWER(nama_jabatan) AS nama_key, MIN(id_jabatan) AS id_kanonis
                 FROM jabatan GROUP BY LOWER(nama_jabatan)
             ) c ON c.nama_key = LOWER(j.nama_jabatan)
             SET p.id_jabatan = c.id_kanonis
             WHERE p.id_jabatan <> c.id_kanonis`,
        );
        await connection.query(
            `UPDATE tupoksi t
             INNER JOIN jabatan j ON j.id_jabatan = t.id_jabatan
             INNER JOIN (
                 SELECT LOWER(nama_jabatan) AS nama_key, MIN(id_jabatan) AS id_kanonis
                 FROM jabatan GROUP BY LOWER(nama_jabatan)
             ) c ON c.nama_key = LOWER(j.nama_jabatan)
             SET t.id_jabatan = c.id_kanonis
             WHERE t.id_jabatan <> c.id_kanonis`,
        );
        if (await tableExists(connection, "jabatan_atasan")) {
             await connection.query(
                 `UPDATE IGNORE jabatan_atasan ja
                  INNER JOIN jabatan j ON j.id_jabatan = ja.id_jabatan
                  INNER JOIN (
                      SELECT LOWER(nama_jabatan) AS nama_key, MIN(id_jabatan) AS id_kanonis
                      FROM jabatan GROUP BY LOWER(nama_jabatan)
                  ) c ON c.nama_key = LOWER(j.nama_jabatan)
                  SET ja.id_jabatan = c.id_kanonis
                  WHERE ja.id_jabatan <> c.id_kanonis`,
             );
             await connection.query(
                 `UPDATE IGNORE jabatan_atasan ja
                  INNER JOIN jabatan j ON j.id_jabatan = ja.id_jabatan_atasan
                  INNER JOIN (
                      SELECT LOWER(nama_jabatan) AS nama_key, MIN(id_jabatan) AS id_kanonis
                      FROM jabatan GROUP BY LOWER(nama_jabatan)
                  ) c ON c.nama_key = LOWER(j.nama_jabatan)
                  SET ja.id_jabatan_atasan = c.id_kanonis
                  WHERE ja.id_jabatan_atasan <> c.id_kanonis`,
             );
             await connection.query(
                 `DELETE ja FROM jabatan_atasan ja
                  INNER JOIN jabatan j ON j.id_jabatan = ja.id_jabatan
                  INNER JOIN (
                      SELECT LOWER(nama_jabatan) AS nama_key, MIN(id_jabatan) AS id_kanonis
                      FROM jabatan GROUP BY LOWER(nama_jabatan)
                  ) c ON c.nama_key = LOWER(j.nama_jabatan)
                  WHERE ja.id_jabatan <> c.id_kanonis`,
             );
             await connection.query(
                 `DELETE ja FROM jabatan_atasan ja
                  INNER JOIN jabatan j ON j.id_jabatan = ja.id_jabatan_atasan
                  INNER JOIN (
                      SELECT LOWER(nama_jabatan) AS nama_key, MIN(id_jabatan) AS id_kanonis
                      FROM jabatan GROUP BY LOWER(nama_jabatan)
                  ) c ON c.nama_key = LOWER(j.nama_jabatan)
                  WHERE ja.id_jabatan_atasan <> c.id_kanonis`,
             );
        }
        await connection.query(
            `DELETE j FROM jabatan j
             INNER JOIN jabatan canonical
               ON LOWER(canonical.nama_jabatan) = LOWER(j.nama_jabatan)
              AND canonical.id_jabatan < j.id_jabatan`,
        );

        if (await indexExists(connection, "jabatan", "uq_jabatan_unit")) {
            await connection.query("ALTER TABLE jabatan DROP INDEX uq_jabatan_unit");
        }
        await connection.query("ALTER TABLE jabatan DROP COLUMN id_unit");
        if (!(await indexExists(connection, "jabatan", "uq_jabatan_nama"))) {
            await connection.query("ALTER TABLE jabatan ADD UNIQUE KEY uq_jabatan_nama (nama_jabatan)");
        }
    }

    if (await tableExists(connection, "unit_kerja") && !(await exists(connection, "unit_kerja", "kode_unit"))) {
        await connection.query("ALTER TABLE unit_kerja ADD COLUMN kode_unit VARCHAR(32) NULL, ADD UNIQUE KEY uq_unit_kode (kode_unit)");
    }

    if (await tableExists(connection, "unit_kerja") && !(await exists(connection, "unit_kerja", "id_induk"))) {
        await connection.query("ALTER TABLE unit_kerja ADD COLUMN id_induk INT UNSIGNED NULL");
    }
    if (await tableExists(connection, "unit_kerja")) {
        const [[unitConstraint]] = await connection.execute(
            `SELECT COUNT(*) AS total FROM information_schema.TABLE_CONSTRAINTS
             WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'unit_kerja'
               AND CONSTRAINT_NAME = 'fk_unit_induk'`,
        );
        if (!Number(unitConstraint.total)) {
            await connection.query(
                "ALTER TABLE unit_kerja ADD CONSTRAINT fk_unit_induk FOREIGN KEY (id_induk) REFERENCES unit_kerja (id_unit)",
            );
        }
        if (!(await exists(connection, "unit_kerja", "aktif"))) {
            await connection.query("ALTER TABLE unit_kerja ADD COLUMN aktif BOOLEAN NOT NULL DEFAULT TRUE");
        }
    }

    if (await tableExists(connection, "jabatan")) {
        if (!(await exists(connection, "jabatan", "untuk_jenis"))) {
            await connection.query(
                "ALTER TABLE jabatan ADD COLUMN untuk_jenis ENUM('dosen','tendik') NOT NULL DEFAULT 'tendik'",
            );
        }
        if (!(await exists(connection, "jabatan", "aktif"))) {
            await connection.query("ALTER TABLE jabatan ADD COLUMN aktif BOOLEAN NOT NULL DEFAULT TRUE");
        }
        if (await exists(connection, "jabatan", "id_jabatan_atasan")) {
            const [constraints] = await connection.execute(
                `SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'jabatan'
                   AND COLUMN_NAME = 'id_jabatan_atasan' AND REFERENCED_TABLE_NAME IS NOT NULL`,
            );
            for (const { CONSTRAINT_NAME: name } of constraints) {
                await connection.query(`ALTER TABLE jabatan DROP FOREIGN KEY \`${name}\``);
            }
            await connection.query("ALTER TABLE jabatan DROP COLUMN id_jabatan_atasan");
        }
    }

    if (await tableExists(connection, "tupoksi") && !(await exists(connection, "tupoksi", "aktif"))) {
        await connection.query("ALTER TABLE tupoksi ADD COLUMN aktif BOOLEAN NOT NULL DEFAULT TRUE");
    }

    const userColumns = [
        ["status_akun", "ENUM('aktif','nonaktif') NOT NULL DEFAULT 'aktif'"],
        ["gagal_login", "TINYINT UNSIGNED NOT NULL DEFAULT 0"],
        ["terkunci_sampai", "DATETIME NULL"],
        ["wajib_ganti_password", "BOOLEAN NOT NULL DEFAULT TRUE"],
    ];
    if (await tableExists(connection, "pengguna")) {
        for (const [column, definition] of userColumns) {
            if (!(await exists(connection, "pengguna", column))) {
                await connection.query(`ALTER TABLE pengguna ADD COLUMN \`${column}\` ${definition}`);
            }
        }
    }

    if (
        await tableExists(connection, "presensi") &&
        await exists(connection, "presensi", "tgl_presensi") &&
        !(await exists(connection, "presensi", "tgl_sesi"))
    ) {
        await connection.query("DROP TABLE presensi");
    }

    if (await tableExists(connection, "penugasan")) {
        for (const chk of ["ck_penugasan_tolak", "ck_penugasan_batal", "ck_penugasan_selesai"]) {
            try {
                await connection.query(`ALTER TABLE penugasan DROP CHECK \`${chk}\``);
            } catch (_) {}
        }
        try {
            await connection.query("ALTER TABLE penugasan DROP FOREIGN KEY fk_penugasan_delegasi");
        } catch (_) {}

        if (!(await exists(connection, "penugasan", "id_kepanitiaan"))) {
            await connection.query("ALTER TABLE penugasan ADD COLUMN id_kepanitiaan INT UNSIGNED NULL AFTER id_penugasan_asal");
        }
        if (!(await exists(connection, "penugasan", "persen_progres"))) {
            await connection.query("ALTER TABLE penugasan ADD COLUMN persen_progres INT NOT NULL DEFAULT 0 AFTER status");
        }
        if (!(await exists(connection, "penugasan", "catatan_progres"))) {
            await connection.query("ALTER TABLE penugasan ADD COLUMN catatan_progres TEXT NULL AFTER persen_progres");
        }
        if (!(await exists(connection, "penugasan", "attachment_url"))) {
            await connection.query("ALTER TABLE penugasan ADD COLUMN attachment_url VARCHAR(500) NULL");
        }
        if (!(await exists(connection, "penugasan", "attachment_name"))) {
            await connection.query("ALTER TABLE penugasan ADD COLUMN attachment_name VARCHAR(255) NULL");
        }
        if (!(await exists(connection, "penugasan", "attachment_data"))) {
            await connection.query("ALTER TABLE penugasan ADD COLUMN attachment_data MEDIUMBLOB NULL");
        }
        if (!(await exists(connection, "penugasan", "rincian_tugas"))) {
            await connection.query("ALTER TABLE penugasan ADD COLUMN rincian_tugas JSON NULL");
        }
        await connection.query("ALTER TABLE penugasan MODIFY COLUMN prioritas VARCHAR(20) NOT NULL DEFAULT 'Sedang'");
        await connection.query("ALTER TABLE penugasan MODIFY COLUMN status VARCHAR(30) NOT NULL DEFAULT 'Ditugaskan'");
        await connection.query("ALTER TABLE penugasan MODIFY COLUMN tgl_penugasan DATE NOT NULL");
        await connection.query("ALTER TABLE penugasan MODIFY COLUMN tgl_selesai DATE NULL");
        await connection.query("ALTER TABLE penugasan MODIFY COLUMN tgl_pembatalan DATE NULL");
    }

    if (await tableExists(connection, "logbook")) {
        if (!(await exists(connection, "logbook", "id_penugasan"))) {
            await connection.query("ALTER TABLE logbook ADD COLUMN id_penugasan INT UNSIGNED NULL AFTER id_tupoksi");
        }
        if (!(await exists(connection, "logbook", "id_kepanitiaan"))) {
            await connection.query("ALTER TABLE logbook ADD COLUMN id_kepanitiaan INT UNSIGNED NULL AFTER id_penugasan");
        }
        if (!(await exists(connection, "logbook", "id_peninjau_aktif"))) {
            await connection.query(
                "ALTER TABLE logbook ADD COLUMN id_peninjau_aktif INT UNSIGNED NULL, ADD KEY idx_logbook_peninjau_aktif (id_peninjau_aktif), ADD CONSTRAINT fk_logbook_peninjau_aktif FOREIGN KEY (id_peninjau_aktif) REFERENCES pengguna (id_pengguna)",
            );
        }
        if (!(await exists(connection, "logbook", "judul"))) {
            await connection.query("ALTER TABLE logbook ADD COLUMN judul VARCHAR(255) NULL AFTER kategori");
        }
        if (!(await exists(connection, "logbook", "waktu"))) {
            await connection.query("ALTER TABLE logbook ADD COLUMN waktu VARCHAR(100) NULL AFTER tgl_kegiatan");
        }
        if (!(await exists(connection, "logbook", "nomor_sk"))) {
            await connection.query("ALTER TABLE logbook ADD COLUMN nomor_sk VARCHAR(255) NULL AFTER judul");
        }
        if (!(await exists(connection, "logbook", "hash_sha256"))) {
            await connection.query("ALTER TABLE logbook ADD COLUMN hash_sha256 VARCHAR(64) NULL AFTER tgl_pengajuan");
        }
        if (!(await exists(connection, "logbook", "kuantitas"))) {
            await connection.query("ALTER TABLE logbook ADD COLUMN kuantitas INT UNSIGNED NULL AFTER hasil");
        }
        if (!(await exists(connection, "logbook", "satuan_kuantitas"))) {
            await connection.query("ALTER TABLE logbook ADD COLUMN satuan_kuantitas VARCHAR(50) NULL AFTER kuantitas");
        }
    }

    if (await tableExists(connection, "validasi_logbook")) {
        if (!(await exists(connection, "validasi_logbook", "data_tte"))) {
            await connection.query("ALTER TABLE validasi_logbook ADD COLUMN data_tte TEXT NULL AFTER alasan_pengembalian");
        }
        if (!(await exists(connection, "validasi_logbook", "info_sertifikat"))) {
            await connection.query("ALTER TABLE validasi_logbook ADD COLUMN info_sertifikat VARCHAR(255) NULL AFTER data_tte");
        }
        if (!(await exists(connection, "validasi_logbook", "status_tanda_tangan"))) {
            await connection.query("ALTER TABLE validasi_logbook ADD COLUMN status_tanda_tangan VARCHAR(50) NULL AFTER info_sertifikat");
        }
    }

    if (await tableExists(connection, "bukti_logbook")) {
        if (!(await exists(connection, "bukti_logbook", "ukuran_berkas"))) {
            await connection.query("ALTER TABLE bukti_logbook ADD COLUMN ukuran_berkas VARCHAR(50) NULL AFTER jenis_berkas");
        }
        if (!(await exists(connection, "bukti_logbook", "data_berkas"))) {
            await connection.query("ALTER TABLE bukti_logbook ADD COLUMN data_berkas MEDIUMBLOB NULL AFTER lokasi_berkas");
        }
        await connection.query("ALTER TABLE bukti_logbook MODIFY COLUMN jenis_berkas VARCHAR(120) NOT NULL");
    }

    if (await tableExists(connection, "riwayat_penugasan")) {
        if (!(await exists(connection, "riwayat_penugasan", "bukti_url"))) {
            await connection.query("ALTER TABLE riwayat_penugasan ADD COLUMN bukti_url VARCHAR(500) NULL AFTER catatan");
        }
        if (!(await exists(connection, "riwayat_penugasan", "bukti_nama"))) {
            await connection.query("ALTER TABLE riwayat_penugasan ADD COLUMN bukti_nama VARCHAR(255) NULL AFTER bukti_url");
        }
        if (!(await exists(connection, "riwayat_penugasan", "bukti_data"))) {
            await connection.query("ALTER TABLE riwayat_penugasan ADD COLUMN bukti_data MEDIUMBLOB NULL AFTER bukti_nama");
        }
    }

    if (await tableExists(connection, "review_logbook")) {
        if (!(await exists(connection, "review_logbook", "aspek_revisi"))) {
            await connection.query("ALTER TABLE review_logbook ADD COLUMN aspek_revisi TEXT NULL AFTER catatan_revisi");
        }
        if (!(await exists(connection, "review_logbook", "tenggat_revisi"))) {
            await connection.query("ALTER TABLE review_logbook ADD COLUMN tenggat_revisi DATE NULL AFTER aspek_revisi");
        }
        if (!(await exists(connection, "review_logbook", "nama_berkas_revisi"))) {
            await connection.query("ALTER TABLE review_logbook ADD COLUMN nama_berkas_revisi VARCHAR(255) NULL AFTER tenggat_revisi");
        }
    }

        if (await tableExists(connection, "kepanitiaan")) {
        if (!(await exists(connection, "kepanitiaan", "nomor_sk"))) {
            await connection.query("ALTER TABLE kepanitiaan ADD COLUMN nomor_sk VARCHAR(150) NULL AFTER dasar_penugasan");
        }
        if (!(await exists(connection, "kepanitiaan", "jenis_dokumen"))) {
            await connection.query("ALTER TABLE kepanitiaan ADD COLUMN jenis_dokumen VARCHAR(30) NOT NULL DEFAULT 'SK' AFTER dasar_penugasan");
        }
        if (!(await exists(connection, "kepanitiaan", "konsideran"))) {
            await connection.query("ALTER TABLE kepanitiaan ADD COLUMN konsideran TEXT NULL AFTER nomor_sk");
        }
        if (!(await exists(connection, "kepanitiaan", "berkas_nama_asli"))) {
            await connection.query("ALTER TABLE kepanitiaan ADD COLUMN berkas_nama_asli VARCHAR(255) NULL AFTER dasar_penugasan");
        }
        if (!(await exists(connection, "kepanitiaan", "berkas_path"))) {
            await connection.query("ALTER TABLE kepanitiaan ADD COLUMN berkas_path VARCHAR(500) NULL AFTER berkas_nama_asli");
        }
        if (!(await exists(connection, "kepanitiaan", "berkas_ukuran"))) {
            await connection.query("ALTER TABLE kepanitiaan ADD COLUMN berkas_ukuran INT UNSIGNED NULL AFTER berkas_path");
        }
        if (!(await exists(connection, "kepanitiaan", "sk_mime_type"))) {
            await connection.query("ALTER TABLE kepanitiaan ADD COLUMN sk_mime_type VARCHAR(100) NULL AFTER berkas_ukuran");
        }
        if (!(await exists(connection, "kepanitiaan", "berkas_data"))) {
            await connection.query("ALTER TABLE kepanitiaan ADD COLUMN berkas_data MEDIUMBLOB NULL AFTER sk_mime_type");
        }
        if (!(await exists(connection, "kepanitiaan", "status_kepanitiaan"))) {
            await connection.query(
                "ALTER TABLE kepanitiaan ADD COLUMN status_kepanitiaan ENUM('aktif','selesai') NOT NULL DEFAULT 'aktif' AFTER berkas_ukuran",
            );
        }
        if (!(await exists(connection, "kepanitiaan", "tgl_ditutup"))) {
            await connection.query("ALTER TABLE kepanitiaan ADD COLUMN tgl_ditutup DATETIME NULL AFTER status_kepanitiaan");
        }
        if (!(await exists(connection, "kepanitiaan", "id_penutup"))) {
            await connection.query(
                "ALTER TABLE kepanitiaan ADD COLUMN id_penutup INT UNSIGNED NULL AFTER tgl_ditutup, ADD CONSTRAINT fk_kepanitiaan_penutup FOREIGN KEY (id_penutup) REFERENCES pengguna (id_pengguna)",
            );
        }
    }

    // Tahap 7D: Fleksibilitas dokumen pengajuan kepanitiaan (file opsional, konsideran, jenis dokumen, alur Dekan -> Kepala Kantor)
    if (await tableExists(connection, "pengajuan_sk_kepanitiaan")) {
        if (!(await exists(connection, "pengajuan_sk_kepanitiaan", "nama_kepanitiaan"))) {
            await connection.query("ALTER TABLE pengajuan_sk_kepanitiaan ADD COLUMN nama_kepanitiaan VARCHAR(200) NULL AFTER id_pengajuan");
        }
        if (!(await exists(connection, "pengajuan_sk_kepanitiaan", "jenis_dokumen"))) {
            await connection.query("ALTER TABLE pengajuan_sk_kepanitiaan ADD COLUMN jenis_dokumen VARCHAR(30) NOT NULL DEFAULT 'SK' AFTER nama_kepanitiaan");
        }
        if (!(await exists(connection, "pengajuan_sk_kepanitiaan", "konsideran"))) {
            await connection.query("ALTER TABLE pengajuan_sk_kepanitiaan ADD COLUMN konsideran TEXT NULL AFTER jenis_dokumen");
        }
        if (!(await exists(connection, "pengajuan_sk_kepanitiaan", "tanggal_mulai"))) {
            await connection.query("ALTER TABLE pengajuan_sk_kepanitiaan ADD COLUMN tanggal_mulai DATE NULL AFTER konsideran");
        }
        if (!(await exists(connection, "pengajuan_sk_kepanitiaan", "tanggal_selesai"))) {
            await connection.query("ALTER TABLE pengajuan_sk_kepanitiaan ADD COLUMN tanggal_selesai DATE NULL AFTER tanggal_mulai");
        }
        await connection.query(
            `ALTER TABLE pengajuan_sk_kepanitiaan
             MODIFY COLUMN sk_file_path VARCHAR(500) NULL,
             MODIFY COLUMN sk_file_name VARCHAR(255) NULL,
             MODIFY COLUMN sk_mime_type VARCHAR(100) NULL,
             MODIFY COLUMN status VARCHAR(40) NOT NULL DEFAULT 'menunggu_penyusunan_anggota'`
        );
    }

    // Tahap 7B: Kolom Prioritas, Konsideran, Mode Bypass Wadek, dan Pengingat Tenggat H-1
    if (await tableExists(connection, "pengguna")) {
        if (!(await exists(connection, "pengguna", "is_temporarily_inactive"))) {
            await connection.query("ALTER TABLE pengguna ADD COLUMN is_temporarily_inactive BOOLEAN NOT NULL DEFAULT FALSE AFTER status_akun");
        }
    }
    if (await tableExists(connection, "penugasan")) {
        if (!(await exists(connection, "penugasan", "konsideran"))) {
            await connection.query("ALTER TABLE penugasan ADD COLUMN konsideran TEXT NULL AFTER rincian_tugas");
        }
        if (!(await exists(connection, "penugasan", "is_bypass"))) {
            await connection.query("ALTER TABLE penugasan ADD COLUMN is_bypass BOOLEAN NOT NULL DEFAULT FALSE AFTER konsideran");
        }
        if (!(await exists(connection, "penugasan", "bypass_reason"))) {
            await connection.query("ALTER TABLE penugasan ADD COLUMN bypass_reason TEXT NULL AFTER is_bypass");
        }
        if (!(await exists(connection, "penugasan", "deadline_reminder_sent"))) {
            await connection.query("ALTER TABLE penugasan ADD COLUMN deadline_reminder_sent BOOLEAN NOT NULL DEFAULT FALSE AFTER bypass_reason");
        }
    }

    // Longgarkan FK komposit fk_logbook_penugasan agar alih tugas tengah jalan (ubah id_penerima) tidak terblokir logbook lama pelaksana A
    if (await tableExists(connection, "logbook")) {
        // Tahap 7C: Kolom validasi logbook, penolakan fatal, dan progres harian
        if (!(await exists(connection, "logbook", "validation_status"))) {
            await connection.query("ALTER TABLE logbook ADD COLUMN validation_status VARCHAR(30) NOT NULL DEFAULT 'pending' AFTER hash_sha256");
        }
        if (!(await exists(connection, "logbook", "validated_by"))) {
            await connection.query("ALTER TABLE logbook ADD COLUMN validated_by INT UNSIGNED NULL AFTER validation_status");
        }
        if (!(await exists(connection, "logbook", "validated_at"))) {
            await connection.query("ALTER TABLE logbook ADD COLUMN validated_at DATETIME NULL AFTER validated_by");
        }
        if (!(await exists(connection, "logbook", "rejection_reason"))) {
            await connection.query("ALTER TABLE logbook ADD COLUMN rejection_reason TEXT NULL AFTER validated_at");
        }
        if (!(await exists(connection, "logbook", "is_fatal_error"))) {
            await connection.query("ALTER TABLE logbook ADD COLUMN is_fatal_error BOOLEAN NOT NULL DEFAULT FALSE AFTER rejection_reason");
        }
        if (!(await exists(connection, "logbook", "persen_progres"))) {
            await connection.query("ALTER TABLE logbook ADD COLUMN persen_progres INT NULL AFTER is_fatal_error");
        }

        const [fkCols] = await connection.execute(
            `SELECT COUNT(*) AS cnt
             FROM information_schema.KEY_COLUMN_USAGE
             WHERE TABLE_SCHEMA = DATABASE()
               AND TABLE_NAME = 'logbook'
               AND CONSTRAINT_NAME = 'fk_logbook_penugasan'
               AND REFERENCED_COLUMN_NAME = 'id_penerima'`
        );
        if (Number(fkCols[0]?.cnt || 0) > 0) {
            try {
                await connection.query("ALTER TABLE logbook DROP FOREIGN KEY fk_logbook_penugasan");
                await connection.query(
                    "ALTER TABLE logbook ADD CONSTRAINT fk_logbook_penugasan FOREIGN KEY (id_penugasan) REFERENCES penugasan (id_penugasan) ON DELETE SET NULL"
                );
            } catch (fkErr) {
                console.warn("[database] Lewati penyesuaian fk_logbook_penugasan:", fkErr.message);
            }
        }
    }

    // Optimasi Performa: Pastikan index komposit untuk penugasan, delegasi, riwayat, logbook, dan audit_trail terpasang
    const performanceIndexes = [
        { table: "penugasan", name: "idx_penugasan_pemberi_tgl", sql: "CREATE INDEX idx_penugasan_pemberi_tgl ON penugasan (id_pemberi, tgl_penugasan)" },
        { table: "penugasan", name: "idx_penugasan_pemberi_status_tgl", sql: "CREATE INDEX idx_penugasan_pemberi_status_tgl ON penugasan (id_pemberi, status, tgl_penugasan)" },
        { table: "penugasan", name: "idx_penugasan_penerima_status_tgl", sql: "CREATE INDEX idx_penugasan_penerima_status_tgl ON penugasan (id_penerima, status, tgl_penugasan)" },
        { table: "penugasan", name: "idx_penugasan_asal_status", sql: "CREATE INDEX idx_penugasan_asal_status ON penugasan (id_penugasan_asal, status)" },
        { table: "delegasi_penugasan", name: "idx_delegasi_penugasan_id", sql: "CREATE INDEX idx_delegasi_penugasan_id ON delegasi_penugasan (id_penugasan, id_delegasi)" },
        { table: "riwayat_penugasan", name: "idx_riwayat_penugasan_waktu", sql: "CREATE INDEX idx_riwayat_penugasan_waktu ON riwayat_penugasan (id_penugasan, waktu_perubahan)" },
        { table: "logbook", name: "idx_logbook_user_tgl", sql: "CREATE INDEX idx_logbook_user_tgl ON logbook (id_pengguna, tgl_kegiatan)" },
        { table: "audit_trail", name: "idx_audit_waktu_id", sql: "CREATE INDEX idx_audit_waktu_id ON audit_trail (waktu, id_aktivitas)" },
        { table: "audit_trail", name: "idx_audit_pengguna_waktu", sql: "CREATE INDEX idx_audit_pengguna_waktu ON audit_trail (id_pengguna, waktu)" },
        { table: "audit_trail", name: "idx_audit_jenis_waktu", sql: "CREATE INDEX idx_audit_jenis_waktu ON audit_trail (jenis_aktivitas, waktu)" },
    ];
    for (const idx of performanceIndexes) {
        if ((await tableExists(connection, idx.table)) && !(await indexExists(connection, idx.table, idx.name))) {
            try {
                await connection.query(idx.sql);
            } catch (idxErr) {
                console.warn(`[database] Lewati pembuatan index ${idx.name}:`, idxErr.message);
            }
        }
    }
}

async function initializeDatabase() {
    const databaseName = process.env.DB_NAME;
    if (!databaseName || !/^[a-zA-Z0-9_]+$/.test(databaseName)) {
        throw new Error("DB_NAME tidak valid. Gunakan hanya huruf, angka, dan underscore.");
    }

    const adminConnection = await mysql.createConnection(config);
    await adminConnection.query(
        `CREATE DATABASE IF NOT EXISTS \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    await adminConnection.end();

    const connection = await db.getConnection();
    try {
        await migrateLegacySchema(connection);
        const statements = require("./schema");
        for (const statement of statements) {
            await connection.query(statement);
        }
        await require("./triggers").installTriggers(connection);
        await require("./seed").seedDatabase(connection);
    } finally {
        connection.release();
    }
}

module.exports = db;
module.exports.initializeDatabase = initializeDatabase;
