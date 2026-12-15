import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence, useReducedMotion, useMotionValue, useSpring, useTransform } from 'framer-motion'

type InstallState = 'idle' | 'running' | 'done' | 'error'

interface ProgressPayload {
  percent?: number
  message?: string
  phase?: string
}

function getTauriInvoke(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null {
  const w = window as unknown as {
    __TAURI__?: { core?: { invoke?: Function }; tauri?: { invoke?: Function }; invoke?: Function }
  }
  if (!w.__TAURI__) return null
  if (w.__TAURI__.core?.invoke) return w.__TAURI__.core.invoke.bind(w.__TAURI__.core)
  if (w.__TAURI__.tauri?.invoke) return w.__TAURI__.tauri.invoke.bind(w.__TAURI__.tauri)
  if (w.__TAURI__.invoke) return w.__TAURI__.invoke.bind(w.__TAURI__)
  return null
}

async function tauriInvoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const inv = getTauriInvoke()
  if (!inv) throw new Error('Tauri runtime indisponivel. Abra pelo instalador (nao pelo navegador).')
  return (await inv(cmd, args)) as T
}

async function tauriListen<T = unknown>(event: string, handler: (payload: T) => void): Promise<() => void> {
  const w = window as unknown as { __TAURI__?: { event?: { listen?: Function } } }
  const listen = w.__TAURI__?.event?.listen
  if (typeof listen === 'function') {
    const unlisten = await listen(event, (e: { payload: T }) => handler(e.payload))
    return typeof unlisten === 'function' ? unlisten : () => {}
  }
  return () => {}
}

const APP = {
  name: 'Nebula Station',
  version: '0.10.5',
  tag: 'SETUP',
  defaultInstallDir: 'C:\\NebulaStation',
}

const FEATURES = [
  { title: 'DirectX Runtime', desc: 'DX9-12 e componentes graficos atualizados.', icon: 'dx' },
  { title: 'Visual C++', desc: 'Pacotes 2005-2022 (x86/x64) para maxima compatibilidade.', icon: 'vc' },
  { title: '7-Zip + WinRAR', desc: 'Extracao e compressao prontas para mods e pacotes.', icon: 'zip' },
  { title: 'Ambiente pronto', desc: 'Dependencias e atalhos configurados automaticamente.', icon: 'spark' },
] as const

const STEPS = ['Bem-vindo', 'Opcoes', 'Instalando', 'Concluido'] as const

function cx(...v: Array<string | false | null | undefined>) {
  return v.filter(Boolean).join(' ')
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n))
}

function NebulaLogo({ size = 44 }: { size?: number }) {
  return (
    <div
      className="relative grid place-items-center rounded-2xl bg-white/[0.06] ring-1 ring-white/12 shadow-[0_8px_30px_rgba(0,0,0,0.45),0_0_0_1px_rgba(167,139,250,0.10)]"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg width={size * 0.56} height={size * 0.56} viewBox="0 0 24 24" fill="none">
        <defs>
          <linearGradient id="neb-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f0ebff" />
            <stop offset="100%" stopColor="#a78bfa" />
          </linearGradient>
        </defs>
        <path d="M12 2l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 16.9 6.2 20l1.1-6.6L2.6 8.8l6.5-.9L12 2z" fill="url(#neb-g)" fillOpacity="0.95" />
        <circle cx="12" cy="12" r="2.2" fill="#050608" />
      </svg>
      <div className="pointer-events-none absolute inset-0 rounded-2xl bg-[radial-gradient(circle_at_30%_20%,rgba(167,139,250,0.28),transparent_60%)]" />
    </div>
  )
}

function Icon({ name }: { name: (typeof FEATURES)[number]['icon'] }) {
  const common = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  if (name === 'dx')
    return <svg {...common}><path d="M4 7h5l3 5-3 5H4l3-5-3-5Z" /><path d="M14 7l3 5-3 5M20 7l-3 5 3 5" /></svg>
  if (name === 'vc')
    return <svg {...common}><path d="M8 8 4 12l4 4" /><path d="m16 8 4 4-4 4" /><path d="m13 7-2 10" /></svg>
  if (name === 'zip')
    return <svg {...common}><path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><path d="M14 3v5h5" /><path d="M10 12h2M10 15h2M10 18h2" /></svg>
  return <svg {...common}><path d="M10 13a5 5 0 0 1 0-7l1-1a5 5 0 0 1 7 7l-1 1" /><path d="M14 11a5 5 0 0 1 0 7l-1 1a5 5 0 0 1-7-7l1-1" /></svg>
}

