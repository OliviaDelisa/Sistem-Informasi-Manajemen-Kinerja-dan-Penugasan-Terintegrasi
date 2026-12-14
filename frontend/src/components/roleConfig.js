/**
 * Single Source of Truth (SSOT) Konfigurasi Role & Hierarki Delegasi Ketat (Strict 1-Level Down)
 * Sinkron dengan backend/config/rbacConfig.js
 *
 * Level 1: Dekan -> Wakil Dekan I, Wakil Dekan II
 * Level 2: Wakil Dekan I & II -> Kepala Kantor
 * Level 3: Kepala Kantor -> Kasi Administrasi & Umum, Kasi Keuangan & Aset
 * Level 4: Kasi -> Staff / Tendik di seksinya
 * Level 5: Staff / Tendik -> Pelaksana akhir
 */

const KEPALA_KANTOR_POSITIONS = Object.freeze([
  'Kepala Kantor Sekretariat',
  'Kepala Kantor',
])

const KASI_POSITIONS = Object.freeze([
  'Kepala Seksi Keuangan dan Aset',
  'Kasi Administrasi dan Umum',
  'Kasi Keuangan dan Aset',
])

const TENDIK_POSITIONS = Object.freeze([
  'Pengadministrasi Persuratan',
  'Keamanan',
  'Pengelola Keuangan',
  'Teknisi Laboratorium',
  'Pengadministrasi Umum',
  'Pengelola Informasi Akademik',
  'Pengadministrasi Akademik Jurusan Sistem Informasi',
  'Pengadministrasi Akademik Jurusan Sistem Komputer',
  'Pengolah Data dan Informasi Departemen Informatika',
  'Pengadministrasi Akademik',
  'Pengadministrasi Kepegawaian',
  'Staff U&K FTI Unand',
  'Staff A&K FTI Unand',
  'Staf Administrasi dan Umum',
  'Staf Keuangan dan Aset',
])

export const ROLE_HIERARCHY = Object.freeze({
  LEVEL_1_DEKAN: Object.freeze({
    level: 1,
    code: 'LEVEL_1_DEKAN',
    roleKey: 'dekan',
    dbRoleName: 'Dekan / Wakil Dekan',
    label: 'Level 1 — Dekan',
    positions: Object.freeze(['Dekan']),
    canCreateAssignment: true,
    canDelegate: true,
    allowedTargetLevel: 2,
    allowedTargetRoleKeys: Object.freeze(['dekan']),
    allowedTargetDbRoles: Object.freeze(['Dekan / Wakil Dekan']),
    allowedTargetPositions: Object.freeze(['Wakil Dekan I', 'Wakil Dekan II']),
    requireDirectSubordinate: false,
    targetLabel: 'Wakil Dekan I atau Wakil Dekan II',
  }),
  LEVEL_2_WAKIL_DEKAN: Object.freeze({
    level: 2,
    code: 'LEVEL_2_WAKIL_DEKAN',
    roleKey: 'dekan',
    dbRoleName: 'Dekan / Wakil Dekan',
    label: 'Level 2 — Wakil Dekan',
    positions: Object.freeze(['Wakil Dekan I', 'Wakil Dekan II']),
    canCreateAssignment: true,
    canDelegate: true,
    allowedTargetLevel: 3,
    allowedTargetRoleKeys: Object.freeze(['kepalaKantor']),
    allowedTargetDbRoles: Object.freeze(['Kepala Kantor']),
    allowedTargetPositions: KEPALA_KANTOR_POSITIONS,
    requireDirectSubordinate: false,
    targetLabel: 'Kepala Kantor Sekretariat',
  }),
  LEVEL_3_KEPALA_KANTOR: Object.freeze({
    level: 3,
    code: 'LEVEL_3_KEPALA_KANTOR',
    roleKey: 'kepalaKantor',
    dbRoleName: 'Kepala Kantor',
    label: 'Level 3 — Kepala Kantor Sekretariat',
    positions: KEPALA_KANTOR_POSITIONS,
    canCreateAssignment: true,
    canDelegate: true,
    allowedTargetLevel: 4,
    allowedTargetRoleKeys: Object.freeze(['kasi']),
    allowedTargetDbRoles: Object.freeze(['Kasi']),
    allowedTargetPositions: Object.freeze([]),
    requireDirectSubordinate: false,
    targetLabel: 'Kasi Administrasi & Umum / Kasi Keuangan & Aset',
  }),
  LEVEL_4_KASI: Object.freeze({
    level: 4,
    code: 'LEVEL_4_KASI',
    roleKey: 'kasi',
    dbRoleName: 'Kasi',
    label: 'Level 4 — Kepala Seksi (Kasi)',
    positions: KASI_POSITIONS,
    canCreateAssignment: true,
    canDelegate: true,
    allowedTargetLevel: 5,
    allowedTargetRoleKeys: Object.freeze(['tendik']),
    allowedTargetDbRoles: Object.freeze(['Tendik']),
    allowedTargetPositions: Object.freeze([]),
    requireDirectSubordinate: true,
    targetLabel: 'Staff / Tendik Seksi',
  }),
  LEVEL_5_STAFF: Object.freeze({
    level: 5,
    code: 'LEVEL_5_STAFF',
    roleKey: 'tendik',
    dbRoleName: 'Tendik',
    label: 'Level 5 — Staff / Tenaga Kependidikan (Tendik)',
    positions: TENDIK_POSITIONS,
    canCreateAssignment: false,
    canDelegate: false,
    allowedTargetLevel: null,
    allowedTargetRoleKeys: Object.freeze([]),
    allowedTargetDbRoles: Object.freeze([]),
    allowedTargetPositions: Object.freeze([]),
    requireDirectSubordinate: false,
    targetLabel: 'Tidak ada (Pelaksana Akhir)',
  }),
})

