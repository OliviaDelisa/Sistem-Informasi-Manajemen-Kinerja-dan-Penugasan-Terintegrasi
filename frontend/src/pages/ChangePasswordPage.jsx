import { useState } from 'react'
import { changePasswordRequest } from '../services/authApi'
import { useNotification } from '../context/NotificationContext'
import logoApp from '../assets/logoapp.webp'

function EyeIcon({ visible }) {
  return visible ? (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

export default function ChangePasswordPage({ user, onChanged }) {
  const [passwordSaatIni, setPasswordSaatIni] = useState('')
  const [passwordBaru, setPasswordBaru] = useState('')
  const [konfirmasi, setKonfirmasi] = useState('')
  const [showCurrent, setShowCurrent] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const { showError, showWarning } = useNotification()

  async function submit(event) {
    event.preventDefault()
    setMessage('')
    if (passwordBaru !== konfirmasi) {
      showWarning('Konfirmasi password baru belum sama.')
      return
    }
    setBusy(true)
    try {
      await changePasswordRequest({
        idPengguna: user.id,
        passwordSaatIni,
        passwordBaru,
      })
      onChanged()
    } catch (error) {
      showError(error.message || 'Password tidak dapat diganti.', { title: 'Gagal Mengganti Password' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <main
      className="min-h-screen w-full flex items-center justify-center p-4"
      style={{
        background: 'linear-gradient(135deg, #0c3d20 0%, #072a16 52%, #041b0e 100%)',
      }}
    >
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-3xl bg-white/95 backdrop-blur-xl shadow-2xl border border-white/70 p-7 sm:p-8 space-y-4"
      >
        <div className="flex flex-col items-center text-center mb-2">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-100 p-2 mb-3">
            <img src={logoApp} alt="Logo SIM-KP" className="w-full h-full object-contain" />
          </div>
          <h1 className="text-lg font-extrabold text-slate-900">Perbarui Password</h1>
          <span className="text-xs text-slate-500 mt-0.5">{user?.username}</span>
        </div>

        {message && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
            {message}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password Saat Ini</label>
          <div className="relative">
            <input
              type={showCurrent ? 'text' : 'password'}
              value={passwordSaatIni}
              onChange={(event) => setPasswordSaatIni(event.target.value)}
              autoComplete="current-password"
              required
              className="w-full h-11 pl-3.5 pr-11 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#1c622b] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowCurrent((v) => !v)}
              aria-label={showCurrent ? 'Sembunyikan password' : 'Lihat password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <EyeIcon visible={showCurrent} />
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password Baru (min. 12 karakter)</label>
          <div className="relative">
            <input
              type={showNew ? 'text' : 'password'}
              value={passwordBaru}
              onChange={(event) => setPasswordBaru(event.target.value)}
              minLength="12"
              autoComplete="new-password"
              required
              className="w-full h-11 pl-3.5 pr-11 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#1c622b] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowNew((v) => !v)}
              aria-label={showNew ? 'Sembunyikan password' : 'Lihat password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <EyeIcon visible={showNew} />
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Konfirmasi Password Baru</label>
          <div className="relative">
            <input
              type={showConfirm ? 'text' : 'password'}
              value={konfirmasi}
              onChange={(event) => setKonfirmasi(event.target.value)}
              minLength="12"
              autoComplete="new-password"
              required
              className="w-full h-11 pl-3.5 pr-11 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#1c622b] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowConfirm((v) => !v)}
              aria-label={showConfirm ? 'Sembunyikan password' : 'Lihat password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <EyeIcon visible={showConfirm} />
            </button>
          </div>
        </div>

        <button
          disabled={busy}
          className="w-full h-11 rounded-xl bg-gradient-to-r from-[#175827] to-[#277434] hover:from-[#12481f] hover:to-[#1f612b] text-white text-sm font-bold shadow-md disabled:opacity-60 cursor-pointer"
        >
          {busy ? 'Menyimpan...' : 'Simpan Password Baru'}
        </button>
      </form>
    </main>
  )
}
