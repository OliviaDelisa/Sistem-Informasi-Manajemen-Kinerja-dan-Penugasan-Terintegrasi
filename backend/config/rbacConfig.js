/**
 * Single Source of Truth (SSOT) Hierarki Role & Aturan Delegasi (Strict 1-Level Down)
 * Fakultas Teknologi Informasi (FTI) Universitas Andalas
 *
 * Level 1: Dekan -> Hanya ke Level 2 (Wakil Dekan I, Wakil Dekan II)
 * Level 2: Wakil Dekan I & Wakil Dekan II -> Hanya ke Level 3 (Kepala Kantor)
 * Level 3: Kepala Kantor -> Hanya ke Level 4 (Kasi Administrasi & Umum, Kasi Keuangan & Aset)
 * Level 4: Kasi -> Hanya ke Level 5 (Staff / Tendik di bawah seksinya)
 * Level 5: Staff / Tendik -> Pelaksana akhir (Tidak dapat membuat atau mendelegasikan tugas)
 */

const KEPALA_KANTOR_POSITIONS = Object.freeze([
    "Kepala Kantor Sekretariat",
    "Kepala Kantor",
]);

const KASI_POSITIONS = Object.freeze([
    "Kepala Seksi Keuangan dan Aset",
    "Kasi Administrasi dan Umum",
    "Kasi Keuangan dan Aset",
]);

const TENDIK_POSITIONS = Object.freeze([
    "Pengadministrasi Persuratan",
    "Keamanan",
    "Pengelola Keuangan",
    "Teknisi Laboratorium",
    "Pengadministrasi Umum",
    "Pengelola Informasi Akademik",
    "Pengadministrasi Akademik Jurusan Sistem Informasi",
    "Pengadministrasi Akademik Jurusan Sistem Komputer",
    "Pengolah Data dan Informasi Departemen Informatika",
    "Pengadministrasi Akademik",
    "Pengadministrasi Kepegawaian",
    "Staff U&K FTI Unand",
    "Staff A&K FTI Unand",
    "Staf Administrasi dan Umum",
    "Staf Keuangan dan Aset",
]);

const ROLE_HIERARCHY = Object.freeze({
    LEVEL_1_DEKAN: Object.freeze({
        level: 1,
        code: "LEVEL_1_DEKAN",
        roleKey: "dekan",
        dbRoleName: "Dekan / Wakil Dekan",
        label: "Level 1 — Dekan",
        positions: Object.freeze(["Dekan"]),
        canCreateAssignment: true,
        canDelegate: true,
        allowedTargetLevel: 2,
        allowedTargetRoleKeys: Object.freeze(["dekan"]),
        allowedTargetDbRoles: Object.freeze(["Dekan / Wakil Dekan"]),
        allowedTargetPositions: Object.freeze(["Wakil Dekan I", "Wakil Dekan II"]),
        requireDirectSubordinate: false,
        targetLabel: "Wakil Dekan I atau Wakil Dekan II",
    }),
    LEVEL_2_WAKIL_DEKAN: Object.freeze({
        level: 2,
        code: "LEVEL_2_WAKIL_DEKAN",
        roleKey: "dekan",
        dbRoleName: "Dekan / Wakil Dekan",
        label: "Level 2 — Wakil Dekan (Wadek I & Wadek II)",
        positions: Object.freeze(["Wakil Dekan I", "Wakil Dekan II"]),
        canCreateAssignment: true,
        canDelegate: true,
        allowedTargetLevel: 3,
        allowedTargetRoleKeys: Object.freeze(["kepalaKantor"]),
        allowedTargetDbRoles: Object.freeze(["Kepala Kantor"]),
        allowedTargetPositions: KEPALA_KANTOR_POSITIONS,
        requireDirectSubordinate: false,
        targetLabel: "Kepala Kantor Sekretariat",
    }),
    LEVEL_3_KEPALA_KANTOR: Object.freeze({
        level: 3,
        code: "LEVEL_3_KEPALA_KANTOR",
        roleKey: "kepalaKantor",
        dbRoleName: "Kepala Kantor",
        label: "Level 3 — Kepala Kantor Sekretariat",
        positions: KEPALA_KANTOR_POSITIONS,
        canCreateAssignment: true,
        canDelegate: true,
        allowedTargetLevel: 4,
        allowedTargetRoleKeys: Object.freeze(["kasi"]),
        allowedTargetDbRoles: Object.freeze(["Kasi"]),
        allowedTargetPositions: Object.freeze([]),
        requireDirectSubordinate: false,
        targetLabel: "Kasi Administrasi & Umum / Kasi Keuangan & Aset",
    }),
    LEVEL_4_KASI: Object.freeze({
        level: 4,
        code: "LEVEL_4_KASI",
        roleKey: "kasi",
        dbRoleName: "Kasi",
        label: "Level 4 — Kepala Seksi (Kasi)",
        positions: KASI_POSITIONS,
        canCreateAssignment: true,
        canDelegate: true,
        allowedTargetLevel: 5,
        allowedTargetRoleKeys: Object.freeze(["tendik"]),
        allowedTargetDbRoles: Object.freeze(["Tendik"]),
        allowedTargetPositions: Object.freeze([]),
        requireDirectSubordinate: true,
        targetLabel: "Staff / Tendik Seksi",
    }),
    LEVEL_5_STAFF: Object.freeze({
        level: 5,
        code: "LEVEL_5_STAFF",
        roleKey: "tendik",
        dbRoleName: "Tendik",
        label: "Level 5 — Staff / Tenaga Kependidikan (Tendik)",
        positions: TENDIK_POSITIONS,
        canCreateAssignment: false,
        canDelegate: false,
        allowedTargetLevel: null,
        allowedTargetRoleKeys: Object.freeze([]),
        allowedTargetDbRoles: Object.freeze([]),
        allowedTargetPositions: Object.freeze([]),
        requireDirectSubordinate: false,
        targetLabel: "Tidak ada (Pelaksana Akhir)",
    }),
});

