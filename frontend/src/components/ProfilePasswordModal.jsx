import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { changePasswordRequest } from '../services/authApi'
import { useNotification } from '../context/NotificationContext'

export default function ProfilePasswordModal({ user, userName, userRole, userEmail, onClose }) {
  const [passwordSaatIni, setPasswordSaatIni] = useState('')
  const [passwordBaru, setPasswordBaru] = useState('')
  const [konfirmasi, setKonfirmasi] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [busy, setBusy] = useState(false)
  const { showSuccess, showError, showWarning } = useNotification()

  const displayName = user?.name || userName || 'Pengguna'
  const displayEmail = user?.username || userEmail || '—'
  const displayPosition = user?.position || userRole || 'Pegawai'
  const displayUnit = user?.unit || 'Fakultas Teknologi Informasi'

  const initials =
    displayName
      .split(' ')
      .filter((w) => !w.includes('.'))
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || 'FT'

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  async function handleSubmit(event) {
    event.preventDefault()
    if (busy) return
    if (passwordBaru.length < 12) {
      showWarning('Password baru wajib minimal 12 karakter.')
      return
    }
    if (passwordBaru !== konfirmasi) {
      showWarning('Konfirmasi password baru belum sama.')
      return
    }
    if (passwordSaatIni === passwordBaru) {
      showWarning('Password baru harus berbeda dari password saat ini.')
      return
    }

    setBusy(true)
    try {
      await changePasswordRequest({
        idPengguna: user?.id,
        passwordSaatIni,
        passwordBaru,
      })
      setPasswordSaatIni('')
      setPasswordBaru('')
      setKonfirmasi('')
      onClose()
      showSuccess('Password akun Anda berhasil diperbarui.', { title: 'Password Diperbarui' })
    } catch (error) {
      showError(error.message || 'Password tidak dapat diperbarui.', { title: 'Gagal Mengganti Password' })
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div
      className="work-modal fixed inset-0 z-[900] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[3px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-modal-title"
        className="relative w-full max-w-[440px] overflow-hidden rounded-2xl border border-emerald-200/70 bg-white shadow-2xl"
      >
        <span className="absolute inset-x-0 top-0 h-1 bg-[#0F5132]" aria-hidden="true" />

        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-slate-100">
          <h2 id="profile-modal-title" className="text-[15.5px] font-bold text-slate-900">
            Profil &amp; Ganti Password
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Tutup"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Profile Summary */}
        <div className="px-6 pt-4 pb-4 bg-emerald-50/45 border-b border-emerald-100/80">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#115e36] to-[#072a16] text-white text-sm font-bold flex items-center justify-center shrink-0 shadow-sm">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-bold text-slate-900 truncate">{displayName}</div>
              <div className="text-[11.5px] text-slate-600 truncate">{displayEmail}</div>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-white/90 border border-emerald-100 px-3 py-2">
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">Jabatan</span>
              <span className="block text-[11.5px] font-bold text-slate-800 truncate mt-0.5">{displayPosition}</span>
            </div>
            <div className="rounded-xl bg-white/90 border border-emerald-100 px-3 py-2">
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">Unit Kerja</span>
              <span className="block text-[11.5px] font-bold text-slate-800 truncate mt-0.5">{displayUnit}</span>
            </div>
          </div>
        </div>

        {/* Change Password Form */}
        <form onSubmit={handleSubmit} className="px-6 py-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[12.5px] font-bold text-slate-800">Ganti Password Mandiri</h3>
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              className="text-[11px] font-semibold text-[#0F5132] hover:underline cursor-pointer"
            >
              {showPass ? 'Sembunyikan' : 'Tampilkan'}
            </button>
          </div>

          <div>
            <label htmlFor="prof-cur-pass" className="block text-[11px] font-semibold text-slate-700 mb-1">
              Password Saat Ini *
            </label>
            <input
              id="prof-cur-pass"
              type={showPass ? 'text' : 'password'}
              value={passwordSaatIni}
              onChange={(e) => setPasswordSaatIni(e.target.value)}
              autoComplete="current-password"
              required
              className="w-full h-9.5 px-3 rounded-xl border border-slate-200 bg-slate-50/80 text-xs text-slate-900 focus:bg-white focus:border-[#0F5132] focus:outline-none focus:ring-3 focus:ring-[#0F5132]/15"
            />
          </div>

          <div>
            <label htmlFor="prof-new-pass" className="block text-[11px] font-semibold text-slate-700 mb-1">
              Password Baru (minimal 12 karakter) *
            </label>
            <input
              id="prof-new-pass"
              type={showPass ? 'text' : 'password'}
              value={passwordBaru}
              onChange={(e) => setPasswordBaru(e.target.value)}
              minLength={12}
              autoComplete="new-password"
              required
              className="w-full h-9.5 px-3 rounded-xl border border-slate-200 bg-slate-50/80 text-xs text-slate-900 focus:bg-white focus:border-[#0F5132] focus:outline-none focus:ring-3 focus:ring-[#0F5132]/15"
            />
          </div>

          <div>
            <label htmlFor="prof-confirm-pass" className="block text-[11px] font-semibold text-slate-700 mb-1">
              Konfirmasi Password Baru *
            </label>
            <input
              id="prof-confirm-pass"
              type={showPass ? 'text' : 'password'}
              value={konfirmasi}
              onChange={(e) => setKonfirmasi(e.target.value)}
              minLength={12}
              autoComplete="new-password"
              required
              className="w-full h-9.5 px-3 rounded-xl border border-slate-200 bg-slate-50/80 text-xs text-slate-900 focus:bg-white focus:border-[#0F5132] focus:outline-none focus:ring-3 focus:ring-[#0F5132]/15"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="h-9 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 rounded-xl bg-[#0F5132] hover:bg-[#146c43] text-white text-xs font-semibold shadow-sm cursor-pointer disabled:opacity-60"
            >
              {busy ? 'Menyimpan...' : 'Simpan Password Baru'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}
