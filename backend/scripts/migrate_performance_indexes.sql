CREATE INDEX idx_audit_waktu_id ON audit_trail (waktu, id_aktivitas);
CREATE INDEX idx_audit_pengguna_waktu ON audit_trail (id_pengguna, waktu);
CREATE INDEX idx_audit_jenis_waktu ON audit_trail (jenis_aktivitas, waktu);

CREATE INDEX idx_penugasan_pemberi_tgl ON penugasan (id_pemberi, tgl_penugasan);
CREATE INDEX idx_penugasan_pemberi_status_tgl ON penugasan (id_pemberi, status, tgl_penugasan);
CREATE INDEX idx_penugasan_penerima_status_tgl ON penugasan (id_penerima, status, tgl_penugasan);
CREATE INDEX idx_penugasan_asal_status ON penugasan (id_penugasan_asal, status);
CREATE INDEX idx_delegasi_penugasan_id ON delegasi_penugasan (id_penugasan, id_delegasi);
CREATE INDEX idx_riwayat_penugasan_waktu ON riwayat_penugasan (id_penugasan, waktu_perubahan);

CREATE INDEX idx_logbook_user_tgl ON logbook (id_pengguna, tgl_kegiatan);
