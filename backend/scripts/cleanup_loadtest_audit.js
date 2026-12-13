/**
 * Skrip Aman Pembersihan Log Dummy Hasil Load Test pada Tabel audit_trail.
 *
 * Cara pakai:
 *   node scripts/cleanup_loadtest_audit.js --dry-run   (cek jumlah baris tanpa menghapus)
 *   node scripts/cleanup_loadtest_audit.js             (hapus log LOGIN duplikat, sisakan 1 terbaru per user)
 *
 * Seluruh log operasional/bisnis (CREATE_PENUGASAN, DELEGASI, LOGBOOK, KEPANITIAAN, dll.)
 * TIDAK AKAN disentuh.
 */
const path = require("path");
process.chdir(path.resolve(__dirname, ".."));
const db = require("../config/database");

const isDryRun = process.argv.includes("--dry-run");

(async () => {
    try {
        const [[beforeStats]] = await db.execute(
            `SELECT COUNT(*) AS total_all,
                    SUM(CASE WHEN jenis_aktivitas = 'LOGIN' THEN 1 ELSE 0 END) AS total_login
             FROM audit_trail`
        );

        const [[deletable]] = await db.execute(
            `SELECT COUNT(*) AS to_delete
             FROM audit_trail a
             LEFT JOIN (
                 SELECT id_pengguna, MAX(id_aktivitas) AS latest_login_id
                 FROM audit_trail
                 WHERE jenis_aktivitas = 'LOGIN'
                 GROUP BY id_pengguna
             ) keep_row ON keep_row.latest_login_id = a.id_aktivitas
             WHERE a.jenis_aktivitas = 'LOGIN'
               AND keep_row.latest_login_id IS NULL`
        );

        console.log(`Total audit_trail saat ini : ${beforeStats.total_all} (LOGIN: ${beforeStats.total_login})`);
        console.log(`Log LOGIN duplikat terdeteksi: ${deletable.to_delete}`);

        if (isDryRun) {
            console.log("[DRY-RUN] Tidak ada baris yang dihapus.");
        } else if (Number(deletable.to_delete) > 0) {
            const [res] = await db.execute(
                `DELETE a FROM audit_trail a
                 LEFT JOIN (
                     SELECT id_pengguna, MAX(id_aktivitas) AS latest_login_id
                     FROM audit_trail
                     WHERE jenis_aktivitas = 'LOGIN'
                     GROUP BY id_pengguna
                 ) keep_row ON keep_row.latest_login_id = a.id_aktivitas
                 WHERE a.jenis_aktivitas = 'LOGIN'
                   AND keep_row.latest_login_id IS NULL`
            );
            console.log(`Berhasil menghapus ${res.affectedRows} log LOGIN duplikat hasil uji beban.`);
        } else {
            console.log("Tidak ada log LOGIN duplikat yang perlu dibersihkan.");
        }
    } finally {
        await db.end();
    }
})().catch((err) => {
    console.error("Gagal membersihkan log audit:", err);
    process.exit(1);
});
