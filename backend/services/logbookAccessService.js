/**
 * Single Source of Truth — Otorisasi Akses & Validasi Logbook Lintas Role (Refactor 7F-2)
 * Digunakan seragam oleh:
 *   - GET   /api/logbook/monitoring (dan alias /dekan-assigned)
 *   - GET   /api/logbook/:id (dan bukti lampiran)
 *   - PATCH /api/logbook/:id/validate
 */

function isWakilDekan(user) {
    if (!user) return false;
    const role = String(user.nama_role || "").trim();
    const jabatan = String(user.nama_jabatan || user.jabatan || user.position || "").trim();
    return role === "Dekan / Wakil Dekan" && /wakil dekan/i.test(jabatan);
}

function isDekanOnly(user) {
    if (!user) return false;
    const role = String(user.nama_role || "").trim();
    return role === "Dekan / Wakil Dekan" && !isWakilDekan(user);
}

function isKepalaKantor(user) {
    return Boolean(user && String(user.nama_role || "").trim() === "Kepala Kantor");
}

function isKasi(user) {
    return Boolean(user && String(user.nama_role || "").trim() === "Kasi");
}

function isSuperadmin(user) {
    return Boolean(user && String(user.nama_role || "").trim() === "Superadmin");
}

/**
 * Menentukan apakah `viewer` berhak MEMVALIDASI (Setujui / Tolak / Tolak Fatal) `logbook`.
 * Catatan:
 * - Dekan & Tendik selalu false (read-only / bukan validator).
 * - Wakil Dekan I & II: hanya logbook milik Kepala Kantor (kedua Wadek berwenang).
 * - Kepala Kantor: logbook milik Kasi aktif (atau bawahan langsung).
 * - Kasi: logbook milik Tendik bawahan langsungnya saja (anti-IDOR ketat).
 */
function canValidateLogbook(viewer, logbook) {
    if (!viewer || !logbook) return false;
    if (viewer.status_akun && viewer.status_akun !== "aktif") return false;

    const viewerId = Number(viewer.id_pengguna ?? viewer.id);
    const ownerId = Number(logbook.id_pengguna ?? logbook.idPemilik);
    if (!viewerId || !ownerId || viewerId === ownerId) return false;

    // Dekan, Superadmin, Tendik, Dosen tidak memvalidasi logbook kegiatan harian
    if (isDekanOnly(viewer) || isSuperadmin(viewer)) return false;

    const ownerRole = String(logbook.role_pemilik ?? logbook.owner_role ?? logbook.roleBawahan ?? "").trim();
    const ownerAtasan = Number(logbook.owner_atasan ?? logbook.id_atasan ?? 0);
    const activeReviewer = Number(logbook.id_peninjau_aktif ?? 0);
    const taskGiver = Number(logbook.id_pemberi_penugasan ?? logbook.task_giver ?? 0);

    if (isWakilDekan(viewer)) {
        return ownerRole === "Kepala Kantor";
    }

    if (isKepalaKantor(viewer)) {
        return ownerRole === "Kasi" || ownerAtasan === viewerId;
    }

    if (isKasi(viewer)) {
        if (ownerRole !== "Tendik") return false;
        return ownerAtasan === viewerId || activeReviewer === viewerId || taskGiver === viewerId;
    }

    return false;
}

/**
 * Menentukan apakah `viewer` berhak MELIHAT detail & lampiran `logbook`.
 * Selalu konsisten 100% dengan `getAccessibleLogbookScopeSql`.
 */