export const ALLOWED_DELEGATION_TARGETS = Object.freeze({
  1: ROLE_HIERARCHY.LEVEL_1_DEKAN,
  2: ROLE_HIERARCHY.LEVEL_2_WAKIL_DEKAN,
  3: ROLE_HIERARCHY.LEVEL_3_KEPALA_KANTOR,
  4: ROLE_HIERARCHY.LEVEL_4_KASI,
  5: ROLE_HIERARCHY.LEVEL_5_STAFF,
})

function normalizeText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

export function getRoleDefinition(userOrRole) {
  if (!userOrRole) return null

  if (typeof userOrRole === 'string') {
    const clean = normalizeText(userOrRole)
    for (const def of Object.values(ROLE_HIERARCHY)) {
      if (def.positions.includes(clean) || def.code === clean) {
        return def
      }
    }
    for (const def of Object.values(ROLE_HIERARCHY)) {
      if (def.roleKey === clean || def.dbRoleName === clean) {
        return def
      }
    }
    return null
  }

  const roleKey = normalizeText(userOrRole.roleKey || userOrRole.role_key)
  const roleName = normalizeText(userOrRole.nama_role || userOrRole.roleName)
  const positionName = normalizeText(userOrRole.nama_jabatan || userOrRole.position)

  if (roleName === 'Superadmin' || roleKey === 'superadmin') return null

  for (const def of Object.values(ROLE_HIERARCHY)) {
    if (positionName && def.positions.includes(positionName)) {
      return def
    }
  }

  for (const def of Object.values(ROLE_HIERARCHY)) {
    if (
      (roleName && def.dbRoleName === roleName) ||
      (roleKey && def.roleKey === roleKey)
    ) {
      return def
    }
  }

  return null
}

export function getHierarchyLevel(userOrRole) {
  const def = getRoleDefinition(userOrRole)
  return def ? def.level : null
}

export function canUserDelegate(userOrRole) {
  const def = getRoleDefinition(userOrRole)
  return Boolean(def && def.canDelegate && def.allowedTargetLevel !== null)
}

