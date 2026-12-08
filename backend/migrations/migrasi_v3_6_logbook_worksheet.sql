-- Migrasi v3.6: Kolom Kuantitas & Satuan Capaian pada Logbook Worksheet Harian (Modul 5 #66)
-- Aman dijalankan ulang (idempotent) pada MySQL 8.0+

SET @db_name = DATABASE();

SET @col_kuantitas = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = @db_name
      AND TABLE_NAME = 'logbook'
      AND COLUMN_NAME = 'kuantitas'
);
SET @sql_kuantitas = IF(
    @col_kuantitas = 0,
    'ALTER TABLE logbook ADD COLUMN kuantitas INT UNSIGNED NULL AFTER hasil',
    'SELECT ''Column kuantitas already exists'' AS info'
);
PREPARE stmt1 FROM @sql_kuantitas;
EXECUTE stmt1;
DEALLOCATE PREPARE stmt1;

SET @col_satuan = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = @db_name
      AND TABLE_NAME = 'logbook'
      AND COLUMN_NAME = 'satuan_kuantitas'
);
SET @sql_satuan = IF(
    @col_satuan = 0,
    'ALTER TABLE logbook ADD COLUMN satuan_kuantitas VARCHAR(50) NULL AFTER kuantitas',
    'SELECT ''Column satuan_kuantitas already exists'' AS info'
);
PREPARE stmt2 FROM @sql_satuan;
EXECUTE stmt2;
DEALLOCATE PREPARE stmt2;