function canViewLogbook(viewer, logbook) {
    if (!viewer || !logbook) return false;
    if (viewer.status_akun && viewer.status_akun !== "aktif") return false;

    const viewerId = Number(viewer.id_pengguna ?? viewer.id);
    const ownerId = Number(logbook.id_pengguna ?? logbook.idPemilik);
    if (!viewerId || !ownerId) return false;

    // Pemilik logbook selalu boleh melihat logbook miliknya sendiri
    if (viewerId === ownerId) return true;

    // Logbook kepanitiaan: Ketua memeriksa anggota, Superadmin memeriksa Ketua
    if (logbook.id_kepanitiaan) {
        if (logbook.jabatan_kepanitiaan === "Ketua") {
            return isSuperadmin(viewer);
        }
        return Number(logbook.id_ketua_kepanitiaan) === viewerId;
    }

    const ownerRole = String(logbook.role_pemilik ?? logbook.owner_role ?? logbook.roleBawahan ?? "").trim();
    const ownerAtasan = Number(logbook.owner_atasan ?? logbook.id_atasan ?? 0);
    const activeReviewer = Number(logbook.id_peninjau_aktif ?? 0);
    const taskGiver = Number(logbook.id_pemberi_penugasan ?? logbook.task_giver ?? 0);
    const hasReviewed = Boolean(Number(logbook.has_reviewed_by_supervisor || 0));

    if (isSuperadmin(viewer)) return true;

    if (isDekanOnly(viewer)) {
        return ["Kepala Kantor", "Kasi", "Tendik"].includes(ownerRole);
    }

    if (isWakilDekan(viewer)) {
        return ["Kepala Kantor", "Kasi", "Tendik"].includes(ownerRole);
    }

    if (isKepalaKantor(viewer)) {
        return ["Kasi", "Tendik"].includes(ownerRole) || ownerAtasan === viewerId;
    }

    if (isKasi(viewer)) {
        if (ownerRole !== "Tendik") return false;
        return (
            ownerAtasan === viewerId ||
            activeReviewer === viewerId ||
            taskGiver === viewerId ||
            hasReviewed
        );
    }

    return false;
}

/**
 * Membangun klausa WHERE SQL cakupan bawahan untuk GET /api/logbook/monitoring.
 * Alias tabel yang diasumsikan:
 *   l = logbook, p = pengguna (pemilik), ownerRole = role (pemilik)
 */
function getAccessibleLogbookScopeSql(viewer) {
    const viewerId = Number(viewer?.id_pengguna ?? viewer?.id);
    if (!viewer || !viewerId || (viewer.status_akun && viewer.status_akun !== "aktif")) {
        return { clause: "1 = 0", params: [], mode: "none" };
    }

    if (isDekanOnly(viewer)) {
        // Dekan: pure monitoring read-only — hanya logbook yang sudah tervalidasi di bawah Wadek
        return {
            clause: "ownerRole.nama_role IN ('Kepala Kantor', 'Kasi', 'Tendik') AND l.status = 'divalidasi'",
            params: [],
            mode: "dekan_readonly",
        };
    }

    if (isWakilDekan(viewer)) {
        // Wakil Dekan I & II: antrean pending khusus Kepala Kantor + monitoring logbook sudah tervalidasi
        return {
            clause: `ownerRole.nama_role IN ('Kepala Kantor', 'Kasi', 'Tendik')
                     AND (l.status = 'divalidasi' OR (ownerRole.nama_role = 'Kepala Kantor' AND l.status IN ('diajukan', 'direview', 'perlu_revisi', 'dikembalikan')))`,
            params: [],
            mode: "wadek_validator",
        };
    }

    if (isKepalaKantor(viewer)) {
        // Kepala Kantor: antrean pending Kasi (+ bawahan langsung) & monitoring Tendik yang sudah tervalidasi
        return {
            clause: `(
                (ownerRole.nama_role = 'Kasi' AND l.status IN ('diajukan', 'direview', 'perlu_revisi', 'divalidasi', 'dikembalikan'))
                OR (p.id_atasan = ? AND l.status IN ('diajukan', 'direview', 'perlu_revisi', 'divalidasi', 'dikembalikan'))
                OR (ownerRole.nama_role = 'Tendik' AND l.status = 'divalidasi')
            )`,
            params: [viewerId],
            mode: "kakantor_validator",
        };
    }

    if (isKasi(viewer)) {
        // Kasi: anti-IDOR ketat — hanya staf Tendik bawahan langsungnya sendiri
        return {
            clause: `ownerRole.nama_role = 'Tendik'
                     AND (p.id_atasan = ? OR l.id_peninjau_aktif = ?)
                     AND l.status IN ('diajukan', 'direview', 'perlu_revisi', 'divalidasi', 'dikembalikan')`,
            params: [viewerId, viewerId],
            mode: "kasi_validator",
        };
    }

    if (isSuperadmin(viewer)) {
        return {
            clause: "ownerRole.nama_role IN ('Kepala Kantor', 'Kasi', 'Tendik') AND l.status IN ('diajukan', 'direview', 'perlu_revisi', 'divalidasi', 'dikembalikan')",
            params: [],
            mode: "superadmin_readonly",
        };
    }

    return { clause: "1 = 0", params: [], mode: "none" };
}

module.exports = {
    isWakilDekan,
    isDekanOnly,
    isKepalaKantor,
    isKasi,
    isSuperadmin,
    canValidateLogbook,
    canViewLogbook,
    getAccessibleLogbookScopeSql,
};
