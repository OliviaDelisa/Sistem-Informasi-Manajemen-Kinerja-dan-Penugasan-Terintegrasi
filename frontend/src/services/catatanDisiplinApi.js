import { API_BASE_URL } from './apiConfig';

function buildAuthHeaders(userId) {
  const headers = {};
  if (userId) headers['x-user-id'] = String(userId);
  const storedToken =
    typeof window !== 'undefined'
      ? window.localStorage.getItem('token') || window.localStorage.getItem('authToken')
      : null;
  if (storedToken) headers['Authorization'] = `Bearer ${storedToken}`;
  return headers;
}

function buildQueryString(filters = {}) {
  const params = new URLSearchParams();
  if (filters.search) params.set('search', filters.search);
  if (filters.type && filters.type !== 'Semua') params.set('type', filters.type);
  if (filters.role && filters.role !== 'Semua') params.set('role', filters.role);
  if (filters.start_date) params.set('start_date', filters.start_date);
  if (filters.end_date) params.set('end_date', filters.end_date);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export async function fetchCatatanDisiplin(userId, filters = {}) {
  const qs = buildQueryString(filters);
  const res = await fetch(`${API_BASE_URL}/catatan-disiplin${qs}`, {
    method: 'GET',
    headers: buildAuthHeaders(userId),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Gagal memuat catatan disiplin pegawai.');
  }
  return data;
}

export async function fetchCatatanDisiplinSummary(userId, filters = {}) {
  const qs = buildQueryString(filters);
  const res = await fetch(`${API_BASE_URL}/catatan-disiplin/summary${qs}`, {
    method: 'GET',
    headers: buildAuthHeaders(userId),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Gagal memuat ringkasan catatan disiplin.');
  }
  return data;
}
