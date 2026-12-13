-- =============================================================================
-- Migrasi Index Performa & Konkurensi (Tahap 8) — SIM-KP FTI UNAND
-- Catatan: Index ini juga otomatis dibuat secara idempoten saat backend startup
--          melalui backend/config/database.js (migrateLegacySchema).
-- =============================================================================

-- 1. Audit Trail (GET /api/audit)
CREATE INDEX idx_audit_waktu_id ON audit_trail (waktu, id_aktivitas);
CREATE INDEX idx_audit_pengguna_waktu ON audit_trail (id_pengguna, waktu);
CREATE INDEX idx_audit_jenis_waktu ON audit_trail (jenis_aktivitas, waktu);

-- 2. Penugasan & Riwayat (GET /api/penugasan)
CREATE INDEX idx_penugasan_pemberi_tgl ON penugasan (id_pemberi, tgl_penugasan);
CREATE INDEX idx_penugasan_pemberi_status_tgl ON penugasan (id_pemberi, status, tgl_penugasan);
CREATE INDEX idx_penugasan_penerima_status_tgl ON penugasan (id_penerima, status, tgl_penugasan);
CREATE INDEX idx_penugasan_asal_status ON penugasan (id_penugasan_asal, status);
CREATE INDEX idx_delegasi_penugasan_id ON delegasi_penugasan (id_penugasan, id_delegasi);
CREATE INDEX idx_riwayat_penugasan_waktu ON riwayat_penugasan (id_penugasan, waktu_perubahan);

-- 3. Logbook Harian (GET /api/logbook/worksheet)
CREATE INDEX idx_logbook_user_tgl ON logbook (id_pengguna, tgl_kegiatan);

-- 4. Pembersihan Log Dummy Hasil Load Test (OPSIONAL — jalankan manual bila perlu)
-- Menghapus log LOGIN massal yang menumpuk sambil mempertahankan 1 log LOGIN terakhir per pengguna
-- dan seluruh catatan audit operasional/bisnis lainnya.
--
-- DELETE a FROM audit_trail a
-- LEFT JOIN (
--     SELECT id_pengguna, MAX(id_aktivitas) AS latest_login_id
--     FROM audit_trail
--     WHERE jenis_aktivitas = 'LOGIN'
--     GROUP BY id_pengguna
-- ) keep_row ON keep_row.latest_login_id = a.id_aktivitas
-- WHERE a.jenis_aktivitas = 'LOGIN'
--   AND keep_row.latest_login_id IS NULL;
