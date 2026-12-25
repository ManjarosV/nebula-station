import { useCallback, useEffect, useMemo, useState } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'

type InstallState = 'idle' | 'running' | 'done' | 'error'
interface ProgressPayload { percent?: number; message?: string; phase?: string }
interface InstallResult { ok?: boolean; message?: string; installDir?: string }

function getTauriInvoke(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null {
  const w = window as unknown as { __TAURI__?: { core?: { invoke?: Function }; tauri?: { invoke?: Function }; invoke?: Function } }
  if (!w.__TAURI__) return null
  if (w.__TAURI__.core?.invoke) return w.__TAURI__.core.invoke.bind(w.__TAURI__.core)
  if (w.__TAURI__.tauri?.invoke) return w.__TAURI__.tauri.invoke.bind(w.__TAURI__.tauri)
  if (w.__TAURI__.invoke) return w.__TAURI__.invoke.bind(w.__TAURI__)
  return null
}
async function tauriInvoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const inv = getTauriInvoke()
  if (!inv) throw new Error('Tauri runtime indisponível. Abra pelo instalador (não pelo navegador).')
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

const APP = { name: 'Nebula Station', version: '0.10.5', fallbackInstallDir: 'C:\\NebulaStation' }
const PERKS = [
  { k: 'Biblioteca unificada', v: 'PC + ROMs em um só lugar.' },
  { k: 'Visual de console', v: 'Navegação fluida por controle/teclado.' },
  { k: 'Pronto pra jogar', v: 'Atalhos e ambiente configurados.' },
]
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n))
const cx = (...v: Array<string | false | null | undefined>) => v.filter(Boolean).join(' ')

