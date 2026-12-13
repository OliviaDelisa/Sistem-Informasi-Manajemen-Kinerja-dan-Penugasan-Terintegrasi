import { useEffect, useRef, useState } from 'react'
import logoApp from '../assets/logoapp.webp'
import { forgotPasswordRequest } from '../services/authApi'
import { useNotification } from '../context/NotificationContext'

function ParticleNetworkCanvas() {
  const canvasRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined
    const ctx = canvas.getContext('2d')
    let animationFrameId
    let particles = []
    const mouse = { x: null, y: null, radius: 160 }

    const createParticles = (width, height) => {
      const area = width * height
      const count = Math.min(250, Math.max(135, Math.floor(area / 6200)))
      particles = Array.from({ length: count }, () => {
        const speed = 0.25 + Math.random() * 0.45
        const angle = Math.random() * Math.PI * 2
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          r: 1.2 + Math.random() * 1.9,
          alpha: 0.4 + Math.random() * 0.5,
        }
      })
    }

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const width = window.innerWidth
      const height = window.innerHeight
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      createParticles(width, height)
    }

    const onMouseMove = (e) => {
      mouse.x = e.clientX
      mouse.y = e.clientY
    }

    const onMouseLeave = () => {
      mouse.x = null
      mouse.y = null
    }

    resize()
    window.addEventListener('resize', resize)
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseleave', onMouseLeave)

    const maxDist = 140
    const maxDistSq = maxDist * maxDist
    const mouseRadiusSq = mouse.radius * mouse.radius

    const render = () => {
      const width = window.innerWidth
      const height = window.innerHeight
      ctx.clearRect(0, 0, width, height)

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i]
        p.x += p.vx
        p.y += p.vy

        if (p.x < -15) p.x = width + 15
        else if (p.x > width + 15) p.x = -15
        if (p.y < -15) p.y = height + 15
        else if (p.y > height + 15) p.y = -15

        if (mouse.x !== null && mouse.y !== null) {
          const dxm = mouse.x - p.x
          const dym = mouse.y - p.y
          const distSq = dxm * dxm + dym * dym
          if (distSq < mouseRadiusSq && distSq > 0) {
            const distMouse = Math.sqrt(distSq)
            p.x -= (dxm / distMouse) * 0.35
            p.y -= (dym / distMouse) * 0.35
          }
        }
      }

      // Draw connecting constellation mesh lines
      for (let i = 0; i < particles.length; i += 1) {
        const a = particles[i]
        for (let j = i + 1; j < particles.length; j += 1) {
          const b = particles[j]
          const dx = a.x - b.x
          const dy = a.y - b.y
          const distSq = dx * dx + dy * dy
          if (distSq < maxDistSq) {
            const dist = Math.sqrt(distSq)
            const opacity = (1 - dist / maxDist) * 0.32
            ctx.strokeStyle = `rgba(167, 243, 208, ${opacity.toFixed(3)})`
            ctx.lineWidth = 0.8
            ctx.beginPath()
            ctx.moveTo(a.x, a.y)
            ctx.lineTo(b.x, b.y)
            ctx.stroke()
          }
        }

        if (mouse.x !== null && mouse.y !== null) {
          const dxm = a.x - mouse.x
          const dym = a.y - mouse.y
          const distMSq = dxm * dxm + dym * dym
          if (distMSq < mouseRadiusSq) {
            const distM = Math.sqrt(distMSq)
            const opacity = (1 - distM / mouse.radius) * 0.38
            ctx.strokeStyle = `rgba(209, 250, 229, ${opacity.toFixed(3)})`
            ctx.lineWidth = 0.9
            ctx.beginPath()
            ctx.moveTo(a.x, a.y)
            ctx.lineTo(mouse.x, mouse.y)
            ctx.stroke()
          }
        }
      }

      // Draw particle nodes
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i]
        ctx.fillStyle = `rgba(209, 250, 229, ${p.alpha})`
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
        ctx.fill()
      }

      animationFrameId = window.requestAnimationFrame(render)
    }

    render()

    return () => {
      window.cancelAnimationFrame(animationFrameId)
      window.removeEventListener('resize', resize)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseleave', onMouseLeave)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0"
    />
  )
}

