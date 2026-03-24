import { Routes, Route, useLocation } from 'react-router-dom'
import { useState, useEffect, useCallback, createContext, useContext } from 'react'
import ErrorBoundary  from './components/ErrorBoundary'
import { settingsStore } from './lib/settingsStore'
import { api, stream } from './lib/api'
import TitleBar       from './components/TitleBar'
import { ToastProvider } from './components/ui'
import Sidebar        from './components/Sidebar'
import CommandPalette from './components/CommandPalette'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { lazy, Suspense } from 'react'

// Lazy-load every page — only parsed/executed when first navigated to.
// DownloadPage is NOT lazy (it's the landing page, loads immediately).
import DownloadPage from './pages/Download'
const MoviesPage   = lazy(() => import('./pages/Movies'))
const HistoryPage  = lazy(() => import('./pages/History'))
const SettingsPage = lazy(() => import('./pages/Settings'))
const ErrorsPage   = lazy(() => import('./pages/Errors'))
const DebugPage    = lazy(() => import('./pages/Debug'))
const TvPage    = lazy(() => import('./pages/Placeholders').then(m => ({ default: m.TvPage })))
const AnimePage  = lazy(() => import('./pages/Placeholders').then(m => ({ default: m.AnimePage })))
const MangaPage  = lazy(() => import('./pages/Placeholders').then(m => ({ default: m.MangaPage })))

// Lightweight fallback while a lazy page is loading
function PageLoader() {
  return (
    <div style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center',
      background:'var(--c-base)' }}>
      <div style={{ width:32, height:32, borderRadius:'50%',
        border:'2px solid var(--c-line2)',
        borderTopColor:'var(--c-accent)',
        animation:'spin .6s linear infinite' }}/>
    </div>
  )
}

// ── Contexts ──────────────────────────────────────────────────────────────────
const ThemeCtx   = createContext({ theme:'dark',    setTheme:  (_:string)=>{} })
const DensityCtx = createContext({ density:'normal', setDensity:(_:string)=>{} })
export function useTheme()   { return useContext(ThemeCtx)   }
export function useDensity() { return useContext(DensityCtx) }

// ── Sound ─────────────────────────────────────────────────────────────────────
export function playNotifySound() {
  try {
    const ctx  = new AudioContext()
    const osc  = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.connect(gain); gain.connect(ctx.destination)
    osc.type = 'sine'
    osc.frequency.setValueAtTime(880, ctx.currentTime)
    osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.3)
    gain.gain.setValueAtTime(0.3, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4)
    osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 0.4)
  } catch {}
}


// ── 404 Page ──────────────────────────────────────────────────────────────────
function NotFound() {
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', gap: 12, background: 'var(--c-base)' }}>
      <div style={{ fontSize: 48, lineHeight: 1 }}>🔍</div>
      <p style={{ fontSize: 16, fontWeight: 700, color: 'var(--c-text1)' }}>Page not found</p>
      <p style={{ fontSize: 13, color: 'var(--c-text3)' }}>
        The route you navigated to doesn't exist.
      </p>
    </div>
  )
}

// ── Shell ─────────────────────────────────────────────────────────────────────
function AppShell() {
  const { pathname } = useLocation()
  const [paletteOpen, setPalette] = useState(false)
  useKeyboardShortcuts({ onCommandPalette: useCallback(() => setPalette(v => !v), []) })

  return (
    <ToastProvider>
      <div style={{ display:'flex', flexDirection:'column', width:'100%',
        height:'100%', background:'var(--c-base)', overflow:'hidden' }}>
        <TitleBar/>
        <div style={{ display:'flex', flex:1, overflow:'hidden' }}>
          <Sidebar/>
          <main style={{ flex:1, display:'flex', flexDirection:'column', overflow:'hidden' }}>
            <Suspense fallback={<PageLoader/>}>
            <Routes location={pathname}>
              <Route path="/"         element={<DownloadPage/>}/>
              <Route path="/movies"   element={<MoviesPage/>}/>
              <Route path="/tv"       element={<TvPage/>}/>
              <Route path="/anime"    element={<AnimePage/>}/>
              <Route path="/manga"    element={<MangaPage/>}/>
              <Route path="/history"  element={<HistoryPage/>}/>
              <Route path="/errors"   element={<ErrorsPage/>}/>
              <Route path="/debug"    element={<DebugPage/>}/>
              <Route path="/settings" element={<SettingsPage/>}/>
              <Route path="*" element={<NotFound/>}/>
            </Routes>
            </Suspense>
          </main>
        </div>
        <CommandPalette open={paletteOpen} onClose={() => setPalette(false)}/>
      </div>
    </ToastProvider>
  )
}

// ── Root ──────────────────────────────────────────────────────────────────────
export default function App() {
  const [theme,   setTheme]   = useState<string>(() =>
    localStorage.getItem('rocks_theme') || 'dark'
  )
  const [density, setDensity] = useState<string>(() =>
    localStorage.getItem('rocks_density') || 'normal'
  )

  // Apply theme to document so CSS [data-theme] selector fires
  const applyTheme = (t: string) => {
    document.documentElement.setAttribute('data-theme', t)
    localStorage.setItem('rocks_theme', t)
    setTheme(t)
  }

  // Apply on first render (useState initialiser runs synchronously, so this is fine,
  // but useEffect is the correct hook for side effects)
  // Applied inline in applyTheme and below via useEffect
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Connect WebSocket stream at app level — always live regardless of page
  useEffect(() => {
    stream.connect()
    // No disconnect — stream lives for the app lifetime
  }, [])

  // Load settings from backend once on startup so all pages can read them
  useEffect(() => {
    api.getSettings()
      .then((s: Record<string, unknown>) => {
        settingsStore.setAll(s)
        // Apply theme from saved settings if not already set by localStorage
        if (s.theme && typeof s.theme === 'string' && !localStorage.getItem('rocks_theme')) {
          applyTheme(s.theme)
        }
      })
      .catch(() => {/* backend not ready yet — defaults will be used */})
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <ThemeCtx.Provider   value={{ theme, setTheme: applyTheme }}>
      <DensityCtx.Provider value={{ density, setDensity }}>
        <ErrorBoundary>
          <AppShell/>
        </ErrorBoundary>
      </DensityCtx.Provider>
    </ThemeCtx.Provider>
  )
}