const ALLOWED_DELEGATION_TARGETS = Object.freeze({
    1: ROLE_HIERARCHY.LEVEL_1_DEKAN,
    2: ROLE_HIERARCHY.LEVEL_2_WAKIL_DEKAN,
    3: ROLE_HIERARCHY.LEVEL_3_KEPALA_KANTOR,
    4: ROLE_HIERARCHY.LEVEL_4_KASI,
    5: ROLE_HIERARCHY.LEVEL_5_STAFF,
});

const ROLE_SLUG_MAP = Object.freeze({
    "Superadmin": "superadmin",
    "Dekan / Wakil Dekan": "dekan",
    "Kepala Kantor": "kepalaKantor",
    "Kasi": "kasi",
    "Dosen": "dosen",
    "Tendik": "tendik",
});

function normalizeText(value) {
    return typeof value === "string" ? value.trim() : "";
}

/**
 * Resolves a user object or role/position name to its canonical ROLE_HIERARCHY definition
 * strictly differentiating Dekan (Level 1) vs Wakil Dekan I/II (Level 2).
 */
function getRoleDefinition(userOrRole) {
    if (!userOrRole) return null;

    if (typeof userOrRole === "string") {
        const clean = normalizeText(userOrRole);
        for (const def of Object.values(ROLE_HIERARCHY)) {
            if (def.positions.includes(clean) || def.code === clean) {
                return def;
            }
        }
        for (const def of Object.values(ROLE_HIERARCHY)) {
            if (def.roleKey === clean || def.dbRoleName === clean) {
                return def;
            }
        }
        return null;
    }

    const roleKey = normalizeText(userOrRole.roleKey);
    const roleName = normalizeText(userOrRole.nama_role || userOrRole.roleName);
    const positionName = normalizeText(userOrRole.nama_jabatan || userOrRole.position);

    if (roleName === "Superadmin" || roleKey === "superadmin") {
        return null;
    }

    // 1. Cek kecocokan eksplisit berdasarkan jabatan struktural terlebih dahulu (membedakan Dekan vs Wakil Dekan I/II)
    for (const def of Object.values(ROLE_HIERARCHY)) {
        if (positionName && def.positions.includes(positionName)) {
            return def;
        }
    }

    // 2. Fallback berdasarkan nama_role di database atau roleKey
    for (const def of Object.values(ROLE_HIERARCHY)) {
        if (
            (roleName && def.dbRoleName === roleName) ||
            (roleKey && def.roleKey === roleKey)
        ) {
            return def;
        }
    }

    return null;
}

