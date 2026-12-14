-- =============================================================================
-- Hotfix 8B: Normalisasi Aturan Atasan Jabatan Tendik & Backfill pengguna.id_atasan
-- Aman dijalankan berulang kali (idempoten).
-- =============================================================================

-- 1. Pastikan tidak ada UNIQUE constraint pada pengguna.id_jabatan (jabatan Tendik bersifat multi-seat)
--    Cek terlebih dahulu dengan: SHOW INDEX FROM pengguna WHERE Column_name = 'id_jabatan';
--    (Pada skema standar SIM-KP, fk_pengguna_jabatan adalah INDEX biasa, bukan UNIQUE.)

-- 2. Backfill pengguna.id_atasan untuk akun aktif yang id_atasan-nya masih NULL
--    namun jabatannya memiliki tepat 1 akun atasan aktif di jabatan_atasan.
UPDATE pengguna p
INNER JOIN (
    SELECT child_j.id_jabatan,
           MIN(sup.id_pengguna) AS id_atasan_otomatis,
           COUNT(DISTINCT sup.id_pengguna) AS jumlah_calon
    FROM jabatan child_j
    INNER JOIN jabatan_atasan ja ON ja.id_jabatan = child_j.id_jabatan
    INNER JOIN pengguna sup ON sup.id_jabatan = ja.id_jabatan_atasan AND sup.status_akun = 'aktif'
    GROUP BY child_j.id_jabatan
    HAVING COUNT(DISTINCT sup.id_pengguna) = 1
) resolved ON resolved.id_jabatan = p.id_jabatan
SET p.id_atasan = resolved.id_atasan_otomatis
WHERE p.status_akun = 'aktif'
  AND p.id_atasan IS NULL
  AND p.id_pengguna <> resolved.id_atasan_otomatis;