function PixelGrid({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const reduced = useReducedMotion()

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let w = 0
    let h = 0
    let dpr = Math.min(window.devicePixelRatio || 1, 2)
    let raf = 0
    let mx = -9999
    let my = -9999
    let pmx = -9999
    let pmy = -9999
    let active = false
    let lastMove = 0

    const gap = 34
    const influence = 180
    const pull = 18
    const idleDot = 0.055
    const lineBase = 0.05

    type Node = { ox: number; oy: number; x: number; y: number; vx: number; vy: number }
    let nodes: Node[] = []
    let cols = 0
    let rows = 0

    const buildGrid = () => {
      nodes = []
      cols = Math.ceil(w / gap) + 2
      rows = Math.ceil(h / gap) + 2
      const offsetX = (w - (cols - 1) * gap) / 2
      const offsetY = (h - (rows - 1) * gap) / 2
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const ox = offsetX + c * gap
          const oy = offsetY + r * gap
          nodes.push({ ox, oy, x: ox, y: oy, vx: 0, vy: 0 })
        }
      }
    }

    const resize = () => {
      const parent = canvas.parentElement
      if (!parent) return
      w = parent.clientWidth
      h = parent.clientHeight
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.floor(w * dpr)
      canvas.height = Math.floor(h * dpr)
      canvas.style.width = w + 'px'
      canvas.style.height = h + 'px'
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      buildGrid()
      draw(true)
    }

    const setMouse = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect()
      pmx = mx === -9999 ? clientX - rect.left : mx
      pmy = my === -9999 ? clientY - rect.top : my
      mx = clientX - rect.left
      my = clientY - rect.top
      active = mx >= -60 && mx <= w + 60 && my >= -60 && my <= h + 60
      lastMove = performance.now()
      if (!raf) raf = requestAnimationFrame(tick)
    }

    const onMove = (e: PointerEvent) => setMouse(e.clientX, e.clientY)
    const onLeave = () => {
      active = false
      mx = -9999
      my = -9999
      lastMove = performance.now()
      if (!raf) raf = requestAnimationFrame(tick)
    }

    const N = (r: number, c: number) => nodes[r * cols + c]

    const draw = (_static = false) => {
      ctx.clearRect(0, 0, w, h)

      // soft violet glow following cursor
      if (active) {
        const g = ctx.createRadialGradient(mx, my, 0, mx, my, influence * 1.15)
        g.addColorStop(0, 'rgba(124,58,237,0.10)')
        g.addColorStop(0.45, 'rgba(124,58,237,0.04)')
        g.addColorStop(1, 'rgba(124,58,237,0)')
        ctx.fillStyle = g
        ctx.fillRect(Math.max(0, mx - influence * 1.2), Math.max(0, my - influence * 1.2), influence * 2.4, influence * 2.4)
      }

      ctx.lineWidth = 1
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const n = N(r, c)
          const dxm = n.x - mx
          const dym = n.y - my
          const dm = Math.sqrt(dxm * dxm + dym * dym)
          const near = active ? Math.max(0, 1 - dm / influence) : 0

          const drawLine = (n2: Node) => {
            const dxm2 = n2.x - mx
            const dym2 = n2.y - my
            const dm2 = Math.sqrt(dxm2 * dxm2 + dym2 * dym2)
            const near2 = active ? Math.max(0, 1 - dm2 / influence) : 0
            const t = Math.max(near, near2)
            const a = lineBase + t * 0.22
            const rr = Math.round(185 - (185 - 167) * t)
            const gg = Math.round(185 - (185 - 139) * t)
            const bb = Math.round(200 - (200 - 250) * t)
            ctx.strokeStyle = `rgba(${rr},${gg},${bb},${a.toFixed(3)})`
            ctx.beginPath()
            ctx.moveTo(n.x, n.y)
            ctx.lineTo(n2.x, n2.y)
            ctx.stroke()
          }

          if (c + 1 < cols) drawLine(N(r, c + 1))
          if (r + 1 < rows) drawLine(N(r + 1, c))

          const disp = Math.sqrt((n.x - n.ox) * (n.x - n.ox) + (n.y - n.oy) * (n.y - n.oy))
          const dispT = Math.min(1, disp / pull)
          const t = Math.max(near * 0.85, dispT)
          const size = 1.1 + t * 1.8
          const a = idleDot + t * 0.58
          const rr = Math.round(200 - (200 - 167) * t)
          const gg = Math.round(200 - (200 - 139) * t)
          const bb = Math.round(215 - (215 - 250) * t)
          ctx.fillStyle = `rgba(${rr},${gg},${bb},${a.toFixed(3)})`
          ctx.fillRect(n.x - size / 2, n.y - size / 2, size, size)
        }
      }
    }

    const tick = () => {
      raf = 0
      const now = performance.now()
      const mvx = mx - pmx
      const mvy = my - pmy
      let moving = false

      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i]
        let tx = n.ox
        let ty = n.oy

        if (active) {
          const dx = n.ox - mx
          const dy = n.oy - my
          const dist = Math.sqrt(dx * dx + dy * dy)
          if (dist < influence) {
            const force = 1 - dist / influence
            const ease = force * force
            // pull mesh toward cursor + drag along mouse movement (smooth follow)
            const safe = dist || 1
            tx = n.ox - (dx / safe) * ease * pull + mvx * ease * 4.5
            ty = n.oy - (dy / safe) * ease * pull + mvy * ease * 4.5
          }
        }

        if (!reduced) {
          // gentle ambient drift so the mesh is always alive (even without mouse)
          const t = now * 0.00028
          tx += Math.sin(t + n.oy * 0.018) * 0.7
          ty += Math.cos(t * 0.9 + n.ox * 0.018) * 0.7
        }

        const stiffness = reduced ? 0.18 : 0.10
        const damping = reduced ? 0.72 : 0.80
        n.vx = (n.vx + (tx - n.x) * stiffness) * damping
        n.vy = (n.vy + (ty - n.y) * stiffness) * damping
        n.x += n.vx
        n.y += n.vy

        if (Math.abs(n.vx) > 0.01 || Math.abs(n.vy) > 0.01 || Math.abs(n.x - tx) > 0.01 || Math.abs(n.y - ty) > 0.01) {
          moving = true
        }
      }

      pmx = mx
      pmy = my

      draw(false)
      if (moving || (active && now - lastMove < 1400) || !reduced) {
        raf = requestAnimationFrame(tick)
      }
    }

    resize()
    window.addEventListener('resize', resize)
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerleave', onLeave, { passive: true })
    window.addEventListener('blur', onLeave)
    if (!reduced) raf = requestAnimationFrame(tick)

    return () => {
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('blur', onLeave)
      cancelAnimationFrame(raf)
    }
  }, [reduced])

  return <canvas ref={ref} className={cx('pointer-events-none', className)} aria-hidden="true" />
}