function getHierarchyLevel(userOrRole) {
    const def = getRoleDefinition(userOrRole);
    return def ? def.level : null;
}

function canUserDelegate(userOrRole) {
    const def = getRoleDefinition(userOrRole);
    return Boolean(def && def.canDelegate && def.allowedTargetLevel !== null);
}

function canUserCreateAssignment(userOrRole) {
    const def = getRoleDefinition(userOrRole);
    return Boolean(def && def.canCreateAssignment && def.allowedTargetLevel !== null);
}

/**
 * Validasi ketat 1-level-down antara pengirim (giver) dan penerima (receiver).
 * Khusus Dekan: hanya boleh menugaskan langsung ke Wakil Dekan I atau Wakil Dekan II.
 */
function validateStrictOneLevelDown(giver, receiver, actionType = "delegasi") {
    const giverDef = getRoleDefinition(giver);
    const actionWord = actionType === "delegasi" ? "mendelegasikan tugas" : "memberikan penugasan";

    if (!giverDef) {
        return {
            valid: false,
            status: 403,
            message: `Role Anda tidak memiliki wewenang struktural untuk ${actionWord}.`,
        };
    }

    if (!giverDef.canDelegate || giverDef.allowedTargetLevel === null) {
        return {
            valid: false,
            status: 403,
            message: "Staff / Tendik merupakan pelaksana akhir dan tidak memiliki hak akses untuk membuat atau mendelegasikan tugas.",
        };
    }

    const receiverDef = getRoleDefinition(receiver);
    if (!receiver || !receiverDef) {
        return {
            valid: false,
            status: 400,
            message: "Target penerima tugas tidak valid dalam struktur hierarki.",
        };
    }

    if (Number(giver.id_pengguna) === Number(receiver.id_pengguna)) {
        return {
            valid: false,
            status: 400,
            message: "Anda tidak dapat menugaskan atau mendelegasikan tugas kepada diri sendiri.",
        };
    }

    const receiverRoleName = normalizeText(receiver.nama_role || receiver.roleName);
    const receiverPosition = normalizeText(receiver.nama_jabatan || receiver.position);

    const levelMatched = receiverDef.level === giverDef.allowedTargetLevel;
    const roleAllowed = giverDef.allowedTargetDbRoles.includes(receiverRoleName);
    const posAllowed =
        giverDef.allowedTargetPositions.length === 0 ||
        giverDef.allowedTargetPositions.includes(receiverPosition);

    if (!levelMatched || !roleAllowed || !posAllowed) {
        if (giverDef.code === "LEVEL_1_DEKAN") {
            return {
                valid: false,
                status: 403,
                message: "Dekan hanya dapat memberikan penugasan langsung kepada Wakil Dekan I atau Wakil Dekan II.",
            };
        }
        return {
            valid: false,
            status: 403,
            message: `Anda hanya dapat ${actionWord} langsung kepada satu level jabatan di bawah Anda (${giverDef.targetLabel}).`,
        };
    }

    // Khusus Kasi -> Staff/Tendik: wajib bawahan langsung di seksinya
    if (
        giverDef.requireDirectSubordinate &&
        giver.id_pengguna &&
        receiver.id_atasan &&
        Number(receiver.id_atasan) !== Number(giver.id_pengguna)
    ) {
        return {
            valid: false,
            status: 403,
            message: "Anda hanya dapat memberikan/mendelegasikan tugas kepada Staff / Tendik yang berada pada seksi Anda.",
        };
    }

    return { valid: true, giverDef, receiverDef };
}

module.exports = {
    ROLE_HIERARCHY,
    ALLOWED_DELEGATION_TARGETS,
    ROLE_SLUG_MAP,
    getRoleDefinition,
    getHierarchyLevel,
    canUserDelegate,
    canUserCreateAssignment,
    validateStrictOneLevelDown,
};
