const db = require("../config/database");
const { getRejectedUserIdsForTask, evaluateDelegationState } = require("../services/delegationService");
const {
    getSpkCandidates,
    calculateWorkloadMetrics,
    OVERLOAD_INDEX_THRESHOLD,
    OVERLOAD_ACTIVE_TASK_THRESHOLD,
} = require("../services/rbacScopeService");

const SPK_CRITERIA = [
    { key: "beban_kerja", nama: "Beban kerja", bobot: 45 },
    { key: "ketersediaan", nama: "Konflik tenggat", bobot: 30 },
    { key: "rekam_jejak", nama: "Rekam jejak", bobot: 25 },
];
const DEADLINE_WINDOW_DAYS = 3;
const DAY_MS = 86_400_000;
const PRIORITY_POINTS = {
    rendah: 1,
    normal: 1,
    sedang: 2,
    penting: 2,
    tinggi: 3,
    mendesak: 3,
};
const PRIORITY_ALIAS_MAP = {
    rendah: "normal",
    normal: "normal",
    sedang: "penting",
    penting: "penting",
    tinggi: "mendesak",
    mendesak: "mendesak",
};
const NEUTRAL_SCORE = 0.5;

function buildInClause(ids) {
    if (!ids.length) return { clause: "(0)", params: [] };
    return { clause: `(${ids.map(() => "?").join(",")})`, params: ids };
}