function GlassCard({
  children,
  className = '',
  strong = false,
}: {
  children: React.ReactNode
  className?: string
  strong?: boolean
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const spotRef = useRef<HTMLDivElement | null>(null)
  const target = useRef({ x: 0.5, y: 0.35 })
  const current = useRef({ x: 0.5, y: 0.35 })
  const rafRef = useRef(0)
  const activeRef = useRef(false)

  useEffect(() => {
    const tick = () => {
      // lerp suave toward target
      const t = activeRef.current ? 0.12 : 0.06
      current.current.x += (target.current.x - current.current.x) * t
      current.current.y += (target.current.y - current.current.y) * t
      const el = spotRef.current
      if (el) {
        const x = current.current.x * 100
        const y = current.current.y * 100
        el.style.background = `radial-gradient(600px circle at ${x}% ${y}%, rgba(167,139,250,0.14), rgba(167,139,250,0.05) 28%, transparent 62%)`
      }
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafRef.current)
  }, [])

  return (
    <div
      ref={ref}
      onMouseMove={(e) => {
        const r = ref.current?.getBoundingClientRect()
        if (!r) return
        target.current = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
        activeRef.current = true
        if (spotRef.current) spotRef.current.style.opacity = '1'
      }}
      onMouseLeave={() => {
        activeRef.current = false
        if (spotRef.current) spotRef.current.style.opacity = '0'
      }}
      className={[
        'relative rounded-[22px] border border-white/[0.10]',
        strong ? 'bg-[#13131a]/[0.38]' : 'bg-[#101015]/[0.30]',
        'shadow-[0_18px_70px_rgba(0,0,0,0.34)] backdrop-blur-[18px] backdrop-saturate-[1.15]',
        'transition-[background-color,border-color,box-shadow] duration-500',
        className,
      ].join(' ')}
    >
      {/* mouse-follow spotlight (suave, lerp) */}
      <div
        ref={spotRef}
        className="pointer-events-none absolute inset-0 z-0 rounded-[22px] transition-opacity duration-500"
        style={{ opacity: 0 }}
      />
      {/* top sheen */}
      <div className="pointer-events-none absolute inset-x-8 top-0 z-0 h-px bg-gradient-to-r from-transparent via-violet-300/20 to-transparent" />
      {/* subtle inner glass gradient */}
      <div className="pointer-events-none absolute inset-0 z-0 rounded-[22px] bg-gradient-to-b from-white/[0.05] to-transparent" />
      <div className="relative z-[1]">{children}</div>
    </div>
  )
}

function StepRail({ current }: { current: number }) {
  return (
    <div className="flex items-center gap-2">
      {STEPS.map((label, i) => {
        const state = i === current ? 'active' : i < current ? 'done' : 'idle'
        return (
          <div key={label} className="flex items-center gap-2">
            <div className="flex items-center gap-2">
              <div
                className={cx(
                  'grid h-6 w-6 place-items-center rounded-full text-[10px] font-semibold transition-all duration-300',
                  state === 'active' && 'bg-white text-black shadow-[0_0_0_4px_rgba(167,139,250,0.10)]',
                  state === 'done' && 'bg-violet-300/20 text-violet-100 ring-1 ring-violet-300/25',
                  state === 'idle' && 'bg-white/[0.06] text-white/35 border border-white/10',
                )}
              >
                {state === 'done' ? (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : (
                  i + 1
                )}
              </div>
              <span
                className={cx(
                  'hidden sm:inline text-[11px] tracking-wide uppercase',
                  state === 'active' ? 'text-white/90' : state === 'done' ? 'text-violet-100/55' : 'text-white/25',
                )}
              >
                {label}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <div className={cx('mx-1 h-px w-6 sm:w-10', i < current ? 'bg-violet-300/35' : 'bg-white/10')} />
            )}
          </div>
        )
      })}
    </div>
  )
}

