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

const APP = { name: 'Nebula Station', version: '0.10.5', defaultInstallDir: 'C:\\NebulaStation' }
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
    let mx = window.innerWidth * 0.35
    let my = window.innerHeight * 0.45
    let tx = mx
    let ty = my
    let hasPointer = false
    let lastMove = -99999
    let activity = 0 // 0..1 fades in on move, fades out when idle
    let t0 = performance.now()
    const gap = 34
    type Dot = { ox: number; oy: number; ph: number; speed: number; len: number }
    const dots: Dot[] = []
    const build = () => {
      dots.length = 0
      const cols = Math.ceil(w / gap) + 4
      const rows = Math.ceil(h / gap) + 4
      const offX = (w - (cols - 1) * gap) / 2
      const offY = (h - (rows - 1) * gap) / 2
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const seed = (r * 17 + c * 31) % 100
        dots.push({ ox: offX + c * gap, oy: offY + r * gap, ph: (r * 7 + c * 13) * 0.45, speed: 18 + (seed % 22), len: 0.6 + (seed % 40) / 100 })
      }
    }
    const draw = (now: number) => {
      ctx.clearRect(0, 0, w, h)
      const time = (now - t0) * 0.001
      const moving = !reduced && hasPointer && (now - lastMove) < 850
      // smooth activity fade (glow/pixels appear on move, fade out when stopped)
      const targetAct = moving ? 1 : 0
      activity += (targetAct - activity) * (moving ? 0.14 : 0.035)
      if (activity < 0.01) activity = 0
      if (activity > 0.99) activity = 1

      // cursor position follows mouse
      if (hasPointer) {
        mx += (tx - mx) * 0.16
        my += (ty - my) * 0.16
      }
      const radius = 260

      // IDLE LAYER: pixels falling vertically with fade appearing/disappearing
      for (let i = 0; i < dots.length; i++) {
        const d = dots[i]
        if (reduced) {
          // static subtle dots (accessible)
          ctx.fillStyle = 'rgba(150, 130, 225, 0.12)'
          ctx.fillRect(d.ox - 1.5, d.oy - 1.5, 3, 3)
        } else {
          const fall = (d.oy + time * d.speed * 2.4 + d.ph * 40) % (h + gap * 2) - gap
          const fade = Math.sin(time * 0.9 + d.ph) * 0.5 + 0.5 // 0..1 appear/disappear
          // fade out falling pixels where the mouse glow is active
          const dxm = d.ox - mx
          const dym = fall - my
          const dm = Math.sqrt(dxm * dxm + dym * dym) || 1
          const near = Math.max(0, 1 - dm / (radius * 0.9))
          const idleAlpha = (0.04 + fade * 0.30) * d.len * (1 - near * activity * 0.95)
          if (idleAlpha > 0.008) {
            ctx.fillStyle = `rgba(175, 150, 235, ${idleAlpha.toFixed(3)})`
            ctx.fillRect(d.ox - 1.5, fall - 1.5, 3, 3)
            // faint trail
            ctx.fillStyle = `rgba(140, 110, 220, ${(idleAlpha * 0.35).toFixed(3)})`
            ctx.fillRect(d.ox - 1, fall - 10, 2, 8)
          }
        }
      }

      // ACTIVE LAYER: glow + mesh pixels ONLY near mouse, ONLY when moving (fades with activity)
      if (activity > 0 && hasPointer && !reduced) {
        // soft glow at mouse position
        const g = ctx.createRadialGradient(mx, my, 0, mx, my, radius * 1.4)
        g.addColorStop(0, `rgba(150, 110, 255, ${0.28 * activity})`)
        g.addColorStop(0.35, `rgba(124, 80, 255, ${0.13 * activity})`)
        g.addColorStop(1, 'rgba(124, 80, 255, 0)')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, w, h)

        for (let i = 0; i < dots.length; i++) {
          const d = dots[i]
          const dx = d.ox - mx
          const dy = d.oy - my
          const dist = Math.sqrt(dx * dx + dy * dy) || 1
          const t = Math.max(0, 1 - dist / radius)
          if (t <= 0.03) continue
          const pull = t * t * 30
          const px = d.ox + (dx / dist) * pull
          const py = d.oy + (dy / dist) * pull
          const alpha = (0.08 + t * 0.85) * activity
          const size = 2.2 + t * 5.0
          // glow pixel
          ctx.fillStyle = `rgba(139, 92, 246, ${(alpha * 0.25).toFixed(3)})`
          ctx.fillRect(px - size, py - size, size * 2, size * 2)
          ctx.fillStyle = `rgba(225, 205, 255, ${alpha.toFixed(3)})`
          ctx.fillRect(px - size / 2, py - size / 2, size, size)
          // mesh lines revealed only around cursor
          const hA = (t * 0.45 * activity).toFixed(3)
          if (t > 0.06) {
            ctx.strokeStyle = `rgba(185, 155, 255, ${hA})`
            ctx.lineWidth = 0.7 + t * 1.0
            ctx.beginPath(); ctx.moveTo(px - gap * 0.7, py); ctx.lineTo(px + gap * 0.7, py); ctx.stroke()
            ctx.beginPath(); ctx.moveTo(px, py - gap * 0.7); ctx.lineTo(px, py + gap * 0.7); ctx.stroke()
          }
        }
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
    window.addEventListener('pointerleave', onLeave, { passive: true })
    window.addEventListener('resize', resize)
    resize()
    setTimeout(resize, 80)
    setTimeout(resize, 300)
    raf = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerleave', onLeave); window.removeEventListener('resize', resize) }
  }, [reduced])
  return <canvas id="nebula-mesh" className="absolute inset-0 h-full w-full" aria-hidden="true" style={{ zIndex: 5, pointerEvents: 'none' }} />
}