export function filterAllowedTargets(currentUser, candidates = []) {
  const giverDef = getRoleDefinition(currentUser)
  if (!giverDef || !giverDef.canDelegate || !giverDef.allowedTargetLevel) {
    return []
  }

  const giverId = Number(currentUser?.id || currentUser?.id_pengguna || 0)

  return (candidates || []).filter((candidate) => {
    const candidateDef = getRoleDefinition(candidate)
    if (!candidateDef) return false
    if (giverId && Number(candidate.id_pengguna) === giverId) return false
    if (candidateDef.level !== giverDef.allowedTargetLevel) return false

    const roleName = normalizeText(candidate.nama_role || candidate.roleName)
    const posName = normalizeText(candidate.nama_jabatan || candidate.position)
    if (roleName && !giverDef.allowedTargetDbRoles.includes(roleName)) return false
    if (
      giverDef.allowedTargetPositions.length > 0 &&
      posName &&
      !giverDef.allowedTargetPositions.includes(posName)
    ) {
      return false
    }

    if (
      giverDef.requireDirectSubordinate &&
      giverId &&
      candidate.id_atasan &&
      Number(candidate.id_atasan) !== giverId
    ) {
      return false
    }

    return true
  })
}

export function getDelegationRuleSummary(userOrRole) {
  const def = getRoleDefinition(userOrRole)
  if (!def) return ''
  if (!def.canDelegate || !def.allowedTargetLevel) {
    return `${def.label} — Pelaksana akhir (tidak dapat mendelegasikan tugas)`
  }
  return `${def.label} → Hanya ke ${def.targetLabel}`
}

export const roleConfig = {
  superadmin: {
    roleKey: 'superadmin',
    label: 'Superadmin',
    department: 'Kepegawaian',
    initials: 'SA',
    color: 'green',
    title: 'Dashboard',
    description: 'Pantau aktivitas dan kinerja sistem secara menyeluruh.',
    menu: [['Dashboard', 'grid'], ['Manajemen Akun & Hak Akses', 'users'], ['Jabatan, Unit Kerja & Tupoksi', 'briefcase'], ['Kepanitiaan', 'calendar'], ['Impor Presensi', 'upload'], ['Audit Trail', 'shield']],
  },
  dekan: {
    roleKey: 'dekan',
    label: 'Dekan / Wakil Dekan',
    department: 'Fakultas Teknologi Informasi',
    initials: 'DW',
    color: 'green',
    title: 'Dashboard',
    description: 'Pantau capaian kinerja dan persetujuan di lingkungan fakultas.',
    menu: [['Dashboard', 'grid'], ['Penugasan', 'briefcase'], ['Kinerja Fakultas', 'activity'], ['Persetujuan Kinerja', 'file'], ['Dosen & Tendik', 'users']],
  },
  kepalaKantor: {
    roleKey: 'kepalaKantor',
    label: 'Kepala Kantor',
    department: 'Kantor Sekretariat FTI',
    initials: 'KK',
    color: 'green',
    title: 'Dashboard',
    description: 'Kelola target, penugasan, dan evaluasi unit kerja Anda.',
    menu: [['Dashboard', 'grid'], ['Kinerja Unit', 'activity'], ['Penugasan', 'briefcase'], ['Persetujuan', 'file'], ['Validasi Logbook Kepanitiaan', 'file']],
  },
  kasi: {
    roleKey: 'kasi',
    label: 'Kasi',
    department: 'Kantor Sekretariat FTI',
    initials: 'KS',
    color: 'green',
    title: 'Dashboard',
    description: 'Kelola penugasan dan pantau progres seksi Anda.',
    menu: [['Dashboard', 'grid'], ['Anggota Seksi', 'users'], ['Penugasan', 'briefcase'], ['Evaluasi Kinerja', 'activity']],
  },
  dosen: {
    roleKey: 'dosen',
    label: 'Dosen',
    department: 'Fakultas Teknologi Informasi',
    initials: 'DS',
    color: 'green',
    title: 'Kepanitiaan',
    description: 'Kelola kepanitiaan dan validasi logbook kepanitiaan Anda.',
    menu: [['Kepanitiaan', 'calendar'], ['Validasi Logbook Kepanitiaan', 'file']],
  },
  tendik: {
    roleKey: 'tendik',
    label: 'Tendik',
    department: 'Fakultas Teknologi Informasi',
    initials: 'TD',
    color: 'green',
    title: 'Dashboard',
    description: 'Catat progres dan lihat perkembangan kinerja Anda.',
    menu: [['Dashboard', 'grid'], ['Penugasan Masuk', 'briefcase'], ['Logbook Kegiatan', 'file'], ['Validasi Logbook Kepanitiaan', 'file'], ['Riwayat Penugasan', 'briefcase']],
  },
}