function ReactiveMesh({ reduced }: { reduced: boolean }) {
  useEffect(() => {
    const canvas = document.getElementById('nebula-mesh') as HTMLCanvasElement | null
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let w = 0, h = 0, dpr = 1, raf = 0
    let mx = window.innerWidth * 0.45
    let my = window.innerHeight * 0.45
    let tx = mx
    let ty = my
    let hasPointer = false
    let lastMove = -99999
    let activity = 0
    let t0 = performance.now()
    const gap = 28
    type Dot = { ox: number; oy: number; ph: number; speed: number; size: number; tw: number }
    type Spark = { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number }
    const dots: Dot[] = []
    const sparks: Spark[] = []
    let lastSpark = 0
    const build = () => {
      dots.length = 0
      const cols = Math.ceil(w / gap) + 4
      const rows = Math.ceil(h / gap) + 4
      const offX = (w - (cols - 1) * gap) / 2
      const offY = (h - (rows - 1) * gap) / 2
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const seed = Math.abs((r * 73856093) ^ (c * 19349663)) % 1000
        dots.push({
          ox: offX + c * gap + ((seed % 9) - 4),
          oy: offY + r * gap + (((seed / 9) | 0) % 9 - 4),
          ph: (seed % 628) / 100,
          speed: 22 + (seed % 38),
          size: 1.6 + (seed % 22) / 10,
          tw: 0.6 + (seed % 40) / 100,
        })
      }
    }
    const spawnSparks = (now: number) => {
      if (!hasPointer || (now - lastMove) > 140) return
      if (now - lastSpark < 28) return
      lastSpark = now
      const count = 2 + ((Math.random() * 2) | 0)
      for (let i = 0; i < count; i++) {
        const ang = -Math.PI / 2 + (Math.random() - 0.5) * 1.2
        const spd = 18 + Math.random() * 28
        sparks.push({
          x: mx + (Math.random() - 0.5) * 18,
          y: my + (Math.random() - 0.5) * 10,
          vx: Math.cos(ang) * spd * 0.25,
          vy: Math.sin(ang) * spd,
          life: 1,
          max: 0.55 + Math.random() * 0.45,
          size: 1.2 + Math.random() * 1.8,
        })
      }
      if (sparks.length > 90) sparks.splice(0, sparks.length - 90)
    }
    const draw = (now: number) => {
      ctx.clearRect(0, 0, w, h)
      const time = (now - t0) * 0.001
      const moving = hasPointer && (now - lastMove) < 900
      const targetAct = moving ? 1 : 0
      activity += (targetAct - activity) * (moving ? 0.18 : 0.045)
      if (activity < 0.01) activity = 0
      if (activity > 0.99) activity = 1
      if (hasPointer) { mx += (tx - mx) * 0.2; my += (ty - my) * 0.2 }
      const radius = 260
      spawnSparks(now)

      // IDLE: pixel particles falling vertically with fade in/out (always visible)
      for (let i = 0; i < dots.length; i++) {
        const d = dots[i]
        const fall = ((d.oy + time * d.speed * 2.8 + d.ph * 70) % (h + gap * 2)) - gap
        const pulse = Math.sin(time * (0.9 + (d.tw - 0.6) * 0.35) + d.ph)
        const fade = pulse * 0.5 + 0.5
        const gate = Math.max(0, Math.sin(time * 0.55 + d.ph * 1.7))
        const vis = fade * (0.25 + gate * 0.75)
        const dxm = d.ox - mx
        const dym = fall - my
        const dm = Math.sqrt(dxm * dxm + dym * dym) || 1
        const near = Math.max(0, 1 - dm / (radius * 0.95))
        const baseA = 0.10 + vis * 0.55
        const a = baseA * (1 - near * activity * 0.9)
        if (a > 0.012) {
          const s = d.size + vis * 1.6
          ctx.fillStyle = `rgba(196, 170, 255, ${a.toFixed(3)})`
          ctx.fillRect(d.ox - s / 2, fall - s / 2, s, s)
          const ta = a * 0.35
          ctx.fillStyle = `rgba(140, 105, 235, ${ta.toFixed(3)})`
          ctx.fillRect(d.ox - Math.max(1, s * 0.25), fall - 10 - vis * 6, Math.max(1.2, s * 0.5), 8 + vis * 6)
          // twinkle sparkle ocasional
          const twk = Math.sin(time * 3.2 + d.ph * 4.3)
          if (twk > 0.965 && vis > 0.45) {
            const sa = Math.min(0.9, a + 0.35)
            ctx.fillStyle = `rgba(245, 235, 255, ${sa.toFixed(3)})`
            ctx.fillRect(d.ox - 1.2, fall - 1.2, 2.4, 2.4)
          }
        }
      }

      // ACTIVE: glow + bright pixels around mouse position (only while moving)
      if (activity > 0.005 && hasPointer) {
        const g = ctx.createRadialGradient(mx, my, 0, mx, my, radius * 1.35)
        g.addColorStop(0, `rgba(165, 120, 255, ${0.30 * activity})`)
        g.addColorStop(0.35, `rgba(125, 85, 255, ${0.14 * activity})`)
        g.addColorStop(1, 'rgba(120, 80, 255, 0)')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, w, h)

        // anel suave de energia
        const ringR = 38 + Math.sin(time * 2.2) * 3
        ctx.beginPath()
        ctx.arc(mx, my, ringR, 0, Math.PI * 2)
        ctx.strokeStyle = `rgba(200, 175, 255, ${0.10 * activity})`
        ctx.lineWidth = 1
        ctx.stroke()

        for (let i = 0; i < dots.length; i++) {
          const d = dots[i]
          const driftY = ((d.oy + time * d.speed * 1.4 + d.ph * 40) % (h + gap * 2)) - gap
          const dx = d.ox - mx
          const dy = driftY - my
          const dist = Math.sqrt(dx * dx + dy * dy) || 1
          const t = Math.max(0, 1 - dist / radius)
          if (t <= 0.03) continue
          // suave: puxa levemente pra cima perto do cursor (sem distorcao radial)
          const lift = t * t * 12 * activity
          const px = d.ox
          const py = driftY - lift
          const alpha = (0.14 + t * 0.75) * activity
          const size = 1.5 + t * 1.8
          ctx.fillStyle = `rgba(240, 228, 255, ${alpha.toFixed(3)})`
          ctx.fillRect(px - size / 2, py - size / 2, size, size)
        }
      }

      // Rastro: quadradinhos subindo e sumindo (puxa pra cima)
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i]
        sp.x += sp.vx * 0.016
        sp.y += sp.vy * 0.016
        sp.vy *= 0.985
        sp.life -= 0.016 / sp.max
        if (sp.life <= 0 || sp.y < -20) { sparks.splice(i, 1); continue }
        const a = Math.max(0, sp.life) * 0.55 * (0.35 + activity * 0.65)
        const sz = sp.size * (0.7 + sp.life * 0.5)
        ctx.fillStyle = `rgba(225, 205, 255, ${a.toFixed(3)})`
        ctx.fillRect(sp.x - sz / 2, sp.y - sz / 2, sz, sz)
      }

      raf = requestAnimationFrame(draw)
    }
    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      w = Math.floor(rect.width || window.innerWidth)
      h = Math.floor(rect.height || window.innerHeight)
      if (w < 10) w = window.innerWidth
      if (h < 10) h = window.innerHeight
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.floor(w * dpr)
      canvas.height = Math.floor(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      build()
    }
    const onMove = (e: PointerEvent) => { tx = e.clientX; ty = e.clientY; hasPointer = true; lastMove = performance.now() }
    const onLeave = () => { hasPointer = false }
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('mousemove', onMove as any, { passive: true })
    window.addEventListener('pointerleave', onLeave, { passive: true })
    window.addEventListener('blur', onLeave)
    window.addEventListener('resize', resize)
    resize()
    setTimeout(resize, 80)
    setTimeout(resize, 300)
    raf = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('mousemove', onMove as any)
      window.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('blur', onLeave)
      window.removeEventListener('resize', resize)
    }
  }, [reduced])
  return <canvas id="nebula-mesh" className="absolute inset-0 h-full w-full" aria-hidden="true" style={{ zIndex: 5, pointerEvents: 'none' }} />
}