function Stars() {
  // static decorative stars (no layout cost, no motion dependency)
  const dots = useMemo(() => Array.from({ length: 42 }, (_, i) => ({
    id: i,
    left: `${(i * 37) % 100}%`,
    top: `${(i * 53) % 100}%`,
    size: 1 + (i % 3),
    delay: (i % 7) * 0.6,
    dur: 3 + (i % 5),
    alpha: 0.15 + (i % 4) * 0.12,
  })), [])
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {dots.map((d) => (
        <span key={d.id} className="star" style={{ left: d.left, top: d.top, width: d.size, height: d.size, animationDelay: `${d.delay}s`, animationDuration: `${d.dur}s`, opacity: d.alpha }} />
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
  const [installDir, setInstallDir] = useState(APP.defaultInstallDir)
  const [desktopShortcut, setDesktopShortcut] = useState(true)
  const [launchAfter, setLaunchAfter] = useState(true)
  const [showOptions, setShowOptions] = useState(false)
  const [state, setState] = useState<InstallState>('idle')
  const [percent, setPercent] = useState(0)
  const [phase, setPhase] = useState('Pronto')
  const [message, setMessage] = useState('Tudo pronto para instalar o Nebula Station no seu PC.')
  const [error, setError] = useState<string | null>(null)
  const [log, setLog] = useState<string[]>([])
  const [installPathFinal, setInstallPathFinal] = useState(APP.defaultInstallDir)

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
          <div className="hidden sm:flex items-center gap-2 text-[11px] text-white/35">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400/80 shadow-[0_0_8px_rgba(74,222,128,.8)]" />
            Windows 10/11 x64
          </div>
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
                            className="w-full bg-transparent text-[13px] text-white/90 outline-none placeholder:text-white/25 disabled:opacity-60" placeholder={APP.defaultInstallDir} spellCheck={false} />
                        </div>
                        <p className="mt-2 text-[11px] text-white/30">Padrão: {APP.defaultInstallDir}</p>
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
