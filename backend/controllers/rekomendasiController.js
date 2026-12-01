const db = require("../config/database");
const {
    getSpkCandidates,
    calculateWorkloadMetrics,
    OVERLOAD_INDEX_THRESHOLD,
    OVERLOAD_ACTIVE_TASK_THRESHOLD,
} = require("../services/rbacScopeService");

const SPK_WEIGHTS = {
    bebanKerja: 0.4,       // 40% - Keringanan beban kerja saat ini
    ketersediaan: 0.25,    // 25% - Kapasitas & kelonggaran jadwal tenggat
    rekamJejak: 0.2,       // 20% - Rasio penyelesaian & ketepatan waktu
    kesesuaian: 0.15,      // 15% - Relevansi tupoksi/jabatan & kehadiran presensi
};

function buildInClause(ids) {
    if (!ids.length) return { clause: "(0)", params: [] };
    return { clause: `(${ids.map(() => "?").join(",")})`, params: ids };
}

function computeKeywordMatchScore(deskripsi, tupoksiList, jabatan, unit) {
    const text = String(deskripsi || "").toLowerCase();
    const tokens = text
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 4);

    if (tokens.length === 0) return 65;

    const corpus = `${jabatan || ""} ${unit || ""} ${tupoksiList.join(" ")}`.toLowerCase();
    let matched = 0;
    const uniqueTokens = Array.from(new Set(tokens));
    for (const token of uniqueTokens) {
        if (corpus.includes(token)) matched += 1;
    }

    const ratio = matched / uniqueTokens.length;
    return Math.round(55 + Math.min(45, ratio * 90));
}

async function loadCandidatesWithMetrics(actor) {
    const candidates = await getSpkCandidates(actor);
    if (!candidates.length) return [];

    const ids = candidates.map((c) => c.id_pengguna);
    const inIds = buildInClause(ids);

    const [tasks] = await db.execute(
        `SELECT id_penugasan, id_penerima, deskripsi, prioritas, tenggat, status,
                persen_progres, tgl_penugasan, tgl_selesai
         FROM penugasan
         WHERE id_penerima IN ${inIds.clause}`,
        inIds.params,
    );

    const jabatanIds = Array.from(new Set(candidates.map((c) => c.id_jabatan)));
    const inJabatan = buildInClause(jabatanIds);
    const [tupoksiRows] = await db.execute(
        `SELECT id_jabatan, uraian_tupoksi FROM tupoksi WHERE id_jabatan IN ${inJabatan.clause} AND aktif = TRUE`,
        inJabatan.params,
    );

    const emails = candidates.map((c) => String(c.username || "").toLowerCase()).filter(Boolean);
    const inEmails = buildInClause(emails);
    const [presensiRows] = await db.execute(
        `SELECT id_pengguna, email, status_sesi, event_wajib, event_selesai
         FROM presensi
         WHERE (id_pengguna IN ${inIds.clause} OR LOWER(email) IN ${inEmails.clause})
           AND tgl_sesi >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)`,
        [...inIds.params, ...inEmails.params],
    );

    return candidates.map((cand) => {
        const empTasks = tasks.filter((t) => Number(t.id_penerima) === cand.id_pengguna);
        const activeTasks = empTasks.filter((t) => ["Ditugaskan", "Diterima", "Dikerjakan"].includes(t.status));
        const completedTasks = empTasks.filter((t) => ["Selesai", "Diverifikasi"].includes(t.status));
        const onTimeTasks = completedTasks.filter((t) => !t.tenggat || !t.tgl_selesai || t.tgl_selesai <= t.tenggat);
        const workload = calculateWorkloadMetrics(activeTasks);

        const empTupoksi = tupoksiRows
            .filter((tp) => Number(tp.id_jabatan) === cand.id_jabatan)
            .map((tp) => tp.uraian_tupoksi);

        const emailLower = String(cand.username || "").toLowerCase();
        const empPresensi = presensiRows.filter(
            (pr) => Number(pr.id_pengguna) === cand.id_pengguna || String(pr.email || "").toLowerCase() === emailLower,
        );
        const kehadiranPersen = empPresensi.length
            ? Math.round(
                  empPresensi.reduce((acc, pr) => {
                      const wajib = Math.max(1, Number(pr.event_wajib || 4));
                      return acc + (Number(pr.event_selesai || 0) / wajib) * 100;
                  }, 0) / empPresensi.length,
              )
            : 85;

        return {
            ...cand,
            activeTasks,
            total_tugas: empTasks.length,
            tugas_selesai: completedTasks.length,
            tugas_tepat_waktu: onTimeTasks.length,
            workload,
            tupoksi: empTupoksi,
            kehadiran_persen: kehadiranPersen,
        };
    });
}