function dateDay(value) {
    if (!value) return null;
    // MySQL DATE values are calendar dates, so ignore timezone offsets between days.
    if (value instanceof Date) return Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()) / DAY_MS;
    const iso = String(value).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const parsed = new Date(`${iso}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso
        ? parsed.getTime() / DAY_MS
        : null;
}

function remainingWork(tasks) {
    return tasks.reduce((sum, task) => {
        const priority = PRIORITY_POINTS[String(task.prioritas || "").toLowerCase()] ?? 2;
        const progress = Math.max(0, Math.min(100, Number(task.persen_progres) || 0));
        return sum + priority * (1 - progress / 100);
    }, 0);
}

async function loadCandidatesWithMetrics(actor, { excludedTaskId = null, includeAttendance = false, rejectedIds = [] } = {}) {
    const rejected = new Set(rejectedIds);
    const candidates = (await getSpkCandidates(actor)).filter((candidate) => !rejected.has(candidate.id_pengguna));
    if (!candidates.length) return [];

    const ids = candidates.map((c) => c.id_pengguna);
    const inIds = buildInClause(ids);

    const [tasks] = await db.execute(
        `SELECT id_penugasan, id_penerima, id_kepanitiaan, prioritas, tenggat, status,
                persen_progres, tgl_selesai
         FROM penugasan
         WHERE id_penerima IN ${inIds.clause}`,
        inIds.params,
    );

    let presensiRows = [];
    if (includeAttendance) {
        const emails = candidates.map((c) => String(c.username || "").toLowerCase()).filter(Boolean);
        const inEmails = buildInClause(emails);
        [presensiRows] = await db.execute(
            `SELECT id_pengguna, email, event_wajib, event_selesai
             FROM presensi
             WHERE (id_pengguna IN ${inIds.clause} OR LOWER(email) IN ${inEmails.clause})
               AND tgl_sesi >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)`,
            [...inIds.params, ...inEmails.params],
        );
    }

    return candidates.map((cand) => {
        const empTasks = tasks.filter((t) => Number(t.id_penerima) === cand.id_pengguna && Number(t.id_penugasan) !== excludedTaskId);
        const activeTasks = empTasks.filter((t) => ["Ditugaskan", "Diterima", "Dikerjakan"].includes(t.status));
        const completedTasks = empTasks.filter((t) => ["Selesai", "Diverifikasi"].includes(t.status));
        const datedCompletions = completedTasks
            .map((task) => ({ completed: dateDay(task.tgl_selesai), due: dateDay(task.tenggat) }))
            .filter(({ completed, due }) => completed !== null && due !== null);
        const onTimeTasks = datedCompletions.filter(({ completed, due }) => completed <= due);
        const workload = calculateWorkloadMetrics(activeTasks);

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
            tugas_selesai: completedTasks.length,
            tugas_dengan_riwayat: datedCompletions.length,
            tugas_tepat_waktu: onTimeTasks.length,
            workload,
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
        const enriched = await loadCandidatesWithMetrics(req.user, { includeAttendance: true });
        const data = enriched
            .map((item) => ({
                id_pengguna: item.id_pengguna,
                nama: item.nama,
                username: item.username,
                nama_role: item.nama_role,
                nama_jabatan: item.nama_jabatan,
                nama_unit: item.nama_unit,
                tugas_aktif: item.workload.tugas_aktif,
                tugas_aktif_kepanitiaan: item.workload.tugas_aktif_kepanitiaan,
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
 * Body: { tenggat, prioritas?, id_penugasan? } atau { id_penugasan_delegasi, tenggat? }
 * UC-19: Mengurutkan calon penerima tugas dengan Simple Additive Weighting.
 */
async function hitungRekomendasi(req, res) {
    const { id_penugasan, id_penugasan_delegasi, deskripsi } = req.body || {};
    let { prioritas = "Sedang", tenggat } = req.body || {};
    const excludedTaskId = id_penugasan == null ? null : Number(id_penugasan);
    const delegationTaskId = id_penugasan_delegasi == null ? null : Number(id_penugasan_delegasi);
    if ([excludedTaskId, delegationTaskId].some((id) => id !== null && (!Number.isSafeInteger(id) || id <= 0))) {
        return res.status(400).json({ message: "ID penugasan tidak valid." });
    }
    if (excludedTaskId !== null && delegationTaskId !== null) {
        return res.status(400).json({ message: "Pilih satu konteks penugasan untuk rekomendasi." });
    }

    try {
        let rejectedIds = [];
        if (delegationTaskId !== null) {
            const actor = req.user;
            const [[task]] = await db.execute(
                `SELECT id_pemberi, id_penerima, status, prioritas, DATE_FORMAT(tenggat, '%Y-%m-%d') AS tenggat
                 FROM penugasan
                 WHERE id_penugasan = ? AND id_kepanitiaan IS NULL AND (id_pemberi = ? OR id_penerima = ?)`,
                [delegationTaskId, actor.id_pengguna, actor.id_pengguna],
            );
            if (!task) {
                return res.status(404).json({ message: "Penugasan untuk delegasi tidak ditemukan." });
            }
            const [children] = await db.execute("SELECT status FROM penugasan WHERE id_penugasan_asal = ?", [delegationTaskId]);
            const delegationState = evaluateDelegationState(task, actor, children);
            if (!delegationState.can_delegate) {
                return res.status(409).json({ message: delegationState.lock_reason || "Tugas belum dapat didelegasikan." });
            }
            prioritas = task.prioritas || "Sedang";
            tenggat = tenggat ?? task.tenggat;
            rejectedIds = await getRejectedUserIdsForTask(db, delegationTaskId);
        }

        const normalizedPriority = PRIORITY_ALIAS_MAP[String(prioritas || "penting").trim().toLowerCase()];
        if (!normalizedPriority) {
            return res.status(400).json({ message: "Prioritas harus bernilai Normal, Penting, atau Mendesak." });
        }
        const targetDay = dateDay(tenggat);
        if (typeof tenggat !== "string" || tenggat.length !== 10 || targetDay === null) {
            return res.status(400).json({ message: "Tenggat waktu harus berupa tanggal yang valid (YYYY-MM-DD)." });
        }

        if (excludedTaskId !== null) {
            const [[ownedTask]] = await db.execute(
                "SELECT id_penugasan FROM penugasan WHERE id_penugasan = ? AND id_pemberi = ? AND id_kepanitiaan IS NULL",
                [excludedTaskId, req.user.id_pengguna],
            );
            if (!ownedTask) {
                return res.status(404).json({ message: "Penugasan yang akan diubah tidak ditemukan." });
            }
        }

        const enriched = await loadCandidatesWithMetrics(req.user, { excludedTaskId, rejectedIds });
        if (enriched.length === 0) {
            return res.json({
                rekomendasi: [],
                kriteria: SPK_CRITERIA,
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
                const current = item.workload;
                const projectedWorkload = calculateWorkloadMetrics([...item.activeTasks, simulatedTask]);
                const workloadCost = remainingWork(item.activeTasks);
                const conflicts = item.activeTasks.filter((task) => {
                    const day = dateDay(task.tenggat);
                    return day !== null && Math.abs(day - targetDay) <= DEADLINE_WINDOW_DAYS;
                }).length;
                const onTimeRate = item.tugas_dengan_riwayat
                    ? item.tugas_tepat_waktu / item.tugas_dengan_riwayat
                    : NEUTRAL_SCORE;
                // Positively oriented scores in [0, 1]. Zero cost receives the maximum value.
                const scores = {
                    beban_kerja: 1 / (1 + workloadCost),
                    ketersediaan: 1 / (1 + conflicts),
                    rekam_jejak: onTimeRate,
                };
                const score = SPK_CRITERIA.reduce((sum, criterion) => sum + scores[criterion.key] * criterion.bobot, 0);
                const regularCount = current.tugas_aktif - current.tugas_aktif_kepanitiaan;
                const deadlineReason = conflicts
                    ? `${conflicts} konflik tenggat (±${DEADLINE_WINDOW_DAYS} hari)`
                    : "tanpa konflik tenggat";

                return {
                    id_pengguna: item.id_pengguna,
                    nama: item.nama,
                    username: item.username,
                    nama_role: item.nama_role,
                    nama_jabatan: item.nama_jabatan,
                    nama_unit: item.nama_unit,
                    tugas_aktif: current.tugas_aktif,
                    tugas_aktif_kepanitiaan: current.tugas_aktif_kepanitiaan,
                    tugas_selesai: item.tugas_selesai,
                    konflik_tenggat: conflicts,
                    indeks_beban_saat_ini: current.indeks_beban,
                    indeks_beban_proyeksi: projectedWorkload.indeks_beban,
                    kategori_beban: current.kategori_beban,
                    ketersediaan_persen: current.ketersediaan_persen,
                    is_overload: current.is_overload || projectedWorkload.is_overload,
                    overload_saat_ini: current.is_overload,
                    overload_proyeksi: projectedWorkload.is_overload,
                    skor_kelayakan: score,
                    rincian_skor: Object.fromEntries(
                        SPK_CRITERIA.map(({ key }) => [key, Number((scores[key] * 100).toFixed(1))]),
                    ),
                    alasan_rekomendasi: `${regularCount} tugas reguler aktif, ${current.tugas_aktif_kepanitiaan} tugas Kepanitiaan aktif, ${deadlineReason}.`,
                };
            })
            .sort((a, b) => b.skor_kelayakan - a.skor_kelayakan
                || a.nama.localeCompare(b.nama, "id") || a.id_pengguna - b.id_pengguna)
            .map((item, idx) => ({
                ...item,
                peringkat: idx + 1,
                skor_kelayakan: Number(item.skor_kelayakan.toFixed(1)),
            }));

        return res.json({
            input: {
                ...(typeof deskripsi === "string" && { deskripsi: deskripsi.trim() }),
                prioritas: normalizedPriority,
                tenggat,
            },
            kriteria: SPK_CRITERIA,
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
