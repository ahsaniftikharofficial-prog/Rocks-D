import { useEffect, useState } from 'react'
import { Minus, Square, X, Maximize2 } from 'lucide-react'

// Tauri window API — replaces window.electron entirely
let tauriInvoke: ((cmd: string) => Promise<any>) | null = null
let tauriListen: ((event: string, cb: (e: any) => void) => Promise<() => void>) | null = null

async function loadTauri() {
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    const { listen }  = await import('@tauri-apps/api/event')
    tauriInvoke = invoke
    tauriListen = listen
  } catch {
    // Dev fallback — use window.electron if available (for testing without Tauri)
    const el = (window as any).electron
    if (el) {
      tauriInvoke = (cmd: string) => {
        if (cmd === 'is_maximized') return el.isMaximized?.() ?? Promise.resolve(false)
        if (cmd === 'minimize')     { el.minimize?.(); return Promise.resolve() }
        if (cmd === 'maximize')     { el.maximize?.(); return Promise.resolve() }
        if (cmd === 'close_window') { el.close?.();    return Promise.resolve() }
        return Promise.resolve()
      }
    }
  }
}

export default function TitleBar() {
  const [maximized, setMaximized] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    loadTauri().then(async () => {
      setReady(true)
      const m = await tauriInvoke?.('is_maximized').catch(() => false)
      setMaximized(!!m)
      // Listen for maximize/restore events from Rust
      const unlisten = await tauriListen?.('window-maximized', (e) => setMaximized(!!e.payload))
      return () => unlisten?.()
    })
  }, [])

  const call = (cmd: string) => {
    tauriInvoke?.(cmd).catch(() => {})
    if (cmd === 'maximize') setMaximized(v => !v)
    if (cmd === 'close_window') window.close()
  }

  const s: React.CSSProperties = { WebkitAppRegion: 'no-drag' } as any

  return (
    <div style={{
      height: 'var(--titlebar-h)',
      display: 'flex', alignItems: 'center',
      background: 'var(--c-base)',
      borderBottom: '1px solid var(--c-line)',
      flexShrink: 0, userSelect: 'none',
      WebkitAppRegion: 'drag',
    } as any}>

      {/* Logo */}
      <div style={{ display:'flex', alignItems:'center', gap:8, padding:'0 14px', ...s }}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <rect width="16" height="16" rx="4" fill="var(--c-accent)"/>
          <path d="M4 11 L8 5 L12 11" stroke="white" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        <span style={{ fontSize:11, fontWeight:600, color:'var(--c-text2)', letterSpacing:'0.08em' }}>
          ROCKS D.
        </span>
      </div>

      <div style={{ flex:1 }} />

      {/* Window controls */}
      <div style={{ display:'flex', ...s }}>
        {[
          { icon:<Minus size={12}/>,     cmd:'minimize',     danger:false },
          { icon: maximized ? <Maximize2 size={11}/> : <Square size={10}/>,
            cmd:'maximize',    danger:false },
          { icon:<X size={13}/>,         cmd:'close_window', danger:true  },
        ].map((b, i) => (
          <button key={i}
            onClick={e => { e.stopPropagation(); call(b.cmd) }}
            onMouseDown={e => e.stopPropagation()}
            style={{
              width:46, height:'var(--titlebar-h)',
              display:'flex', alignItems:'center', justifyContent:'center',
              background:'transparent', border:'none', cursor:'pointer',
              color:'var(--c-text3)', transition:'background .12s, color .12s', ...s,
            }}
            onMouseEnter={e => {
              e.currentTarget.style.background = b.danger ? 'var(--c-red)' : 'var(--c-hover)'
              e.currentTarget.style.color = b.danger ? '#fff' : 'var(--c-text1)'
            }}
            onMouseLeave={e => {
              e.currentTarget.style.background = 'transparent'
              e.currentTarget.style.color = 'var(--c-text3)'
            }}
          >{b.icon}</button>
        ))}
      </div>
    </div>
  )
}
