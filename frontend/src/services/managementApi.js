import { API_BASE_URL } from './apiConfig'

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.message || 'Permintaan gagal diproses.')
  return payload
}

function mutate(path, method, userId, data) {
  return request(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(userId || '') },
    body: data === undefined ? undefined : JSON.stringify(data),
  })
}

export const getUsers = () => request('/management/users')
export const getUnits = () => request('/management/units')
export const getPositions = (options = {}) => {
  const query = new URLSearchParams(options).toString()
  return request(`/management/positions${query ? `?${query}` : ''}`)
}
export const getDashboardSummary = () => request('/management/dashboard-summary')
export const createUser = (data, userId) => mutate('/management/users', 'POST', userId, data)
export const updateUser = (id, data, userId) => mutate(`/management/users/${id}`, 'PUT', userId, data)
export const resetUserPassword = (id, userId) => mutate(`/management/users/${id}/reset-password`, 'POST', userId)
export const checkUsername = (username, excludeId) => request(`/management/usernames/available?${new URLSearchParams({ username, ...(excludeId ? { excludeId } : {}) })}`)
export const getEligibleSupervisors = (idJabatan, idUnit, excludeUserId) => request(`/management/eligible-supervisors?${new URLSearchParams({ idJabatan, idUnit, ...(excludeUserId ? { excludeUserId } : {}) })}`)
export const createUnit = (data, userId) => mutate('/management/units', 'POST', userId, data)
export const updateUnit = (id, data, userId) => mutate(`/management/units/${id}`, 'PUT', userId, data)
export const setUnitActive = (id, aktif, userId) => mutate(`/management/units/${id}/status`, 'PATCH', userId, { aktif })
export const createPosition = (data, userId) => mutate('/management/positions', 'POST', userId, data)
export const updatePosition = (id, data, userId) => mutate(`/management/positions/${id}`, 'PUT', userId, data)
export const setPositionActive = (id, aktif, userId) => mutate(`/management/positions/${id}/status`, 'PATCH', userId, { aktif })
export const createTupoksi = (idJabatan, uraianTupoksi, userId) => mutate(`/management/positions/${idJabatan}/tupoksi`, 'POST', userId, { uraianTupoksi })
export const updateTupoksi = (id, uraianTupoksi, userId) => mutate(`/management/tupoksi/${id}`, 'PUT', userId, { uraianTupoksi })
export const setTupoksiActive = (id, aktif, userId) => mutate(`/management/tupoksi/${id}/status`, 'PATCH', userId, { aktif })

export async function downloadTupoksiImportTemplate(userId) {
  const res = await fetch(`${API_BASE_URL}/management/tupoksi/import-template`, {
    headers: { 'x-user-id': String(userId || '') },
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.message || 'Gagal mengunduh template import Tupoksi.')
  }
  const blob = await res.blob()
  const blobUrl = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = 'Template_Import_Tupoksi_FTI.xlsx'
    document.body.appendChild(a)
    a.click()
    a.remove()
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000)
  }
}

export async function importTupoksiFile(file, idJabatan, userId) {
  const formData = new FormData()
  formData.append('file', file)
  if (idJabatan) formData.append('idJabatan', String(idJabatan))
  const res = await fetch(`${API_BASE_URL}/management/tupoksi/import`, {
    method: 'POST',
    headers: { 'x-user-id': String(userId || '') },
    body: formData,
  })
  const payload = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(payload.message || 'Gagal mengimpor file Tupoksi.')
  return payload
}

export async function extractTupoksiFromDocument(file, namaJabatan, userId) {
  const formData = new FormData()
  formData.append('file', file)
  if (namaJabatan) formData.append('namaJabatan', String(namaJabatan))
  const res = await fetch(`${API_BASE_URL}/management/tupoksi/ocr-extract`, {
    method: 'POST',
    headers: { 'x-user-id': String(userId || '') },
    body: formData,
  })
  const payload = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(payload.message || 'Gagal memindai dokumen Tupoksi.')
  return payload
}

export const bulkCreateTupoksi = (idJabatan, items, userId) =>
  mutate('/management/tupoksi/bulk', 'POST', userId, { idJabatan, items })
export const getPresensi = (params = {}) => {
  const clean = Object.fromEntries(Object.entries(params).filter(([, value]) => value))
  const query = new URLSearchParams(clean).toString()
  return request(`/management/presensi${query ? `?${query}` : ''}`)
}
export const getPresensiByEmployee = (nomorPegawai, params = {}) => {
  const clean = Object.fromEntries(Object.entries(params).filter(([, value]) => value))
  const query = new URLSearchParams(clean).toString()
  return request(`/management/presensi/pegawai/${encodeURIComponent(nomorPegawai)}${query ? `?${query}` : ''}`)
}
export const importPresensi = (data) => mutate('/management/presensi/impor', 'POST', data.idPengimpor, data)
