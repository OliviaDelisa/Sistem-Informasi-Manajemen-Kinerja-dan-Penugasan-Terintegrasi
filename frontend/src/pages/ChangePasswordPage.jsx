import { useState } from 'react'
import { changePasswordRequest } from '../services/authApi'
import { useNotification } from '../context/NotificationContext'
import logoApp from '../assets/logoapp.png'

export default function ChangePasswordPage({ user, onChanged }) {
  const [passwordSaatIni, setPasswordSaatIni] = useState('')
  const [passwordBaru, setPasswordBaru] = useState('')
  const [konfirmasi, setKonfirmasi] = useState('')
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
          <input
            type="password"
            value={passwordSaatIni}
            onChange={(event) => setPasswordSaatIni(event.target.value)}
            autoComplete="current-password"
            required
            className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#1c622b] focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password Baru (min. 12 karakter)</label>
          <input
            type="password"
            value={passwordBaru}
            onChange={(event) => setPasswordBaru(event.target.value)}
            minLength="12"
            autoComplete="new-password"
            required
            className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#1c622b] focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Konfirmasi Password Baru</label>
          <input
            type="password"
            value={konfirmasi}
            onChange={(event) => setKonfirmasi(event.target.value)}
            minLength="12"
            autoComplete="new-password"
            required
            className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#1c622b] focus:outline-none"
          />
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
