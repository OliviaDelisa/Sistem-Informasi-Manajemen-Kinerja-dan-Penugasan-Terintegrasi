import { API_BASE_URL } from './apiConfig'

async function postAuth(path, body, fallbackMessage) {
  let response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error('Server tidak dapat dihubungi. Pastikan backend aktif di port 5000.')
  }

  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    let message = payload.message
    if (!message) {
      if (response.status === 404) {
        message = 'Endpoint login tidak ditemukan. Periksa alamat API dan pastikan backend berjalan.'
      } else if (response.status >= 500) {
        message = 'Backend gagal memproses login. Periksa terminal backend dan koneksi MySQL.'
      } else {
        message = `${fallbackMessage} (HTTP ${response.status}).`
      }
    }
    const err = new Error(message)
    err.status = response.status
    err.code = payload.code || null
    err.locked = Boolean(payload.locked)
    throw err
  }
  return payload
}

export async function loginRequest(credentials) {
  const payload = await postAuth('/auth/login', credentials, 'Login gagal')
  return payload.user
}

export async function changePasswordRequest({ idPengguna, passwordSaatIni, passwordBaru }) {
  return postAuth('/auth/change-password', { idPengguna, passwordSaatIni, passwordBaru }, 'Password tidak dapat diperbarui')
}

export async function forgotPasswordRequest({ username, catatan }) {
  return postAuth('/auth/forgot-password', { username, catatan }, 'Permintaan reset password gagal dikirim')
}
