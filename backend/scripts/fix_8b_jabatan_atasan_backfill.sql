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