function FeaturePill({ icon, title, desc }: { icon: (typeof FEATURES)[number]['icon']; title: string; desc: string }) {
  return (
    <div className="group flex items-start gap-3 rounded-2xl border border-white/[0.06] bg-black/20 p-3.5 transition-colors duration-200 hover:bg-white/[0.03] hover:border-violet-300/15">
      <div className="mt-0.5 flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-violet-500/[0.08] text-violet-200/80 ring-1 ring-violet-400/10 group-hover:ring-violet-300/18 transition-colors">
        <Icon name={icon} />
      </div>
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-white/85">{title}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-white/38">{desc}</p>
      </div>
    </div>
  )
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-2xl border border-white/[0.06] bg-black/15 px-4 py-3.5 transition-colors hover:bg-white/[0.03] hover:border-violet-300/12">
      <div>
        <p className="text-[13px] font-medium text-white/85">{label}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-white/38">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx(
          'relative mt-0.5 inline-flex h-6 w-11 flex-none items-center rounded-full border transition-all duration-200',
          checked ? 'border-violet-300/35 bg-violet-300/25' : 'border-white/10 bg-white/[0.06]',
        )}
      >
        <span
          className={cx(
            'inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200',
            checked ? 'translate-x-6' : 'translate-x-1',
          )}
        />
      </button>
    </label>
  )
}

function ProgressRing({ value }: { value: number }) {
  const size = 132
  const stroke = 8
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const v = Math.max(0, Math.min(100, value))
  const offset = c - (v / 100) * c
  return (
    <div className="relative flex-none" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0)" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="rgba(167,139,250,0)"
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 300ms ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-[22px] font-semibold tracking-tight text-white/90">{Math.round(v)}%</span>
      </div>
    </div>
  )
}

function PrimaryButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode
  onClick?: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-2 rounded-full bg-violet-500/90 px-6 py-2.5 text-[13px] font-medium text-white/95 shadow-[0_8px_24px_rgba(124,58,237,0.22)] transition-all duration-200 hover:bg-violet-400/90 hover:shadow-[0_8px_28px_rgba(124,58,237,0.30)] active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  )
}

function GhostButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode
  onClick?: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-2 rounded-full border border-white/[0.10] bg-transparent px-6 py-2.5 text-[13px] font-medium text-white/70 transition-all duration-200 hover:bg-white/[0.05] hover:text-white/90 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  )
}

const stepVariants = {
  initial: { opacity: 0, y: 16, filter: 'blur(6px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
  exit: { opacity: 0, y: -12, filter: 'blur(6px)' },
}

/* --------------------------------- Main --------------------------------- */

export default function App() {
  const reduced = useReducedMotion()
  const [step, setStep] = useState(0)
  const [installDir, setInstallDir] = useState(APP.defaultInstallDir)
  const [desktopShortcut, setDesktopShortcut] = useState(true)
  const [startMenu, setStartMenu] = useState(true)
  const [installState, setInstallState] = useState<InstallState>('idle')
  const [percent, setPercent] = useState(0)
  const [phase, setPhase] = useState('Aguardando')
  const [message, setMessage] = useState('Pronto para instalar.')
  const [error, setError] = useState<string | null>(null)
  const [log, setLog] = useState<string[]>([])

  // Parallax
  const mx = useMotionValue(0)
  const my = useMotionValue(0)
  const sx = useSpring(mx, { stiffness: 60, damping: 20, mass: 0.8 })
  const sy = useSpring(my, { stiffness: 60, damping: 20, mass: 0.8 })
  const glowX = useTransform(sx, (v) => v * 18)
  const glowY = useTransform(sy, (v) => v * 18)
  const cardX = useTransform(sx, (v) => v * -6)
  const cardY = useTransform(sy, (v) => v * -6)

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (reduced) return
    const r = e.currentTarget.getBoundingClientRect()
    const nx = ((e.clientX - r.left) / r.width - 0.5) * 2
    const ny = ((e.clientY - r.top) / r.height - 0.5) * 2
    mx.set(clamp(nx, -1, 1))
    my.set(clamp(ny, -1, 1))
  }, [mx, my, reduced])

  const handleMouseLeave = useCallback(() => {
    mx.set(0)
    my.set(0)
  }, [mx, my])

  const appendLog = useCallback((line: string) => {
    setLog((prev) => {
      const next = [...prev, `[${new Date().toLocaleTimeString('pt-BR', { hour12: false })}] ${line}`]
      return next.slice(-120)
    })
  }, [])

  useEffect(() => {
    let unlisten: (() => void) | null = null
    tauriListen<ProgressPayload>('install:progress', (payload) => {
      if (!payload) return
      if (typeof payload.percent === 'number') setPercent(clamp(payload.percent, 0, 100))
      if (payload.phase) setPhase(payload.phase)
      if (payload.message) {
        setMessage(payload.message)
        appendLog(payload.message)
      }
    }).then((fn) => {
      unlisten = fn
    })
    return () => {
      if (unlisten) unlisten()
    }
  }, [appendLog])

  const canInstall = installDir.trim().length > 3

  const startInstall = useCallback(async () => {
    if (!canInstall || installState === 'running') return
    setInstallState('running')
    setPercent(0)
    setPhase('Preparando')
    setMessage('Iniciando instalacao...')
    setError(null)
    setLog([])
    appendLog('Instalacao iniciada.')
    setStep(2)

    try {
      const result = await tauriInvoke<{ ok?: boolean; message?: string; installDir?: string }>('install_nebula', {
        options: {
          installDir: installDir.trim(),
          desktopShortcut,
          startMenuShortcut: startMenu,
          launchAfterInstall: false,
        },
      })
      setPercent(100)
      setPhase('Concluido')
      setInstallState('done')
      const finalMsg = result?.message || 'Instalacao concluida com sucesso.'
      setMessage(finalMsg)
      appendLog(finalMsg)
      setTimeout(() => setStep(3), 550)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setInstallState('error')
      setPhase('Erro')
      setError(msg)
      setMessage(msg)
      appendLog(`ERRO: ${msg}`)
    }
  }, [appendLog, canInstall, desktopShortcut, installDir, installState, startMenu])

  const closeApp = useCallback(async () => {
    try {
      const w = window as unknown as { __TAURI__?: { window?: { getCurrentWindow?: () => { close: () => Promise<void> } } } }
      const win = w.__TAURI__?.window?.getCurrentWindow?.()
      if (win?.close) {
        await win.close()
        return
      }
    } catch {
      // ignore
    }
    window.close()
  }, [])

  const launchApp = useCallback(async () => {
    setError(null)
    try {
      await tauriInvoke<string>('launch_nebula', { installDir: installDir.trim() })
      // backend exits the app on success; close as fallback
      void closeApp()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setError(msg || 'Falha ao abrir o Nebula Station.')
    }
  }, [closeApp, installDir])

  return (
    <div
      className="relative min-h-screen w-full overflow-hidden bg-[#050507] text-white"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      {/* Background */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_55%_at_50%_35%,rgba(124,58,237,0.10),rgba(0,0,0,0)_72%)]" />
        <motion.div style={{ x: glowX, y: glowY }} className="absolute -left-24 -top-24 h-[420px] w-[420px] rounded-full bg-violet-500/[0.05] blur-3xl" />
        <motion.div style={{ x: glowX, y: glowY }} className="absolute -bottom-32 -right-20 h-[380px] w-[380px] rounded-full bg-fuchsia-500/[0.03] blur-3xl" />
        <div
          className="absolute inset-0 opacity-[0.02]"
          style={{
            backgroundImage: 'linear-gradient(rgba(255,255,255,0.10) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.10) 1px, transparent 1px)',
            backgroundSize: '72px 72px',
          }}
        />
        {/* Vignette */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(0,0,0,0.52)_100%)]" />
        <PixelGrid className="absolute inset-0 h-full w-full" />
      </div>

      {/* Content */}
      <div className="relative z-10 flex h-full min-h-screen flex-col px-8 py-7">
        {/* Top bar */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <NebulaLogo size={40} />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[14px] font-medium tracking-tight text-white/85">{APP.name}</span>
                <span className="rounded-full border border-violet-300/15 bg-violet-400/[0.08] px-2 py-0.5 text-[9px] font-semibold tracking-[0.18em] text-violet-100/70">
                  {APP.tag}
                </span>
              </div>
              <p className="text-[11px] text-white/35">Instalador v{APP.version}</p>
            </div>
          </div>
          <StepRail current={step} />
        </div>

        {/* Main card */}
        <div className="flex flex-1 items-center justify-center py-6">
          <motion.div style={{ x: cardX, y: cardY }} className="w-full max-w-[980px]">
            <GlassCard strong className="overflow-hidden">
              <div className="grid min-h-[470px] grid-cols-1 md:grid-cols-[1.05fr_0.95fr]">
                {/* Left: hero */}
                <div className="relative flex flex-col justify-between border-b border-white/[0.07] p-8 md:border-b-0 md:border-r md:p-10">
                  <div>
                    <div className="inline-flex items-center gap-2 rounded-full border border-violet-300/12 bg-violet-400/[0.05] px-3 py-1 text-[10px] font-medium tracking-[0.16em] text-violet-100/60">
                      <span className="inline-block h-1.5 w-1.5 rounded-full bg-violet-300/80 shadow-[0_0_8px_rgba(167,139,250,0.55)]" />
                      PLAYSTATION-LIKE EXPERIENCE
                    </div>
                    <h1 className="mt-6 text-[38px] font-semibold leading-[1.08] tracking-[-0.01em] text-white/95 md:text-[46px]">
                      Seu universo.
                      <br />
                      <span className="text-white/45">Pronto para jogar.</span>
                    </h1>
                    <p className="mt-5 max-w-[420px] text-[13px] leading-relaxed text-white/45">
                      O instalador configura o ambiente Nebula Station com dependencias, atalhos e componentes essenciais - em poucos cliques.
                    </p>
                  </div>

                  <div className="mt-8 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {FEATURES.map((f) => (
                      <FeaturePill key={f.title} icon={f.icon} title={f.title} desc={f.desc} />
                    ))}
                  </div>

                  <div className="mt-8 flex items-center gap-4 text-[11px] text-white/35">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-1 w-1 rounded-full bg-violet-300/70" />
                      Windows 10/11
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-1 w-1 rounded-full bg-violet-300/70" />
                      64-bit
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-1 w-1 rounded-full bg-violet-300/70" />
                      ~2 min
                    </span>
                  </div>
                </div>

                {/* Right: step panel */}
                <div className="relative flex flex-col p-8 md:p-10">
                  <AnimatePresence mode="wait" initial={false}>
                    {step === 0 && (
                      <motion.div
                        key="welcome"
                        variants={stepVariants}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                        className="flex h-full flex-col"
                      >
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-white/35">Bem-vindo</p>
                          <h2 className="mt-3 text-[26px] font-semibold tracking-[-0.01em] text-white/95">Instalar o Nebula Station</h2>
                          <p className="mt-3 max-w-[360px] text-[13px] leading-relaxed text-white/50">
                            Vamos preparar tudo para voce. O processo e rapido e pode ser desfeito a qualquer momento pelo Painel de Controle.
                          </p>
                        </div>

                        <div className="mt-8 space-y-3">
                          <div className="flex items-center justify-between rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3">
                            <span className="text-[12px] text-white/45">Destino padrao</span>
                            <span className="font-mono text-[12px] text-white/80">{APP.defaultInstallDir}</span>
                          </div>
                          <div className="flex items-center justify-between rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3">
                            <span className="text-[12px] text-white/45">Versao</span>
                            <span className="text-[12px] font-medium text-white/80">{APP.version}</span>
                          </div>
                        </div>

                        <div className="mt-auto flex items-center justify-between gap-4 pt-10">
                          <p className="text-[11px] text-white/30">Ao continuar, voce concorda em instalar os componentes selecionados.</p>
                          <PrimaryButton onClick={() => setStep(1)}>
                            Continuar
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                              <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </PrimaryButton>
                        </div>
                      </motion.div>
                    )}

                    {step === 1 && (
                      <motion.div
                        key="options"
                        variants={stepVariants}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                        className="flex h-full flex-col"
                      >
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-white/35">Opcoes</p>
                          <h2 className="mt-3 text-[26px] font-semibold tracking-[-0.01em] text-white/95">Personalize a instalacao</h2>
                          <p className="mt-3 text-[13px] leading-relaxed text-white/45">Escolha o destino e os atalhos que deseja criar.</p>
                        </div>

                        <div className="mt-7 space-y-4">
                          <div>
                            <label className="mb-2 block text-[11px] font-medium uppercase tracking-[0.14em] text-white/40">Pasta de instalacao</label>
                            <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-black/30 px-4 py-3 ring-1 ring-transparent transition focus-within:border-violet-300/25 focus-within:ring-violet-400/20">
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-white/35">
                                <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-10Z" />
                              </svg>
                              <input
                                value={installDir}
                                onChange={(e) => setInstallDir(e.target.value)}
                                className="w-full bg-transparent text-[13px] text-white/90 outline-none placeholder:text-white/25"
                                placeholder="C:\\NebulaStation"
                                spellCheck={false}
                              />
                            </div>
                          </div>

                          <div className="space-y-2.5 pt-1">
                            <ToggleRow label="Criar atalho na area de trabalho" hint="Acesso rapido ao Nebula Station." checked={desktopShortcut} onChange={setDesktopShortcut} />
                            <ToggleRow label="Adicionar ao Menu Iniciar" hint="Entrada limpa no menu do Windows." checked={startMenu} onChange={setStartMenu} />
                              </div>
                        </div>

                        <div className="mt-auto flex items-center justify-between gap-4 pt-10">
                          <GhostButton onClick={() => setStep(0)}>Voltar</GhostButton>
                          <PrimaryButton onClick={startInstall} disabled={!canInstall}>
                            Instalar
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                              <path d="M12 3v12M7 11l5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
                              <path d="M5 19h14" strokeLinecap="round" />
                            </svg>
                          </PrimaryButton>
                        </div>
                      </motion.div>
                    )}

                    {step === 2 && (
                      <motion.div
                        key="install"
                        variants={stepVariants}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                        className="flex h-full flex-col"
                      >
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-white/35">Instalacao</p>
                          <h2 className="mt-3 text-[26px] font-semibold tracking-[-0.01em] text-white/95">
                            {installState === 'error' ? 'Algo deu errado' : installState === 'done' ? 'Instalacao concluida' : 'Preparando tudo'}
                          </h2>
                          <p className="mt-3 text-[13px] leading-relaxed text-white/45">
                            {installState === 'error'
                              ? 'O instalador encontrou um problema. Veja o detalhe abaixo.'
                              : 'Configurando o ambiente e copiando os arquivos necessarios.'}
                          </p>
                        </div>

                        <div className="mt-8 flex items-center gap-7">
                          <ProgressRing value={percent} />
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] uppercase tracking-[0.18em] text-white/35">Etapa atual</p>
                            <p className="mt-2 text-[18px] font-semibold text-white/92">{phase}</p>
                            <p className="mt-2 text-[13px] leading-relaxed text-white/50">{message}</p>
                            {installState === 'running' && (
                              <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-violet-300/15 bg-violet-400/[0.06] px-3 py-1.5 text-[11px] text-violet-100/70">
                                <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-violet-300 shadow-[0_0_8px_rgba(167,139,250,0.9)]" />
                                Em andamento
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="mt-8">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                            <motion.div
                              className="h-full rounded-full bg-gradient-to-r from-violet-300 via-violet-400 to-fuchsia-300"
                              initial={{ width: 0 }}
                              animate={{ width: `${clamp(percent, 0, 100)}%` }}
                              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                            />
                          </div>
                          <div className="mt-3 flex items-center justify-between text-[11px] text-white/35">
                            <span>{installDir}</span>
                            <span>{Math.round(percent)}%</span>
                          </div>
                        </div>

                        {error && (
                          <div className="mt-5 rounded-2xl border border-red-400/20 bg-red-400/[0.06] px-4 py-3 text-[12px] leading-relaxed text-red-200/90">
                            {error}
                          </div>
                        )}

                        <div className="mt-auto flex items-center justify-between gap-4 pt-10">
                          <GhostButton onClick={() => setStep(1)} disabled={installState === 'running'}>
                            Voltar
                          </GhostButton>
                          {installState === 'error' ? (
                            <PrimaryButton onClick={startInstall}>Tentar novamente</PrimaryButton>
                          ) : installState === 'done' ? (
                            <PrimaryButton onClick={() => setStep(3)}>
                              Continuar
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                                <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            </PrimaryButton>
                          ) : (
                            <div className="text-[11px] text-white/30">Isso pode levar alguns minutos.</div>
                          )}
                        </div>
                      </motion.div>
                    )}

                    {step === 3 && (
                      <motion.div
                        key="done"
                        variants={stepVariants}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                        className="flex h-full flex-col"
                      >
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-white/35">Concluido</p>
                          <h2 className="mt-3 text-[26px] font-semibold tracking-[-0.01em] text-white/95">Tudo pronto.</h2>
                          <p className="mt-3 text-[13px] leading-relaxed text-white/45">
                            O Nebula Station foi instalado com sucesso. Voce ja pode abrir o launcher e comecar a jogar.
                          </p>
                        </div>

                        <div className="mt-8 flex items-center gap-5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
                          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-violet-300/15 text-violet-200 ring-1 ring-violet-300/20">
                            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                              <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </div>
                          <div>
                            <p className="text-[15px] font-semibold text-white/92">Instalacao concluida</p>
                            <p className="mt-1 text-[12px] text-white/45">O ambiente esta configurado e pronto para uso.</p>
                          </div>
                        </div>

                        <div className="mt-5 space-y-2.5">
                          <div className="flex items-center justify-between rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3">
                            <span className="text-[12px] text-white/45">Local</span>
                            <span className="max-w-[220px] truncate font-mono text-[12px] text-white/80">{installDir}</span>
                          </div>
                          <div className="flex items-center justify-between rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3">
                            <span className="text-[12px] text-white/45">Status</span>
                            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-emerald-300/90">
                              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-300/90" />
                              Pronto
                            </span>
                          </div>
                          {error ? (
                            <div className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.07] px-4 py-3 text-[12px] text-rose-200/90">
                              {error}
                            </div>
                          ) : null}
                        </div>

                        <div className="mt-auto flex items-center justify-between gap-4 pt-10">
                          <GhostButton onClick={closeApp}>Fechar</GhostButton>
                          <PrimaryButton onClick={launchApp}>
                            Abrir Nebula Station
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                              <path d="M7 17 17 7M9 7h8v8" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </PrimaryButton>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </GlassCard>
          </motion.div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between text-[10px] tracking-wide text-white/25">
          <span>Nebula Station Setup</span>
          <span>Windows 10/11 x64</span>
        </div>
      </div>
    </div>
  )
}

