const db = require("../config/database");

/**
 * Ambil seluruh pegawai aktif beserta relasi hierarki untuk keperluan kalkulasi RBAC scope.
 */
async function fetchAllActiveUsers(connection = null) {
    const executor = connection || db;
    const [rows] = await executor.execute(
        `SELECT p.id_pengguna, p.nama, p.username, p.jenis_pengguna, p.status_akun,
                p.id_role, p.id_jabatan, p.id_unit, p.id_atasan,
                r.nama_role, j.nama_jabatan, u.nama_unit, u.id_induk, u.kode_unit
         FROM pengguna p
         INNER JOIN \`role\` r ON r.id_role = p.id_role
         INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
         WHERE p.status_akun = 'aktif'
         ORDER BY p.nama ASC`,
    );
    return rows.map((row) => ({
        ...row,
        id_pengguna: Number(row.id_pengguna),
        id_role: Number(row.id_role),
        id_jabatan: Number(row.id_jabatan),
        id_unit: Number(row.id_unit),
        id_atasan: row.id_atasan ? Number(row.id_atasan) : null,
        id_induk: row.id_induk ? Number(row.id_induk) : null,
    }));
}

/**
 * Traversal rekursif (BFS) untuk menemukan seluruh bawahan (langsung maupun tidak langsung)
 * berdasarkan relasi `id_atasan`.
 */
function collectRecursiveSubordinates(allUsers, rootUserId) {
    const bySupervisor = new Map();
    for (const u of allUsers) {
        if (!u.id_atasan) continue;
        if (!bySupervisor.has(u.id_atasan)) bySupervisor.set(u.id_atasan, []);
        bySupervisor.get(u.id_atasan).push(u);
    }

    const visited = new Set([Number(rootUserId)]);
    const result = [];
    const queue = [Number(rootUserId)];

    while (queue.length > 0) {
        const currentId = queue.shift();
        const children = bySupervisor.get(currentId) || [];
        for (const child of children) {
            if (!visited.has(child.id_pengguna)) {
                visited.add(child.id_pengguna);
                result.push(child);
                queue.push(child.id_pengguna);
            }
        }
    }

    return result;
}

/**
 * Mengembalikan daftar pegawai yang berada dalam lingkup RBAC aktor (untuk Dashboard, Rekap, Laporan, Disiplin).
 * @param {object} actor - req.user
 * @param {object} options - { includeSelf?: boolean, excludeSuperadmin?: boolean }
 */
async function getScopedEmployees(actor, options = {}, connection = null) {
    const { includeSelf = false, excludeSuperadmin = true } = options;
    const allUsers = await fetchAllActiveUsers(connection);
    const filterBase = (u) => (!excludeSuperadmin || u.nama_role !== "Superadmin");

    if (actor.roleKey === "superadmin" || actor.roleKey === "dekan") {
        return allUsers.filter(filterBase);
    }

    if (actor.roleKey === "kepalaKantor") {
        const subList = collectRecursiveSubordinates(allUsers, actor.id_pengguna);
        const subMap = new Map(subList.map((u) => [u.id_pengguna, u]));

        // Fallback struktural: Kasi dan Tendik pada unit kerja yang sama dengan Kepala Kantor (Kantor FTI)
        for (const u of allUsers) {
            if (u.id_pengguna === actor.id_pengguna || !filterBase(u)) continue;
            if (
                (u.nama_role === "Kasi" || u.nama_role === "Tendik") &&
                (u.id_unit === actor.id_unit || u.id_atasan === actor.id_pengguna)
            ) {
                subMap.set(u.id_pengguna, u);
            }
        }

        if (includeSelf) {
            const self = allUsers.find((u) => u.id_pengguna === actor.id_pengguna);
            if (self) subMap.set(self.id_pengguna, self);
        }

        return Array.from(subMap.values()).filter(filterBase);
    }

    if (actor.roleKey === "kasi") {
        const subList = collectRecursiveSubordinates(allUsers, actor.id_pengguna).filter(
            (u) => u.nama_role === "Tendik" || u.id_atasan === actor.id_pengguna,
        );
        const subMap = new Map(subList.map((u) => [u.id_pengguna, u]));

        if (includeSelf) {
            const self = allUsers.find((u) => u.id_pengguna === actor.id_pengguna);
            if (self) subMap.set(self.id_pengguna, self);
        }

        return Array.from(subMap.values()).filter(filterBase);
    }

    // Tendik & Dosen hanya boleh melihat datanya sendiri
    const self = allUsers.find((u) => u.id_pengguna === actor.id_pengguna);
    return self ? [self] : [];
}

/**
 * Mengembalikan daftar calon penerima tugas untuk SPK (UC-19) sesuai hierarki penugasan.
 */
async function getSpkCandidates(actor, connection = null) {
    const allUsers = await fetchAllActiveUsers(connection);

    return allUsers.filter((u) => {
        if (u.id_pengguna === actor.id_pengguna || u.nama_role === "Superadmin") return false;
        if (actor.roleKey === "dekan") {
            return (
                u.id_atasan === actor.id_pengguna ||
                ["Kepala Kantor", "Kasi"].includes(u.nama_role)
            );
        }
        if (actor.roleKey === "kepalaKantor") {
            return u.id_atasan === actor.id_pengguna || u.nama_role === "Kasi";
        }
        if (actor.roleKey === "kasi") {
            return u.id_atasan === actor.id_pengguna;
        }
        return false;
    });
}

/**
 * Memvalidasi parameter periode / rentang tanggal.
 * Mengembalikan { valid, error, startDate, endDate, periodeLabel }.
 */