function Stars() {
  const [p, setP] = useState({ x: 0, y: 0 })
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const nx = (e.clientX / window.innerWidth - 0.5) * 2
      const ny = (e.clientY / window.innerHeight - 0.5) * 2
      setP({ x: nx, y: ny })
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => window.removeEventListener('pointermove', onMove)
  }, [])
  const dots = useMemo(() => Array.from({ length: 90 }, (_, i) => ({
    id: i,
    left: `${(i * 37) % 100}%`,
    top: `${(i * 53) % 100}%`,
    size: i % 9 === 0 ? 2.4 : i % 4 === 0 ? 1.6 : 1.1,
    delay: (i % 10) * 0.35,
    dur: 3.5 + (i % 7) * 0.65,
    a: 0.15 + (i % 4) * 0.12,
    depth: 0.3 + (i % 5) * 0.18,
  })), [])
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {dots.map((d) => (
        <span key={d.id} className="star" style={{ left: d.left, top: d.top, width: d.size, height: d.size, animationDelay: `${d.delay}s`, animationDuration: `${d.dur}s`, opacity: d.a, transform: `translate(${(-p.x * d.depth * 6).toFixed(2)}px, ${(-p.y * d.depth * 6).toFixed(2)}px)` }} />
      ))}
    </div>
  )
}

function NebulaCore({ percent, state, reduced }: { percent: number; state: InstallState; reduced: boolean }) {
  const p = clamp(percent, 0, 100)
  const r = 86
  const c = 2 * Math.PI * r
  const offset = c - (p / 100) * c
  const active = state === 'running'
  const done = state === 'done'
  return (
    <div className="relative mx-auto grid place-items-center" style={{ width: 260, height: 260 }} aria-hidden="true">
      <div className={cx('absolute inset-0 rounded-full nebula-glow', active && 'nebula-glow-active', done && 'nebula-glow-done')} />
      {!reduced && <div className={cx('absolute inset-[18px] rounded-full nebula-orbit', active && 'nebula-orbit-fast')} />}
      {!reduced && <div className="absolute inset-[44px] rounded-full nebula-orbit nebula-orbit-rev" style={{ animationDuration: '18s' }} />}
      <svg width="260" height="260" className="absolute inset-0 -rotate-90">
        <defs>
          <linearGradient id="ring" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#c4b5fd" />
            <stop offset="50%" stopColor="#8b5cf6" />
            <stop offset="100%" stopColor="#d946ef" />
          </linearGradient>
        </defs>
        <circle cx="130" cy="130" r={r} stroke="rgba(255,255,255,0.07)" strokeWidth="10" fill="none" />
        <circle cx="130" cy="130" r={r} stroke="url(#ring)" strokeWidth="10" fill="none" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={offset} style={{ transition: 'stroke-dashoffset 420ms cubic-bezier(.22,1,.36,1)', filter: 'drop-shadow(0 0 8px rgba(167,139,250,.55))' }} />
      </svg>
      <div className="relative z-10 flex flex-col items-center justify-center text-center">
        <div className={cx('mb-2 grid place-items-center rounded-2xl bg-white/[0.06] ring-1 ring-white/10', done ? 'h-14 w-14' : 'h-14 w-14')}>
          {done ? (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#c4b5fd" strokeWidth="1.8"><path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          ) : (
            <div className="core-orb" aria-hidden="true">
              <span className="core-orb-inner" />
            </div>
          )}
        </div>
        <div className="text-[34px] font-semibold tracking-tight text-white">{Math.round(p)}<span className="text-violet-200/70">%</span></div>
        <div className="mt-1 text-[11px] uppercase tracking-[0.22em] text-white/40">{done ? 'concluído' : active ? 'instalando' : 'pronto'}</div>
      </div>
    </div>
  )
}

