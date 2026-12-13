import { API_URL, API_BASE_URL } from '../config/api'

async function parseResponse(res, fallbackMsg) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || fallbackMsg);
  }
  return data;
}

function buildHeaders(userId, includeJson = false) {
  const headers = {};
  if (includeJson) {
    headers["Content-Type"] = "application/json";
  }
  if (userId) {
    headers["x-user-id"] = String(userId);
  }
  return headers;
}

export async function fetchBawahan(userId) {
  if (!userId) return [];
  const res = await fetch(`${API_BASE_URL}/penugasan/penerima`, {
    headers: buildHeaders(userId)
  });
  const data = await parseResponse(res, "Gagal memuat daftar calon penerima penugasan.");
  return data.data || [];
}

export async function fetchCalonPenerima(idPenugasan, userId) {
  if (!idPenugasan || !userId) return { data: [], rejected_user_ids: [] };
  const res = await fetch(`${API_BASE_URL}/penugasan/${idPenugasan}/calon-penerima`, {
    headers: buildHeaders(userId)
  });
  const data = await parseResponse(res, "Gagal memuat daftar calon penerima delegasi.");
  return {
    data: data.data || [],
    rejected_user_ids: data.rejected_user_ids || []
  };
}

export async function fetchDaftarPenugasan(userId, options = {}) {
  if (!userId) return { dikelola: [], masuk: [], semua: [] };
  const params = new URLSearchParams();
  if (options.priority) params.set("priority", options.priority);
  if (options.sort) params.set("sort", options.sort);
  const qs = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${API_BASE_URL}/penugasan${qs}`, {
    headers: buildHeaders(userId)
  });
  return parseResponse(res, "Gagal memuat daftar penugasan.");
}

export function resolveAttachmentUrl(attachmentUrl) {
  if (!attachmentUrl) return '';
  if (/^https?:\/\//i.test(attachmentUrl)) return attachmentUrl;
  const serverRoot = API_URL.replace(/\/api\/?$/, '');
  return `${serverRoot}${attachmentUrl.startsWith('/') ? '' : '/'}${attachmentUrl}`;
}

/**
 * FR-02 (#82): Ambil dokumen lampiran penugasan terautentikasi sebagai Blob
 * untuk kebutuhan Preview Modal maupun Download tanpa redirect ke /login.
 */
export async function fetchPenugasanAttachmentBlob(idPenugasan, userId) {
  if (!idPenugasan) {
    throw new Error('ID penugasan tidak valid.');
  }

  const headers = buildHeaders(userId, false);
  const storedToken =
    typeof window !== 'undefined'
      ? window.localStorage.getItem('token') || window.localStorage.getItem('authToken')
      : null;
  if (storedToken) {
    headers['Authorization'] = `Bearer ${storedToken}`;
  }

  const res = await fetch(`${API_BASE_URL}/penugasan/${idPenugasan}/attachment`, {
    method: 'GET',
    headers,
  });

  if (!res.ok) {
    let errMsg = 'Gagal membuka dokumen lampiran.';
    try {
      const errJson = await res.json();
      if (errJson?.message) errMsg = errJson.message;
    } catch {
      if (res.status === 404) errMsg = 'File dokumen lampiran tidak ditemukan di server.';
      else if (res.status === 403) errMsg = 'Anda tidak memiliki izin untuk membuka dokumen ini.';
    }
    throw new Error(errMsg);
  }

  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  const rawBlob = await res.blob();
  const blob = new Blob([rawBlob], { type: contentType });
  const blobUrl = URL.createObjectURL(blob);
  const isPdf = contentType.includes('application/pdf');
  const isImage = contentType.startsWith('image/');

  return {
    blob,
    blobUrl,
    contentType,
    size: blob.size,
    isPdf,
    isImage,
    isPreviewable: isPdf || isImage,
  };
}

export function triggerBlobDownload(blobUrl, filename) {
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename || 'lampiran-penugasan';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export async function downloadPenugasanAttachment(idPenugasan, userId, attachmentName = '') {
  const { blobUrl } = await fetchPenugasanAttachmentBlob(idPenugasan, userId);
  triggerBlobDownload(blobUrl, attachmentName || `lampiran-penugasan-${idPenugasan}`);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
}

export async function fetchRiwayatBuktiBlob(idRiwayat, userId) {
  const res = await fetch(`${API_BASE_URL}/penugasan/riwayat/${idRiwayat}/bukti`, {
    method: 'GET',
    headers: buildHeaders(userId, false),
  });

  if (!res.ok) {
    let errMsg = 'Gagal membuka bukti progres.';
    try {
      const json = await res.json();
      if (json?.message) errMsg = json.message;
    } catch {
      if (res.status === 404) errMsg = 'File bukti progres tidak ditemukan di server.';
      else if (res.status === 403) errMsg = 'Anda tidak memiliki izin untuk membuka bukti progres ini.';
    }
    throw new Error(errMsg);
  }

  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  const rawBlob = await res.blob();
  const blob = new Blob([rawBlob], { type: contentType });
  const blobUrl = URL.createObjectURL(blob);
  const isPdf = contentType.includes('application/pdf');
  const isImage = contentType.startsWith('image/');

  return {
    blob,
    blobUrl,
    contentType,
    size: blob.size,
    isPdf,
    isImage,
    isPreviewable: isPdf || isImage,
  };
}

export async function downloadRiwayatBukti(idRiwayat, userId, filename = '') {
  const { blobUrl } = await fetchRiwayatBuktiBlob(idRiwayat, userId);
  triggerBlobDownload(blobUrl, filename || `bukti-progres-${idRiwayat}`);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
}

export async function openPenugasanAttachment(idPenugasan, userId, attachmentName = '') {
  const { blobUrl, isPreviewable } = await fetchPenugasanAttachmentBlob(idPenugasan, userId);
  if (isPreviewable) {
    const opened = window.open(blobUrl, '_blank', 'noopener,noreferrer');
    if (!opened) {
      triggerBlobDownload(blobUrl, attachmentName || `lampiran-penugasan-${idPenugasan}`);
    }
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  } else {
    triggerBlobDownload(blobUrl, attachmentName || `lampiran-penugasan-${idPenugasan}`);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  }
}

export async function createPenugasanApi(payload, userId = null) {
  const actorId = userId || payload?.id_pemberi;
  const { id_pemberi: _ignored, attachment, ...safeBody } = payload || {};

  if (attachment instanceof File) {
    const formData = new FormData();
    Object.entries(safeBody).forEach(([key, val]) => {
      if (val !== undefined && val !== null) {
        formData.append(key, String(val));
      }
    });
    formData.append('attachment', attachment);
    const res = await fetch(`${API_BASE_URL}/penugasan`, {
      method: "POST",
      headers: buildHeaders(actorId, false),
      body: formData
    });
    return parseResponse(res, "Gagal membuat penugasan.");
  }

  const res = await fetch(`${API_BASE_URL}/penugasan`, {
    method: "POST",
    headers: buildHeaders(actorId, true),
    body: JSON.stringify(safeBody)
  });
  return parseResponse(res, "Gagal membuat penugasan.");
}

export async function updatePenugasanApi(id, payload, userId = null) {
  const actorId = userId || payload?.id_pengguna;
  const { id_pengguna: _ignored, attachment, ...safeBody } = payload || {};

  if (attachment instanceof File) {
    const formData = new FormData();
    Object.entries(safeBody).forEach(([key, val]) => {
      if (val !== undefined && val !== null) {
        formData.append(key, String(val));
      }
    });
    formData.append('attachment', attachment);
    const res = await fetch(`${API_BASE_URL}/penugasan/${id}`, {
      method: "PUT",
      headers: buildHeaders(actorId, false),
      body: formData
    });
    return parseResponse(res, "Gagal mengubah penugasan.");
  }

  const res = await fetch(`${API_BASE_URL}/penugasan/${id}`, {
    method: "PUT",
    headers: buildHeaders(actorId, true),
    body: JSON.stringify(safeBody)
  });
  return parseResponse(res, "Gagal mengubah penugasan.");
}

export async function reassignPenugasanApi(id, payload, userId = null) {
  const res = await fetch(`${API_BASE_URL}/penugasan/${id}/reassign`, {
    method: "PATCH",
    headers: buildHeaders(userId, true),
    body: JSON.stringify(payload)
  });
  return parseResponse(res, "Gagal mengalihkan pelaksana penugasan.");
}

export async function cancelPenugasanApi(id, payload, userId = null) {
  const actorId = userId || payload?.id_pengguna;
  const { id_pengguna: _ignored, ...safeBody } = payload || {};
  const res = await fetch(`${API_BASE_URL}/penugasan/${id}/batal`, {
    method: "PATCH",
    headers: buildHeaders(actorId, true),
    body: JSON.stringify(safeBody)
  });
  return parseResponse(res, "Gagal membatalkan penugasan.");
}

export async function delegatePenugasanApi(id, payload, userId = null) {
  const actorId = userId || payload?.id_pemberi_delegasi;
  const { id_pemberi_delegasi: _ignored, ...safeBody } = payload || {};
  const res = await fetch(`${API_BASE_URL}/penugasan/${id}/delegasi`, {
    method: "POST",
    headers: buildHeaders(actorId, true),
    body: JSON.stringify(safeBody)
  });
  return parseResponse(res, "Gagal mendelegasikan penugasan.");
}

export async function respondPenugasanApi(id, payload, userId = null) {
  const actorId = userId || payload?.id_penerima;
  const { id_penerima: _ignored, ...safeBody } = payload || {};
  const res = await fetch(`${API_BASE_URL}/penugasan/${id}/respons`, {
    method: "POST",
    headers: buildHeaders(actorId, true),
    body: JSON.stringify(safeBody)
  });
  return parseResponse(res, "Gagal mengirim respons penugasan.");
}

export async function updateProgresPenugasanApi(id, payload, userId = null) {
  const actorId = userId || payload?.id_pengguna;
  const { id_pengguna: _ignored, ...safeBody } = payload || {};
  const res = await fetch(`${API_BASE_URL}/penugasan/${id}/progres`, {
    method: "PUT",
    headers: buildHeaders(actorId, true),
    body: JSON.stringify(safeBody)
  });
  return parseResponse(res, "Gagal memperbarui progres penugasan.");
}

export async function fetchRiwayatPenugasan(userId, status = '') {
  if (!userId) return [];
  const qs = status && status !== 'Semua' ? `?status=${encodeURIComponent(status)}` : '';
  const res = await fetch(`${API_BASE_URL}/riwayat-penugasan${qs}`, {
    headers: buildHeaders(userId)
  });
  const data = await parseResponse(res, "Gagal memuat riwayat penugasan.");
  return data.data || [];
}

export async function fetchDetailRiwayatPenugasan(id, userId = null) {
  const res = await fetch(`${API_BASE_URL}/riwayat-penugasan/${id}`, {
    headers: buildHeaders(userId)
  });
  return parseResponse(res, "Gagal memuat detail riwayat penugasan.");
}

export async function fetchNotifikasi(userId) {
  if (!userId) return { data: [], unreadCount: 0 };
  const res = await fetch(`${API_BASE_URL}/notifikasi?userId=${encodeURIComponent(userId)}`, {
    headers: buildHeaders(userId)
  });
  return parseResponse(res, "Gagal memuat notifikasi.");
}

export async function markNotifikasiReadApi(idNotifikasi, userId = null) {
  const res = await fetch(`${API_BASE_URL}/notifikasi/${idNotifikasi}/baca`, {
    method: "PATCH",
    headers: buildHeaders(userId, true)
  });
  return parseResponse(res, "Gagal menandai notifikasi.");
}

export async function markAllNotifikasiReadApi(userId) {
  const res = await fetch(`${API_BASE_URL}/notifikasi/baca-semua`, {
    method: "PATCH",
    headers: buildHeaders(userId, true),
    body: JSON.stringify({ userId })
  });
  return parseResponse(res, "Gagal menandai semua notifikasi.");
}