function parseAndValidatePeriod({ periode, startDate, endDate }) {
    const isoRegex = /^\d{4}-\d{2}-\d{2}$/;
    const ymRegex = /^\d{4}-\d{2}$/;

    if (startDate || endDate) {
        if (!startDate || !endDate || !isoRegex.test(startDate) || !isoRegex.test(endDate)) {
            return {
                valid: false,
                error: "Format tanggal awal dan tanggal akhir harus YYYY-MM-DD.",
            };
        }
        if (endDate < startDate) {
            return {
                valid: false,
                error: "Tanggal akhir tidak boleh lebih awal dari tanggal awal.",
            };
        }
        return {
            valid: true,
            startDate,
            endDate,
            periodeLabel: `${startDate} s.d. ${endDate}`,
            periodeMonth: startDate.slice(0, 7) === endDate.slice(0, 7) ? startDate.slice(0, 7) : null,
        };
    }

    if (periode && periode !== "semua" && periode !== "all") {
        if (!ymRegex.test(periode)) {
            return {
                valid: false,
                error: "Format periode tidak valid. Gunakan format YYYY-MM (contoh: 2026-11).",
            };
        }
        const [yearStr, monthStr] = periode.split("-");
        const year = Number(yearStr);
        const month = Number(monthStr);
        if (month < 1 || month > 12) {
            return { valid: false, error: "Bulan pada periode tidak valid." };
        }
        const lastDay = new Date(year, month, 0).getDate();
        return {
            valid: true,
            startDate: `${periode}-01`,
            endDate: `${periode}-${String(lastDay).padStart(2, "0")}`,
            periodeLabel: periode,
            periodeMonth: periode,
        };
    }

    return {
        valid: true,
        startDate: null,
        endDate: null,
        periodeLabel: "Semua Periode",
        periodeMonth: null,
    };
}

/**
 * Kalkulasi skor & indeks beban kerja pegawai berdasarkan:
 * - Jumlah penugasan aktif (Ditugaskan, Diterima, Dikerjakan)
 * - Tingkat prioritas (Tinggi=3, Sedang=2, Rendah=1)
 * - Kedekatan tenggat (<=3 hari / lewat=+3, 4-7 hari=+2, 8-14 hari=+1)
 * - Estimasi sisa pekerjaan ((100 - persen_progres)/100)
 */
const OVERLOAD_INDEX_THRESHOLD = 75;
const OVERLOAD_ACTIVE_TASK_THRESHOLD = 5;

function calculateWorkloadMetrics(activeTasks = []) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let rawPoints = 0;
    let urgentCount = 0;
    let overdueCount = 0;
    let highPriorityCount = 0;

    for (const task of activeTasks) {
        const prioLower = String(task.prioritas || "Sedang").toLowerCase();
        const prioWeight = prioLower === "tinggi" ? 3 : prioLower === "rendah" ? 1 : 2;
        if (prioLower === "tinggi") highPriorityCount += 1;

        let deadlineUrgency = 0.5;
        if (task.tenggat) {
            const dueDate = new Date(task.tenggat);
            dueDate.setHours(0, 0, 0, 0);
            const diffDays = Math.ceil((dueDate - today) / (1000 * 60 * 60 * 24));
            if (diffDays < 0) {
                deadlineUrgency = 3.5;
                overdueCount += 1;
                urgentCount += 1;
            } else if (diffDays <= 3) {
                deadlineUrgency = 3;
                urgentCount += 1;
            } else if (diffDays <= 7) {
                deadlineUrgency = 2;
                urgentCount += 1;
            } else if (diffDays <= 14) {
                deadlineUrgency = 1;
            }
        }

        const progress = Math.min(100, Math.max(0, Number(task.persen_progres || 0)));
        const remainingEffort = Math.max(0.2, (100 - progress) / 100);

        // Tiap tugas menyumbang poin beban kerja terukur (skala ~3 s.d. ~18 poin)
        rawPoints += (prioWeight * 3.5 + deadlineUrgency * 2.5) * remainingEffort;
    }

    const indeksBeban = Math.round(Math.min(120, rawPoints * 1.8));
    const tugasAktif = activeTasks.length;
    const isOverload =
        indeksBeban >= OVERLOAD_INDEX_THRESHOLD || tugasAktif >= OVERLOAD_ACTIVE_TASK_THRESHOLD;

    let kategoriBeban = "Ringan";
    if (isOverload) kategoriBeban = "Overload";
    else if (indeksBeban >= 50 || tugasAktif >= 3) kategoriBeban = "Padat";
    else if (indeksBeban >= 20 || tugasAktif >= 1) kategoriBeban = "Optimal";

    return {
        tugas_aktif: tugasAktif,
        tugas_mendesak: urgentCount,
        tugas_terlambat: overdueCount,
        prioritas_tinggi: highPriorityCount,
        poin_beban: Number(rawPoints.toFixed(1)),
        indeks_beban: indeksBeban,
        kategori_beban: kategoriBeban,
        is_overload: isOverload,
        ketersediaan_persen: Math.max(5, Math.min(100, 100 - indeksBeban)),
    };
}

module.exports = {
    fetchAllActiveUsers,
    collectRecursiveSubordinates,
    getScopedEmployees,
    getSpkCandidates,
    parseAndValidatePeriod,
    calculateWorkloadMetrics,
    OVERLOAD_INDEX_THRESHOLD,
    OVERLOAD_ACTIVE_TASK_THRESHOLD,
};