function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cx('flex cursor-pointer items-start justify-between gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3.5 transition hover:bg-white/[0.05]', disabled && 'opacity-60 cursor-not-allowed')}>
      <div>
        <p className="text-[13px] font-medium text-white/90">{label}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-white/45">{hint}</p>
      </div>
      <button type="button" role="switch" aria-checked={checked} disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        className={cx('relative mt-0.5 inline-flex h-6 w-11 flex-none items-center rounded-full border transition-all duration-200', checked ? 'border-violet-300/40 bg-violet-400/30' : 'border-white/10 bg-white/[0.06]')}>
        <span className={cx('inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200', checked ? 'translate-x-6' : 'translate-x-1')} />
      </button>
    </label>
  )
}

export default function App() {
  const reduced = useReducedMotion() ?? false
  const [installDir, setInstallDir] = useState(APP.fallbackInstallDir)
  useEffect(() => {
    tauriInvoke<string>('get_default_install_path').then((p) => {
      if (typeof p === 'string' && p.trim()) setInstallDir((prev) => (prev === APP.fallbackInstallDir ? p : prev))
    }).catch(() => {})
  }, [])
  const [desktopShortcut, setDesktopShortcut] = useState(true)
  const [launchAfter, setLaunchAfter] = useState(true)
  const [showOptions, setShowOptions] = useState(false)
  const [state, setState] = useState<InstallState>('idle')
  const [percent, setPercent] = useState(0)
  const [phase, setPhase] = useState('Pronto')
  const [message, setMessage] = useState('Tudo pronto para instalar o Nebula Station no seu PC.')
  const [error, setError] = useState<string | null>(null)
  const [log, setLog] = useState<string[]>([])
  const [installPathFinal, setInstallPathFinal] = useState(APP.fallbackInstallDir)

  const canInstall = installDir.trim().length > 3 && state !== 'running'
  const busy = state === 'running'
  const done = state === 'done'

  const appendLog = useCallback((line: string) => {
    setLog((prev) => [...prev.slice(-120), `[${new Date().toLocaleTimeString('pt-BR', { hour12: false })}] ${line}`])
  }, [])

  useEffect(() => {
    let unlisten: (() => void) | null = null
    tauriListen<ProgressPayload>('install:progress', (payload) => {
      if (!payload) return
      if (typeof payload.percent === 'number') setPercent(clamp(payload.percent, 0, 100))
      if (payload.phase) setPhase(payload.phase)
      if (payload.message) { setMessage(payload.message); appendLog(payload.message) }
    }).then((fn) => { unlisten = fn })
    return () => { if (unlisten) unlisten() }
  }, [appendLog])

  const startInstall = useCallback(async () => {
    if (!canInstall) return
    setError(null); setState('running'); setPercent(0); setPhase('Preparando'); setMessage('Iniciando instalação...'); setLog([])
    appendLog('Instalação iniciada.')
    try {
      const result = await tauriInvoke<InstallResult>('install_nebula', {
        options: {
          installPath: installDir.trim(),
          createDesktopShortcut: desktopShortcut,
          launchAfterInstall: false, // we launch explicitly so user sees success screen
        },
      })
      const finalPath = (result && (result as InstallResult).installDir) || installDir.trim()
      setInstallPathFinal(finalPath)
      setPercent(100); setPhase('Concluído'); setState('done')
      const msg = (result && (result as InstallResult).message) || 'Instalação concluída com sucesso.'
      setMessage(msg); appendLog(msg)
      if (launchAfter) {
        appendLog('Abrindo Nebula Station...')
        try {
          await tauriInvoke<string>('launch_nebula', { installDir: finalPath })
          await closeApp()
        } catch (e) {
          const m = e instanceof Error ? e.message : String(e)
          setError(`Instalado, mas não foi possível abrir automaticamente: ${m}`)
          appendLog(`AVISO: ${m}`)
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setState('error'); setPhase('Erro'); setError(msg); setMessage(msg); appendLog(`ERRO: ${msg}`)
    }
  }, [appendLog, canInstall, desktopShortcut, installDir, launchAfter])

  const closeApp = useCallback(async () => {
    try {
      const w = window as unknown as { __TAURI__?: { window?: { getCurrentWindow?: () => { close: () => Promise<void> } } } }
      const win = w.__TAURI__?.window?.getCurrentWindow?.()
      if (win?.close) { await win.close(); return }
    } catch { /* ignore */ }
    window.close()
  }, [])

  const launchApp = useCallback(async () => {
    setError(null)
    try {
      await tauriInvoke<string>('launch_nebula', { installDir: installPathFinal || installDir.trim() })
      await closeApp()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setError(msg || 'Falha ao abrir o Nebula Station.')
    }
  }, [closeApp, installDir, installPathFinal])

  const title = done ? 'Tudo pronto.' : state === 'error' ? 'Algo deu errado' : busy ? 'Instalando o Nebula Station' : 'Seu launcher. Pronto para jogar.'
  const subtitle = done
    ? 'O Nebula Station foi instalado. Abra agora e comece a jogar.'
    : state === 'error'
      ? 'A instalação não foi concluída. Você pode tentar novamente sem perder as opções.'
      : busy
        ? 'Configurando o ambiente e copiando os arquivos. Isso leva só um instante.'
        : 'Uma central de jogos com visual de console para Windows. Instale em poucos cliques.'

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#05050a] text-white">
      {/* background */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_30%,rgba(124,58,237,0.22),rgba(5,5,10,0)_70%)]" />
        <div className="absolute -left-32 -top-32 h-[420px] w-[420px] rounded-full bg-violet-600/20 blur-3xl" />
        <div className="absolute -bottom-24 -right-24 h-[380px] w-[380px] rounded-full bg-fuchsia-500/15 blur-3xl" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(0,0,0,0.6)_100%)]" />
        <div className="absolute inset-0 opacity-[0.035]" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.08) 1px, transparent 1px)', backgroundSize: '64px 64px' }} />
        <ReactiveMesh reduced={reduced} />
      </div>
      <Stars />

      <div className="relative z-10 mx-auto flex min-h-screen max-w-[1180px] flex-col px-6 py-6 sm:px-8">
        {/* top bar */}
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-violet-500/15 ring-1 ring-violet-300/20 shadow-[0_0_24px_rgba(124,58,237,0.25)]">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M12 2l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 16.9 6.2 20l1.1-6.6L2.6 8.8l6.5-.9L12 2z" fill="#c4b5fd" fillOpacity="0.95" /><circle cx="12" cy="12" r="2.2" fill="#0b0b12" /></svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[15px] font-semibold tracking-tight text-white/95">{APP.name}</span>
                <span className="rounded-full border border-violet-300/20 bg-violet-400/10 px-2 py-0.5 text-[9px] font-semibold tracking-[0.18em] text-violet-100/80">SETUP</span>
              </div>
              <p className="text-[11px] text-white/40">Instalador para Windows • v{APP.version}</p>
            </div>
          </div>
          <a href="https://github.com/ManjarosV" target="_blank" rel="noreferrer" className="hidden sm:inline-flex items-center gap-2 rounded-full border border-violet-300/15 bg-white/[0.03] px-3 py-1.5 text-[11px] text-white/55 hover:text-violet-100 hover:border-violet-300/35 hover:bg-violet-400/[0.08] transition" title="github.com/ManjarosV">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true" style={{imageRendering:'pixelated'}} shapeRendering="crispEdges">
              <path d="M5 1h6v1h2v1h1v2h1v6h-1v2h-1v1h-2v1h-1v-2h1v-1h1v-1h1V6h-1V4h-1V3H6v1H5v2H4v5h1v1h1v1h1v2H6v-1H4v-1H3v-2H2V5h1V3h1V2h1V1z"/>
              <path d="M6 11h1v1h2v-1h1v2H9v1H7v-1H6v-2z"/>
              <rect x="5" y="5" width="1" height="1"/><rect x="10" y="5" width="1" height="1"/>
              <rect x="6" y="7" width="4" height="1"/>
            </svg>
            <span style={{fontFamily:'ui-monospace, Consolas, monospace', letterSpacing:'0.12em', fontWeight:700}}>ManjarosV</span>
          </a>
        </header>

        {/* main */}
        <main className="grid flex-1 items-center gap-8 py-8 lg:grid-cols-[1.05fr_0.95fr]">
          {/* left: hero */}
          <section className="order-2 lg:order-1">
            <p className="inline-flex items-center gap-2 rounded-full border border-violet-300/15 bg-violet-400/[0.07] px-3 py-1 text-[10px] font-semibold tracking-[0.2em] text-violet-100/70">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-violet-300 shadow-[0_0_8px_rgba(167,139,250,.9)]" />
              A EXPERIÊNCIA DE CONSOLE NO SEU PC
            </p>
            <h1 className="mt-5 text-[38px] font-semibold leading-[1.06] tracking-[-0.02em] text-white sm:text-[50px]">
              {busy ? <><span className="text-violet-200">Instalando</span><br /><span className="text-white/55">seu universo.</span></>
                : done ? <><span className="text-violet-200">Pronto.</span><br /><span className="text-white/55">Hora de jogar.</span></>
                : <>{`Seu universo.`}<br /><span className="text-white/50">Pronto para jogar.</span></>}
            </h1>
            <p className="mt-5 max-w-[520px] text-[14px] leading-relaxed text-white/55">{subtitle}</p>

            <div className="mt-8 grid gap-3 sm:grid-cols-3">
              {PERKS.map((f) => (
                <div key={f.k} className="rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3.5 backdrop-blur-sm">
                  <p className="text-[13px] font-medium text-white/90">{f.k}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-white/45">{f.v}</p>
                </div>
              ))}
            </div>

            {/* status / error */}
            <div className="mt-6 min-h-[56px]">
              <AnimatePresence mode="wait">
                {error ? (
                  <motion.div key="err" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-2xl border border-red-400/25 bg-red-400/[0.08] px-4 py-3 text-[12px] leading-relaxed text-red-100/90">
                    <span className="font-medium text-red-200">Erro: </span>{error}
                  </motion.div>
                ) : (
                  <motion.div key="status" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex items-center gap-3 text-[12px] text-white/50">
                    <span className={cx('inline-block h-2 w-2 rounded-full', busy ? 'bg-violet-300 animate-pulse shadow-[0_0_10px_rgba(167,139,250,.9)]' : done ? 'bg-emerald-400 shadow-[0_0_10px_rgba(74,222,128,.8)]' : 'bg-violet-300/70')} />
                    <span className="truncate">{message}</span>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <p className="mt-6 text-[11px] text-white/30">Ao instalar, os atalhos e o registro do app são configurados no Windows. Você pode remover pelo Painel de Controle.</p>
          </section>

          {/* right: action card */}
          <section className="order-1 lg:order-2">
            <div className="rounded-[28px] border border-white/[0.10] bg-[#101018]/70 p-6 shadow-[0_24px_80px_rgba(0,0,0,0.45)] backdrop-blur-xl sm:p-8">
              <NebulaCore percent={percent} state={state} reduced={reduced} />

              <div className="mt-6">
                <div className="mb-2 flex items-center justify-between text-[11px] text-white/40">
                  <span className="uppercase tracking-[0.18em]">{phase}</span>
                  <span>{Math.round(percent)}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <motion.div className="h-full rounded-full bg-gradient-to-r from-violet-300 via-violet-500 to-fuchsia-400"
                    initial={{ width: 0 }} animate={{ width: `${clamp(percent, 0, 100)}%` }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }} />
                </div>
              </div>

              {/* actions */}
              <div className="mt-7 flex flex-col gap-3">
                {!done ? (
                  <>
                    <button type="button" onClick={startInstall} disabled={!canInstall}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-violet-500 px-6 py-3.5 text-[14px] font-semibold text-white shadow-[0_10px_30px_rgba(124,58,237,0.35)] transition hover:bg-violet-400 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300">
                      {busy ? (<><span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />Instalando...</>) : state === 'error' ? 'Tentar novamente' : 'Instalar agora'}
                      {!busy && <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 3v12M7 11l5 5 5-5" strokeLinecap="round" strokeLinejoin="round" /><path d="M5 19h14" strokeLinecap="round" /></svg>}
                    </button>
                    <button type="button" onClick={() => setShowOptions((v) => !v)} disabled={busy}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-white/10 bg-white/[0.02] px-6 py-3 text-[13px] font-medium text-white/75 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300">
                      {showOptions ? 'Ocultar opções' : 'Personalizar opções'}
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={cx('transition-transform', showOptions && 'rotate-180')}><path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={launchApp}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-violet-500 px-6 py-3.5 text-[14px] font-semibold text-white shadow-[0_10px_30px_rgba(124,58,237,0.35)] transition hover:bg-violet-400 active:scale-[0.985] focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300">
                      Abrir Nebula Station
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M7 17 17 7M9 7h8v8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    </button>
                    <button type="button" onClick={closeApp}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-white/10 bg-white/[0.02] px-6 py-3 text-[13px] font-medium text-white/75 transition hover:bg-white/[0.06] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300">
                      Fechar
                    </button>
                  </>
                )}
              </div>

              {/* options */}
              <AnimatePresence initial={false}>
                {showOptions && !done && (
                  <motion.div key="opts" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
                    <div className="mt-6 space-y-4 border-t border-white/[0.08] pt-5">
                      <div>
                        <label htmlFor="install-dir" className="mb-2 block text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">Pasta de instalação</label>
                        <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-black/25 px-4 py-3 focus-within:border-violet-300/30 focus-within:ring-1 focus-within:ring-violet-300/20">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="flex-none text-white/35"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-10Z" /></svg>
                          <input id="install-dir" value={installDir} onChange={(e) => setInstallDir(e.target.value)} disabled={busy}
                            className="w-full bg-transparent text-[13px] text-white/90 outline-none placeholder:text-white/25 disabled:opacity-60" placeholder={APP.fallbackInstallDir} spellCheck={false} />
                        </div>
                        <p className="mt-2 text-[11px] text-white/30">Padr?o: {installDir || APP.fallbackInstallDir}</p>
                      </div>
                      <div className="space-y-2.5">
                        <Toggle label="Criar atalho na área de trabalho" hint="Acesso rápido ao Nebula Station." checked={desktopShortcut} onChange={setDesktopShortcut} disabled={busy} />
                        <Toggle label="Abrir após instalar" hint="Inicia o Nebula Station quando terminar." checked={launchAfter} onChange={setLaunchAfter} disabled={busy} />
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* log (small, during/after install) */}
              {(busy || done || state === 'error') && log.length > 0 && (
                <details className="mt-5 group">
                  <summary className="cursor-pointer list-none text-[11px] text-white/35 hover:text-white/60 select-none">
                    <span className="inline-flex items-center gap-2"><span className="inline-block transition-transform group-open:rotate-90">▸</span>Detalhes da instalação</span>
                  </summary>
                  <div className="mt-2 max-h-28 overflow-auto rounded-xl border border-white/[0.06] bg-black/30 px-3 py-2 font-mono text-[10px] leading-relaxed text-white/45">
                    {log.slice(-8).map((l, i) => <div key={i} className="whitespace-pre-wrap break-words">{l}</div>)}
                  </div>
                </details>
              )}
            </div>
          </section>
        </main>

        <footer className="flex items-center justify-between gap-4 border-t border-white/[0.06] pt-4 text-[10px] tracking-wide text-white/25">
          <span>© 2026 Nebula Station • ManjarosV & isplay136</span>
          <span>Instalador gráfico seguro (sem NSIS)</span>
        </footer>
      </div>
    </div>
  )
}