/**
 * GET /api/rekomendasi/calon
 * Mengambil daftar calon bawahan sesuai hierarki beserta beban kerja & ketersediaan saat ini.
 */
async function getCalonPenerima(req, res) {
    try {
        const enriched = await loadCandidatesWithMetrics(req.user);
        const data = enriched
            .map((item) => ({
                id_pengguna: item.id_pengguna,
                nama: item.nama,
                username: item.username,
                nama_role: item.nama_role,
                nama_jabatan: item.nama_jabatan,
                nama_unit: item.nama_unit,
                tugas_aktif: item.workload.tugas_aktif,
                tugas_selesai: item.tugas_selesai,
                tugas_mendesak: item.workload.tugas_mendesak,
                indeks_beban: item.workload.indeks_beban,
                kategori_beban: item.workload.kategori_beban,
                ketersediaan_persen: item.workload.ketersediaan_persen,
                is_overload: item.workload.is_overload,
                kehadiran_persen: item.kehadiran_persen,
            }))
            .sort((a, b) => a.indeks_beban - b.indeks_beban || a.tugas_aktif - b.tugas_aktif);

        return res.json({
            data,
            ambangBatas: {
                indeksOverload: OVERLOAD_INDEX_THRESHOLD,
                tugasAktifOverload: OVERLOAD_ACTIVE_TASK_THRESHOLD,
            },
        });
    } catch (error) {
        console.error("[rekomendasiController] Gagal memuat calon penerima:", error);
        return res.status(500).json({ message: "Gagal memuat daftar calon penerima tugas." });
    }
}

/**
 * POST /api/rekomendasi
 * Body: { deskripsi, prioritas, tenggat }
 * UC-19: Menghitung skor kelayakan calon penerima tugas (SPK Weighted Scoring)
 */