export default function LoginPage({ onLogin, error }) {
  const [username, setUsername] = useState('lusi.susanti@fti.unand.ac.id')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showMoreAccounts, setShowMoreAccounts] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [forgotOpen, setForgotOpen] = useState(false)
  const [forgotEmail, setForgotEmail] = useState('')
  const [forgotNote, setForgotNote] = useState('')
  const [forgotBusy, setForgotBusy] = useState(false)
  const { showSuccess, showError } = useNotification()
  const demoPassword = import.meta.env.DEV && typeof window !== 'undefined'
    && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
    ? import.meta.env.VITE_LOCAL_DEMO_PASSWORD
    : undefined

  const primaryQuickLogins = [
    { role: 'Superadmin', name: 'Superadmin FTI', user: 'superadmin@fti.unand.ac.id' },
    { role: 'Dekan', name: 'Lusi Susanti', user: 'lusi.susanti@fti.unand.ac.id' },
    { role: 'Ka. Kantor', name: 'Eka Arianti, M.M.', user: 'eka.arianti@fti.unand.ac.id' },
    { role: 'Kasi Keu', name: 'Widya Astuti', user: 'widya.astuti@fti.unand.ac.id' },
    { role: 'Kasi Adm', name: 'Yuhendra', user: 'yuhendra@fti.unand.ac.id' },
    { role: 'Tendik', name: 'Dewi Herlina', user: 'dewi.herlina@fti.unand.ac.id' },
  ]

  const extraQuickLogins = [
    { role: 'Wadek I', name: 'Rian Ferdian', user: 'rian.ferdian@fti.unand.ac.id' },
    { role: 'Wadek II', name: 'Husnil Kamil', user: 'husnil.kamil@fti.unand.ac.id' },
    { role: 'Tendik Adm', name: 'Afdal', user: 'afdal@fti.unand.ac.id' },
    { role: 'Tendik Kepeg', name: 'Sri Madona', user: 'sri.madona@fti.unand.ac.id' },
    { role: 'Teknisi Lab', name: 'Diva Jannatul', user: 'diva.jannatul@fti.unand.ac.id' },
    { role: 'Teknisi Lab', name: 'Khalifatul Amin', user: 'khalifatul.amin@fti.unand.ac.id' },
  ]

  const displayedQuickLogins = showMoreAccounts
    ? [...primaryQuickLogins, ...extraQuickLogins]
    : primaryQuickLogins

  const passwordInput = useRef(null)

  const submitLogin = async (credentials) => {
    if (isSubmitting) return
    setIsSubmitting(true)
    try {
      await onLogin(credentials)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleSelectAccount = (userEmail) => {
    setUsername(userEmail)
    setPassword('')
    passwordInput.current?.focus()
    if (demoPassword) void submitLogin({ username: userEmail, password: demoPassword })
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    return submitLogin({ username: username.trim(), password })
  }

  const handleForgotSubmit = async (event) => {
    event.preventDefault()
    if (forgotBusy || !forgotEmail.trim()) return
    setForgotBusy(true)
    try {
      const res = await forgotPasswordRequest({
        username: forgotEmail.trim(),
        catatan: forgotNote.trim(),
      })
      setForgotOpen(false)
      setForgotNote('')
      showSuccess(res.message, { title: 'Permintaan Terkirim' })
    } catch (err) {
      showError(err.message || 'Permintaan reset password gagal dikirim.', { title: 'Permintaan Gagal' })
    } finally {
      setForgotBusy(false)
    }
  }

  return (
    <main
      className="relative min-h-screen w-full flex items-center justify-center p-4 overflow-hidden select-none"
      style={{
        background:
          'radial-gradient(circle at 20% 20%, rgba(20, 92, 48, 0.5) 0%, transparent 50%), radial-gradient(circle at 82% 82%, rgba(8, 56, 28, 0.65) 0%, transparent 55%), linear-gradient(135deg, #0c3d20 0%, #072a16 52%, #041b0e 100%)',
      }}
    >
      <ParticleNetworkCanvas />

      {/* Compact Centered Login Card */}
      <section className="relative z-10 w-full max-w-[345px] rounded-2xl bg-white/95 backdrop-blur-xl shadow-[0_24px_60px_rgba(0,0,0,0.45)] border border-white/80 px-5 py-5 sm:px-6 sm:py-6 select-text">
        {/* Centered Logo & Brand Title */}
        <div className="flex flex-col items-center text-center mb-4">
          <div className="w-13 h-13 rounded-2xl bg-emerald-50/90 border border-emerald-100 shadow-2xs flex items-center justify-center p-2 mb-2.5">
            <img
              src={logoApp}
              alt="Logo SIM-KP"
              className="w-full h-full object-contain"
            />
          </div>
          <h1 className="text-[16px] font-extrabold tracking-tight text-slate-900 leading-tight">
            SIM-KP FTI UNAND
          </h1>
          <span className="text-[11px] font-medium text-slate-500 mt-0.5">
            Fakultas Teknologi Informasi
          </span>
        </div>
        {error && (
          <div
            role="alert"
            className="mb-3 rounded-xl border border-red-200 bg-red-50/90 px-3 py-2 text-[11px] font-semibold text-red-700 flex items-center gap-2"
          >
            <svg className="w-3.5 h-3.5 shrink-0 text-red-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-2.5">
          <div>
            <label htmlFor="username" className="block text-[11px] font-semibold text-slate-700 mb-1">
              Username / Email
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-400 pointer-events-none">
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              </span>
              <input
                id="username"
                name="username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="nama@fti.unand.ac.id"
                autoComplete="username"
                required
                className="w-full h-9.5 pl-9 pr-3 rounded-xl border border-slate-200 bg-slate-50/80 text-xs text-slate-900 placeholder-slate-400 transition-all focus:bg-white focus:border-[#0F5132] focus:outline-none focus:ring-3 focus:ring-[#0F5132]/15"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="password" className="block text-[11px] font-semibold text-slate-700">
                Password
              </label>
              <button
                type="button"
                onClick={() => {
                  setForgotEmail(username.trim())
                  setForgotNote('')
                  setForgotOpen(true)
                }}
                className="text-[10.5px] font-semibold text-[#0F5132] hover:text-[#146c43] hover:underline cursor-pointer"
              >
                Lupa password?
              </button>
            </div>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-400 pointer-events-none">
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </span>
              <input
                id="password"
                ref={passwordInput}
                name="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password"
                autoComplete="current-password"
                required
                className="w-full h-9.5 pl-9 pr-9 rounded-xl border border-slate-200 bg-slate-50/80 text-xs text-slate-900 placeholder-slate-400 transition-all focus:bg-white focus:border-[#0F5132] focus:outline-none focus:ring-3 focus:ring-[#0F5132]/15"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showPassword ? (
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </svg>
                ) : (
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full h-9 mt-1 rounded-xl bg-gradient-to-b from-[#115e36] to-[#08351c] hover:from-[#157041] hover:to-[#0b4424] text-white text-[11.5px] font-semibold tracking-wide shadow-md shadow-emerald-950/25 transition-all active:scale-[0.99] disabled:opacity-60 cursor-pointer flex items-center justify-center gap-1.5"
          >
            {isSubmitting ? 'Memproses...' : 'Masuk'}
          </button>
        </form>

        <div className="mt-4 pt-3.5 border-t border-slate-100">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {demoPassword ? 'Login Cepat' : 'Pilih Akun'}
            </span>
            <button
              type="button"
              onClick={() => setShowMoreAccounts((v) => !v)}
              className="text-[10px] font-bold text-[#0F5132] hover:underline cursor-pointer"
            >
              {showMoreAccounts ? 'Ringkas' : `Semua (${primaryQuickLogins.length + extraQuickLogins.length})`}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5 max-h-36 overflow-y-auto pr-0.5">
            {displayedQuickLogins.map((item) => (
              <button
                key={item.user}
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSelectAccount(item.user)}
                className="group flex flex-col items-start px-2 py-1.5 rounded-lg border border-emerald-900/10 bg-emerald-50/60 hover:bg-[#0F5132] hover:border-[#0F5132] text-left transition-all cursor-pointer disabled:opacity-50"
              >
                <span className="text-[10px] font-bold text-[#0c3f22] group-hover:text-white leading-tight truncate w-full">
                  {item.role}
                </span>
                <span className="text-[9px] text-slate-500 group-hover:text-emerald-100 leading-tight truncate w-full mt-0.5">
                  {item.name}
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {forgotOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[3px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !forgotBusy) setForgotOpen(false)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="forgot-title"
            className="w-full max-w-[360px] rounded-2xl border border-emerald-200/70 bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center gap-2.5 mb-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-[#0F5132] flex items-center justify-center shrink-0">
                <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </div>
              <div>
                <h2 id="forgot-title" className="text-[15px] font-bold text-slate-900 leading-tight">
                  Lupa Password?
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Superadmin akan mengirim password sementara ke email Anda.
                </p>
              </div>
            </div>

            <form onSubmit={handleForgotSubmit} className="space-y-3 mt-4">
              <div>
                <label htmlFor="forgot-email" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Email Akun Terdaftar *
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="contoh: nama@gmail.com"
                  required
                  className="w-full h-9.5 px-3 rounded-xl border border-slate-200 bg-slate-50/80 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#0F5132] focus:outline-none focus:ring-3 focus:ring-[#0F5132]/15"
                />
              </div>

              <div>
                <label htmlFor="forgot-note" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Catatan (opsional)
                </label>
                <input
                  id="forgot-note"
                  type="text"
                  value={forgotNote}
                  onChange={(e) => setForgotNote(e.target.value)}
                  placeholder="Misal: Lupa password setelah ganti perangkat"
                  maxLength={300}
                  className="w-full h-9.5 px-3 rounded-xl border border-slate-200 bg-slate-50/80 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#0F5132] focus:outline-none focus:ring-3 focus:ring-[#0F5132]/15"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={forgotBusy}
                  onClick={() => setForgotOpen(false)}
                  className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11.5px] font-semibold cursor-pointer disabled:opacity-60"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={forgotBusy}
                  className="h-9 px-4 rounded-xl bg-[#0F5132] hover:bg-[#146c43] text-white text-[11.5px] font-semibold shadow-sm cursor-pointer disabled:opacity-60"
                >
                  {forgotBusy ? 'Mengirim...' : 'Kirim Permintaan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  )
}
