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
