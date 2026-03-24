import { useEffect, useState } from 'react'
import { Minus, Square, X, Maximize2, Sun, Moon } from 'lucide-react'
import { useTheme } from '../App'

// ── Window control helpers ────────────────────────────────────────────────────
// IMPORTANT: -webkit-app-region:drag intercepts OS-level mouse events.
// CSS z-index does NOT override this — Electron collects drag regions
// independently of the stacking order. Every interactive element inside or
// near the title bar MUST have -webkit-app-region:no-drag applied via inline
// style OR the .no-drag CSS class. z-index alone is not enough.

function sendIpc(channel: string) {
  const el = (window as any).electron
  if (!el) {
    if (channel === 'window-close') window.close()
    return
  }
  try {
    if (channel === 'window-minimize') { el.minimize?.(); return }
    if (channel === 'window-maximize') { el.maximize?.(); return }
    if (channel === 'window-close')    { el.close ? el.close() : window.close() }
  } catch (err) {
    console.error('[TitleBar] IPC error:', err)
  }
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  const isDark = theme === 'dark'
  return (
    <button
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      style={{
        width: 34, height: 34,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'transparent', border: 'none', cursor: 'pointer',
        color: 'var(--c-text3)', borderRadius: 6, marginRight: 2,
        transition: 'background .15s, color .15s',
        zIndex: 2, flexShrink: 0,
        // Must explicitly disable drag — z-index alone does NOT block -webkit-app-region:drag
        WebkitAppRegion: 'no-drag' as any,
      }}
      onMouseEnter={e => {
        (e.currentTarget as HTMLElement).style.background = 'var(--c-hover)'
        ;(e.currentTarget as HTMLElement).style.color = 'var(--c-text1)'
      }}
      onMouseLeave={e => {
        (e.currentTarget as HTMLElement).style.background = 'transparent'
        ;(e.currentTarget as HTMLElement).style.color = 'var(--c-text3)'
      }}
    >
      {isDark ? <Sun size={13}/> : <Moon size={13}/>}
    </button>
  )
}

export default function TitleBar() {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    const el = (window as any).electron
    if (!el) return
    el.isMaximized?.().then(setMaximized).catch(() => {})
    const unsub = el.onMaximized?.(setMaximized)
    return () => unsub?.()
  }, [])

  return (
    // Outer container: NOT draggable. Plain flex row, no -webkit-app-region.
    <div
      style={{
        height: 'var(--titlebar-h)',
        display: 'flex',
        alignItems: 'stretch',
        background: 'var(--c-base)',
        borderBottom: '1px solid var(--c-line)',
        flexShrink: 0,
        userSelect: 'none',
        position: 'relative',
      }}
    >
      {/* Logo — not draggable, lives outside the drag strip */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '0 14px',
        zIndex: 2,
        flexShrink: 0,
      }}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <rect width="16" height="16" rx="4" fill="var(--c-accent)"/>
          <path d="M4 11 L8 5 L12 11" stroke="white" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        <span style={{ fontSize:11, fontWeight:600, color:'var(--c-text2)', letterSpacing:'0.08em' }}>
          ROCKS D.
        </span>
      </div>

      {/* Drag strip — absolute, fills the centre space between logo and buttons.
          This is the ONLY element with -webkit-app-region:drag.
          right = 3 window buttons (3×46=138) + ThemeToggle (34) + margin (2) = 174px
          We must NOT overlap any interactive element — OS ignores z-index for drag regions. */}
      <div
        className="drag"
        style={{
          position: 'absolute',
          top: 0, left: 120, right: 174, bottom: 0,
          zIndex: 1,
        }}
      />

      {/* Spacer pushes buttons right — not draggable */}
      <div style={{ flex: 1 }}/>

      {/* Theme toggle — sits between drag strip and window buttons */}
      <ThemeToggle />

      {/* Window buttons — position:relative activates z-index; WebkitAppRegion:no-drag
          ensures OS-level drag detection never swallows clicks on these buttons. */}
      <div style={{ display: 'flex', alignItems: 'stretch', zIndex: 2,
                    position: 'relative', WebkitAppRegion: 'no-drag' as any }}>
        {([
          {
            channel: 'window-minimize',
            icon: <Minus size={12}/>,
            danger: false,
          },
          {
            channel: 'window-maximize',
            icon: maximized ? <Maximize2 size={11}/> : <Square size={10}/>,
            danger: false,
          },
          {
            channel: 'window-close',
            icon: <X size={13}/>,
            danger: true,
          },
        ] as const).map((b, i) => (
          <button
            key={i}
            onClick={() => sendIpc(b.channel)}
            style={{
              width: 46,
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--c-text3)',
              flexShrink: 0,
              WebkitAppRegion: 'no-drag' as any,
            }}
            onMouseEnter={e => {
              e.currentTarget.style.background = b.danger ? 'var(--c-red)' : 'var(--c-hover)'
              e.currentTarget.style.color = b.danger ? '#fff' : 'var(--c-text1)'
            }}
            onMouseLeave={e => {
              e.currentTarget.style.background = 'transparent'
              e.currentTarget.style.color = 'var(--c-text3)'
            }}
          >
            {b.icon}
          </button>
        ))}
      </div>
    </div>
  )
}
