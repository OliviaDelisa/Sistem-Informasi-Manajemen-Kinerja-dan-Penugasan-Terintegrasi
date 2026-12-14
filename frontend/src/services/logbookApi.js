
import { API_BASE_URL } from './apiConfig'

export async function fetchLogbooks(userId, filters = {}) {
  const params = new URLSearchParams({ userId });
  if (filters.periode) params.set('periode', filters.periode);
  if (filters.kategori) params.set('kategori', filters.kategori);
  if (filters.status) params.set('status', filters.status);
  if (filters.search) params.set('search', filters.search);

  const res = await fetch(`${API_BASE_URL}/logbook?${params.toString()}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchLogbookAssignments(userId) {
  const res = await fetch(`${API_BASE_URL}/logbook/assignments`, { headers: { 'x-user-id': String(userId || '') } });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json.data || [];
}

export async function fetchCommitteeReviewQueue(reviewerId) {
  const res = await fetch(`${API_BASE_URL}/logbook/committee-review`, { headers: { 'x-user-id': String(reviewerId || '') } });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json.data || [];
}

export async function fetchMyCommitteeLogbooks(userId) {
  const res = await fetch(`${API_BASE_URL}/logbook/committee-mine?userId=${encodeURIComponent(userId || '')}`, {
    headers: { 'x-user-id': String(userId || '') },
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json.data || { isKetuaOfAny: false, committees: [] };
}

export async function uploadCommitteeEvidence(idLogbook, payload) {
  const res = await fetch(`${API_BASE_URL}/logbook/${idLogbook}/committee-evidence`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(payload.idPengguna || '') },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json;
}

export async function fetchLogbookSummary(userId, periode) {
  const params = new URLSearchParams({ userId });
  if (periode) params.set('periode', periode);
  const res = await fetch(`${API_BASE_URL}/logbook/summary?${params.toString()}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function saveLogbook(payload) {
  const res = await fetch(`${API_BASE_URL}/logbook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(payload.idPengguna || '') },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json;
}

export async function submitLogbookRevision(id, payload) {
  const res = await fetch(`${API_BASE_URL}/logbook/${id}/revisi`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json;
}

export async function saveLogbookRevisionDraft(id, payload) {
  return submitLogbookRevision(id, { ...payload, submit: false });
}

export async function fetchSubordinates(supervisorId) {
  const res = await fetch(`${API_BASE_URL}/logbook/subordinates?supervisorId=${supervisorId}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchDekanAssignedLogbooks(supervisorId, filters = {}) {
  const params = new URLSearchParams({ supervisorId: String(supervisorId || '') });
  if (filters.role && filters.role !== 'Semua') params.set('role', filters.role);
  if (filters.periode && filters.periode !== 'Semua') params.set('periode', filters.periode);
  if (filters.tanggal) params.set('tanggal', filters.tanggal);
  if (filters.search) params.set('search', filters.search);
  const res = await fetch(`${API_BASE_URL}/logbook/dekan-assigned?${params.toString()}`);
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json;
}

export async function fetchSubordinateLogbooks(supervisorId, subordinateId, filters = {}) {
  const params = new URLSearchParams({ supervisorId, subordinateId });
  if (filters.periode) params.set('periode', filters.periode);
  if (filters.status) params.set('status', filters.status);
  if (filters.search) params.set('search', filters.search);

  const res = await fetch(`${API_BASE_URL}/logbook/subordinate-entries?${params.toString()}`);
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json;
}

export async function reviewSubordinateLogbook(idLogbook, payload) {
  const res = await fetch(`${API_BASE_URL}/logbook/${idLogbook}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(payload.idSupervisor || '') },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json;
}

export async function fetchLogbookDetail(idLogbook, supervisorId) {
  const params = supervisorId ? `?supervisorId=${encodeURIComponent(supervisorId)}` : '';
  const res = await fetch(`${API_BASE_URL}/logbook/${idLogbook}${params}`);
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json;
}

export async function fetchDailyWorksheet(viewerUserId, tanggal, targetUserId = null) {
  const params = new URLSearchParams({ userId: String(viewerUserId || '') });
  if (tanggal) params.set('tanggal', tanggal);
  if (targetUserId) params.set('targetUserId', String(targetUserId));
  const res = await fetch(`${API_BASE_URL}/logbook/worksheet?${params.toString()}`, {
    headers: { 'x-user-id': String(viewerUserId || '') },
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json.data;
}

export async function reviewDailyWorksheet(payload) {
  const res = await fetch(`${API_BASE_URL}/logbook/worksheet/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(payload.idSupervisor || '') },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json;
}

export async function saveWorksheetItem(payload) {
  const res = await fetch(`${API_BASE_URL}/logbook/worksheet/item`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(payload.idPengguna || '') },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json;
}

export async function validateLogbookApi(idLogbook, payload, userId) {
  const res = await fetch(`${API_BASE_URL}/logbook/${idLogbook}/validate`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(userId || '') },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json;
}

export async function fetchMonitoringLogbooks(userId, filters = {}) {
  const params = new URLSearchParams();
  if (filters.role && filters.role !== 'Semua') params.set('role', filters.role);
  if (filters.status && filters.status !== 'Semua') params.set('status', filters.status);
  if (filters.divisi && filters.divisi !== 'Semua') params.set('divisi', filters.divisi);
  if (filters.pegawai_id && filters.pegawai_id !== 'Semua') params.set('pegawai_id', filters.pegawai_id);
  if (filters.periode) params.set('periode', filters.periode);
  if (filters.tanggal) params.set('tanggal', filters.tanggal);
  if (filters.search) params.set('search', filters.search);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`${API_BASE_URL}/logbook/monitoring${qs}`, {
    headers: { 'x-user-id': String(userId || '') },
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
  return json;
}