async function hitungRekomendasi(req, res) {
    const { deskripsi, prioritas = "Sedang", tenggat } = req.body || {};

    if (typeof deskripsi !== "string" || !deskripsi.trim()) {
        return res.status(400).json({ message: "Deskripsi penugasan wajib diisi untuk analisis SPK." });
    }

    const validPriorities = ["Rendah", "Sedang", "Tinggi"];
    const normalizedPriority =
        validPriorities.find((p) => p.toLowerCase() === String(prioritas).toLowerCase()) || null;
    if (!normalizedPriority) {
        return res.status(400).json({ message: "Prioritas harus bernilai Rendah, Sedang, atau Tinggi." });
    }

    if (!tenggat || !/^\d{4}-\d{2}-\d{2}$/.test(String(tenggat))) {
        return res.status(400).json({ message: "Tenggat waktu wajib diisi dengan format YYYY-MM-DD." });
    }

    try {
        const enriched = await loadCandidatesWithMetrics(req.user);
        if (enriched.length === 0) {
            return res.json({
                rekomendasi: [],
                kriteria: SPK_WEIGHTS,
                catatan: "Tidak ditemukan calon bawahan aktif dalam hierarki Anda.",
            });
        }

        const simulatedTask = {
            prioritas: normalizedPriority,
            tenggat,
            persen_progres: 0,
        };

        const ranked = enriched
            .map((item) => {
                // Simulasikan beban jika tugas baru diberikan ke calon ini
                const projectedWorkload = calculateWorkloadMetrics([...item.activeTasks, simulatedTask]);
                const current = item.workload;

                // 1. Skor Keringanan Beban (0-100): semakin rendah indeks beban, semakin tinggi skor
                const skorBeban = Math.max(5, Math.min(100, 100 - current.indeks_beban));

                // 2. Skor Ketersediaan (0-100): memperhitungkan tugas aktif & konflik tenggat dekat
                const nearDeadlineConflict = item.activeTasks.filter((t) => {
                    if (!t.tenggat) return false;
                    const diff = Math.abs(new Date(t.tenggat) - new Date(tenggat)) / (1000 * 60 * 60 * 24);
                    return diff <= 3;
                }).length;
                const skorKetersediaan = Math.max(
                    10,
                    Math.min(100, 100 - current.tugas_aktif * 15 - nearDeadlineConflict * 12),
                );

                // 3. Skor Rekam Jejak Penyelesaian (0-100)
                const totalEvaluated = item.tugas_selesai + current.tugas_terlambat;
                const onTimeRatio =
                    totalEvaluated > 0 ? item.tugas_tepat_waktu / totalEvaluated : 0.78;
                const skorRekamJejak = Math.round(
                    Math.max(40, Math.min(100, 50 + onTimeRatio * 40 + Math.min(10, item.tugas_selesai * 2))),
                );

                // 4. Skor Kesesuaian Tupoksi & Kehadiran (0-100)
                const keywordScore = computeKeywordMatchScore(
                    deskripsi,
                    item.tupoksi,
                    item.nama_jabatan,
                    item.nama_unit,
                );
                const skorKesesuaian = Math.round(keywordScore * 0.65 + item.kehadiran_persen * 0.35);

                // Total skor tertimbang
                let skorKelayakan =
                    skorBeban * SPK_WEIGHTS.bebanKerja +
                    skorKetersediaan * SPK_WEIGHTS.ketersediaan +
                    skorRekamJejak * SPK_WEIGHTS.rekamJejak +
                    skorKesesuaian * SPK_WEIGHTS.kesesuaian;

                // Penalti jika calon sudah Overload atau menjadi Overload jika ditambah tugas ini
                const isOverload = current.is_overload || projectedWorkload.is_overload;
                if (current.is_overload) skorKelayakan -= 15;
                else if (projectedWorkload.is_overload) skorKelayakan -= 7;

                skorKelayakan = Number(Math.max(10, Math.min(99, skorKelayakan)).toFixed(1));

                let alasan = "Beban kerja ringan dan ketersediaan tinggi.";
                if (current.is_overload) {
                    alasan = "Peringatan: Pegawai saat ini sudah melebihi batas beban kerja optimal (Overload).";
                } else if (projectedWorkload.is_overload) {
                    alasan = "Menambahkan tugas ini berpotensi membuat beban kerja melampaui batas optimal (Overload).";
                } else if (nearDeadlineConflict > 0) {
                    alasan = `Tersedia, namun memiliki ${nearDeadlineConflict} tugas aktif dengan tenggat berdekatan.`;
                } else if (skorBeban >= 75) {
                    alasan = "Sangat direkomendasikan — beban tugas ringan, tidak ada konflik tenggat, dan siap ditugaskan.";
                }

                return {
                    id_pengguna: item.id_pengguna,
                    nama: item.nama,
                    username: item.username,
                    nama_role: item.nama_role,
                    nama_jabatan: item.nama_jabatan,
                    nama_unit: item.nama_unit,
                    tugas_aktif: current.tugas_aktif,
                    tugas_selesai: item.tugas_selesai,
                    indeks_beban_saat_ini: current.indeks_beban,
                    indeks_beban_proyeksi: projectedWorkload.indeks_beban,
                    kategori_beban: current.kategori_beban,
                    ketersediaan_persen: current.ketersediaan_persen,
                    is_overload: isOverload,
                    overload_saat_ini: current.is_overload,
                    overload_proyeksi: projectedWorkload.is_overload,
                    skor_kelayakan: skorKelayakan,
                    rincian_skor: {
                        beban_kerja: Math.round(skorBeban),
                        ketersediaan: Math.round(skorKetersediaan),
                        rekam_jejak: Math.round(skorRekamJejak),
                        kesesuaian: Math.round(skorKesesuaian),
                    },
                    alasan_rekomendasi: alasan,
                };
            })
            .sort((a, b) => {
                // Non-overload diprioritaskan di atas overload jika skor mirip, lalu urut skor tertinggi
                if (a.overload_saat_ini !== b.overload_saat_ini) return a.overload_saat_ini ? 1 : -1;
                return b.skor_kelayakan - a.skor_kelayakan || a.indeks_beban_saat_ini - b.indeks_beban_saat_ini;
            })
            .map((item, idx) => ({
                peringkat: idx + 1,
                ...item,
            }));

        return res.json({
            input: {
                deskripsi: deskripsi.trim(),
                prioritas: normalizedPriority,
                tenggat,
            },
            kriteria: [
                { nama: "Keringanan Beban Kerja", bobot: 40 },
                { nama: "Ketersediaan & Kelonggaran Tenggat", bobot: 25 },
                { nama: "Rekam Jejak Penyelesaian", bobot: 20 },
                { nama: "Kesesuaian Tupoksi & Kehadiran", bobot: 15 },
            ],
            catatan:
                "Rekomendasi SPK bersifat saran pendukung keputusan. Pimpinan tetap memiliki wewenang penuh menentukan penerima penugasan.",
            rekomendasi: ranked,
        });
    } catch (error) {
        console.error("[rekomendasiController] Gagal menghitung rekomendasi SPK:", error);
        return res.status(500).json({ message: "Gagal menghitung rekomendasi penerima tugas." });
    }
}

module.exports = {
    getCalonPenerima,
    hitungRekomendasi,
};
