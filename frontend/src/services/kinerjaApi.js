import { API_BASE_URL } from './apiConfig';

function buildHeaders(userId, extra = {}) {
  return {
    'x-user-id': String(userId || ''),
    ...extra,
  };
}

function buildQuery(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

async function parseJsonResponse(res, fallbackError) {
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const err = new Error(body?.message || fallbackError || `Permintaan gagal (HTTP ${res.status})`);
    err.status = res.status;
    throw err;
  }
  return body;
}

// ======================================================
// UC-03: Dashboard Monitoring Kinerja
// ======================================================
export async function fetchDashboardData(userId, params = {}) {
  const res = await fetch(`${API_BASE_URL}/dashboard${buildQuery(params)}`, {
    headers: buildHeaders(userId),
  });
  return parseJsonResponse(res, 'Data dashboard gagal dimuat');
}

// ======================================================
// UC-18: Rekap Kinerja, Beban Kerja & Presensi
// ======================================================
export async function fetchRekapKinerja(userId, params = {}) {
  const res = await fetch(`${API_BASE_URL}/rekap${buildQuery(params)}`, {
    headers: buildHeaders(userId),
  });
  return parseJsonResponse(res, 'Gagal memuat rekap kinerja');
}

export async function fetchRekapDetailPegawai(userId, idPegawai, params = {}) {
  const res = await fetch(`${API_BASE_URL}/rekap/${idPegawai}${buildQuery(params)}`, {
    headers: buildHeaders(userId),
  });
  return parseJsonResponse(res, 'Gagal memuat detail kinerja pegawai');
}

// ======================================================
// UC-19: Rekomendasi Penerima Tugas (SPK)
// ======================================================
export async function fetchCalonRekomendasi(userId) {
  const res = await fetch(`${API_BASE_URL}/rekomendasi/calon`, {
    headers: buildHeaders(userId),
  });
  return parseJsonResponse(res, 'Gagal memuat daftar calon penerima tugas');
}

export async function hitungRekomendasiSpk(userId, payload, signal) {
  const res = await fetch(`${API_BASE_URL}/rekomendasi`, {
    method: 'POST',
    headers: buildHeaders(userId, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
    signal,
  });
  return parseJsonResponse(res, 'Gagal menghitung rekomendasi SPK');
}

// ======================================================
// UC-21: Mencatat Pelanggaran Disiplin (Kepala Kantor)
// ======================================================
export async function fetchDaftarDisiplin(userId, params = {}) {
  const res = await fetch(`${API_BASE_URL}/disiplin${buildQuery(params)}`, {
    headers: buildHeaders(userId),
  });
  return parseJsonResponse(res, 'Gagal memuat catatan pelanggaran disiplin');
}

export async function createDisiplinApi(userId, formData) {
  const res = await fetch(`${API_BASE_URL}/disiplin`, {
    method: 'POST',
    headers: buildHeaders(userId),
    body: formData,
  });
  return parseJsonResponse(res, 'Gagal menyimpan catatan pelanggaran disiplin');
}

export async function updateDisiplinApi(userId, idPelanggaran, formData) {
  const res = await fetch(`${API_BASE_URL}/disiplin/${idPelanggaran}`, {
    method: 'PUT',
    headers: buildHeaders(userId),
    body: formData,
  });
  return parseJsonResponse(res, 'Gagal memperbarui catatan pelanggaran disiplin');
}

export async function downloadBuktiDisiplinApi(userId, idPelanggaran, fallbackName = 'bukti_disiplin') {
  const res = await fetch(`${API_BASE_URL}/disiplin/${idPelanggaran}/bukti`, {
    headers: buildHeaders(userId),
  });
  if (!res.ok) {
    let msg = 'Gagal mengunduh berkas bukti';
    try {
      const data = await res.json();
      if (data?.message) msg = data.message;
    } catch {}
    throw new Error(msg);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ======================================================
// UC-20: Unduh Laporan Kinerja & Logbook
// ======================================================
export async function fetchOpsiLaporan(userId) {
  const res = await fetch(`${API_BASE_URL}/laporan/opsi`, {
    headers: buildHeaders(userId),
  });
  return parseJsonResponse(res, 'Gagal memuat opsi laporan');
}

export async function downloadLaporanApi(userId, payload) {
  const res = await fetch(`${API_BASE_URL}/laporan/unduh`, {
    method: 'POST',
    headers: buildHeaders(userId, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    let body = null;
    try {
      body = await res.json();
    } catch {}
    const err = new Error(body?.message || `Gagal mengunduh laporan (HTTP ${res.status})`);
    err.status = res.status;
    throw err;
  }

  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const ext = payload.format === 'xlsx' ? 'xlsx' : 'pdf';
  const filename = match ? match[1] : `Laporan_Kinerja_SIMKP.${ext}`;

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { filename };
}

// ======================================================
// UC-25: Audit Trail (Superadmin, Read-Only)
// ======================================================
export async function fetchAuditTrail(userId, params = {}) {
  const res = await fetch(`${API_BASE_URL}/audit${buildQuery(params)}`, {
    headers: buildHeaders(userId),
  });
  return parseJsonResponse(res, 'Gagal memuat catatan Audit Trail');
}

export async function fetchAuditDetail(userId, idAktivitas) {
  const res = await fetch(`${API_BASE_URL}/audit/${idAktivitas}`, {
    headers: buildHeaders(userId),
  });
  return parseJsonResponse(res, 'Gagal memuat detail aktivitas Audit Trail');
}
