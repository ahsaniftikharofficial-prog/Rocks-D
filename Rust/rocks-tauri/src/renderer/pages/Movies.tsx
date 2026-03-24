import { useState, useRef, useEffect } from 'react'
import { Search, Film, Play, Download, Monitor, AlertCircle, Loader, X, ExternalLink } from 'lucide-react'

const API = 'http://localhost:7433'

interface Movie {
  id: string
  title: string
  url: string
  thumbnail: string
  duration_str?: string
  view_count?: number | null
  uploader?: string
  description?: string
}

interface Source {
  url: string
  quality: string
  ext: string
  size?: number | null
}

interface Detail {
  title: string
  thumbnail: string
  duration_str: string
  sources: Source[]
}

function fmtViews(n?: number | null) {
  if (!n) return ''
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M views`
  if (n >= 1_000) return `${Math.round(n / 1_000)}K views`
  return `${n} views`
}

// ── Movie Card ─────────────────────────────────────────────────────────────────

function MovieCard({ movie, onClick, selected }: { movie: Movie; onClick: () => void; selected: boolean }) {
  return (
    <div
      onClick={onClick}
      style={{
        borderRadius: '10px', overflow: 'hidden', cursor: 'pointer',
        border: `${selected ? '2px' : '0.5px'} solid ${selected ? 'var(--accent-color)' : 'var(--border-color)'}`,
        background: 'var(--bg-card)',
        transition: 'border-color 0.15s',
      }}
    >
      {/* Thumbnail — 16:9 */}
      <div style={{ width: '100%', aspectRatio: '16/9', background: 'var(--bg-tertiary)', overflow: 'hidden', position: 'relative' }}>
        {movie.thumbnail ? (
          <img src={movie.thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        ) : (
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Film size={24} color="var(--text-tertiary)" />
          </div>
        )}
        {movie.duration_str && (
          <div style={{
            position: 'absolute', bottom: '6px', right: '6px',
            background: 'rgba(0,0,0,0.75)', color: '#fff', fontSize: '11px',
            padding: '2px 5px', borderRadius: '3px',
          }}>
            {movie.duration_str}
          </div>
        )}
        {selected && (
          <div style={{
            position: 'absolute', inset: 0,
            background: 'rgba(127, 119, 221, 0.15)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: 'var(--accent-color)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Play size={14} fill="#fff" color="#fff" />
            </div>
          </div>
        )}
      </div>

      {/* Info */}
      <div style={{ padding: '10px' }}>
        <p style={{
          fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)',
          lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical', overflow: 'hidden',
        }}>
          {movie.title}
        </p>
        <div style={{ marginTop: '4px', display: 'flex', gap: '6px', fontSize: '11px', color: 'var(--text-tertiary)' }}>
          {movie.uploader && <span>{movie.uploader}</span>}
          {movie.view_count != null && <span>{fmtViews(movie.view_count)}</span>}
        </div>
      </div>
    </div>
  )
}

// ── Detail Panel ───────────────────────────────────────────────────────────────

function DetailPanel({ movie, detail, loading, error, onClose, onDownload }: {
  movie: Movie
  detail: Detail | null
  loading: boolean
  error: string | null
  onClose: () => void
  onDownload: (url: string, quality: string) => void
}) {
  const openVLC = (url: string) => {
    const vlcUrl = `vlc://${url}`
    if ((window as any).electron?.openExternal) {
      (window as any).electron.openExternal(vlcUrl)
    } else {
      window.open(vlcUrl)
    }
  }

  const openBrowser = (url: string) => {
    if ((window as any).electron?.openExternal) {
      (window as any).electron.openExternal(url)
    } else {
      window.open(url, '_blank')
    }
  }

  return (
    <div style={{
      position: 'absolute', inset: 0, zIndex: 20, overflowY: 'auto',
      background: 'var(--bg-primary)',
    }}>
      {/* Header */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 10,
        background: 'var(--bg-primary)', borderBottom: '0.5px solid var(--border-color)',
        padding: '12px 16px', display: 'flex', alignItems: 'center', gap: '10px',
      }}>
        <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center' }}>
          <X size={18} />
        </button>
        <p style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {movie.title}
        </p>
        <button
          onClick={() => openBrowser(movie.url)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}
        >
          <ExternalLink size={13} /> Open
        </button>
      </div>

      {/* Thumbnail */}
      <div style={{ width: '100%', aspectRatio: '16/9', background: 'var(--bg-tertiary)', overflow: 'hidden' }}>
        {movie.thumbnail ? (
          <img src={movie.thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        ) : (
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Film size={40} color="var(--text-tertiary)" />
          </div>
        )}
      </div>

      <div style={{ padding: '16px' }}>
        {loading && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-secondary)', padding: '20px 0' }}>
            <Loader size={16} style={{ animation: 'spin 1s linear infinite' }} />
            <span style={{ fontSize: '13px' }}>Loading sources…</span>
          </div>
        )}

        {error && !loading && (
          <div style={{
            display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '14px',
            background: 'var(--danger-bg)', border: '0.5px solid var(--danger-color)',
            borderRadius: '8px', marginBottom: '16px',
          }}>
            <AlertCircle size={16} color="var(--danger-color)" style={{ flexShrink: 0, marginTop: '1px' }} />
            <div>
              <p style={{ fontSize: '13px', fontWeight: 500, color: 'var(--danger-text)' }}>Could not load sources</p>
              <p style={{ fontSize: '12px', color: 'var(--danger-text)', marginTop: '3px', opacity: 0.8 }}>{error}</p>
            </div>
          </div>
        )}

        {/* Quick actions */}
        <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
          <button
            onClick={() => openBrowser(movie.url)}
            style={{
              flex: 1, height: '38px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
              background: 'var(--bg-secondary)', border: '0.5px solid var(--border-color)',
              borderRadius: '8px', cursor: 'pointer', fontSize: '13px', color: 'var(--text-primary)',
            }}
          >
            <Monitor size={14} /> Browser
          </button>
          <button
            onClick={() => openVLC(movie.url)}
            style={{
              flex: 1, height: '38px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
              background: 'var(--bg-secondary)', border: '0.5px solid var(--border-color)',
              borderRadius: '8px', cursor: 'pointer', fontSize: '13px', color: 'var(--text-primary)',
            }}
          >
            <Play size={14} /> VLC
          </button>
          <button
            onClick={() => onDownload(movie.url, 'Best')}
            style={{
              flex: 1, height: '38px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
              background: 'var(--accent-color)', border: 'none',
              borderRadius: '8px', cursor: 'pointer', fontSize: '13px', color: '#fff', fontWeight: 500,
            }}
          >
            <Download size={14} /> Download
          </button>
        </div>

        {/* Sources */}
        {detail && detail.sources.length > 0 && (
          <>
            <p style={{ fontSize: '12px', color: 'var(--text-tertiary)', fontWeight: 500, marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Sources</p>
            {detail.sources.map((src, i) => (
              <div key={i} style={{
                display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px',
                background: 'var(--bg-card)', border: '0.5px solid var(--border-color)',
                borderRadius: '8px', marginBottom: '6px',
              }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>{src.quality}</p>
                  <p style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
                    {src.ext.toUpperCase()}{src.size ? ` · ${(src.size / 1e6).toFixed(0)} MB` : ''}
                  </p>
                </div>
                <button onClick={() => openBrowser(src.url)} style={srcBtn} title="Browser"><Monitor size={13} /></button>
                <button onClick={() => openVLC(src.url)} style={srcBtn} title="VLC"><Play size={13} /></button>
                <button onClick={() => onDownload(src.url, src.quality)} style={{ ...srcBtn, background: 'var(--accent-bg)', color: 'var(--accent-text)', borderColor: 'var(--accent-color)' }} title="Download">
                  <Download size={13} />
                </button>
              </div>
            ))}
          </>
        )}
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  )
}

const srcBtn: React.CSSProperties = {
  width: '30px', height: '30px', display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'var(--bg-secondary)', border: '0.5px solid var(--border-color)',
  borderRadius: '6px', cursor: 'pointer', color: 'var(--text-secondary)', flexShrink: 0,
}

// ── Main Page ─────────────────────────────────────────────────────────────────

const QUICK_SEARCHES = ['Action movie', 'Hindi movie', 'Comedy 2024', 'Thriller', 'Drama', 'Sci-fi film']

export default function MoviesPage() {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Movie[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null) // Fix 3: always show error
  const [selected, setSelected] = useState<Movie | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  const handleSearch = async (q: string) => {
    const trimmed = q.trim()
    if (!trimmed) return
    setQuery(trimmed)
    setIsSearching(true)
    setResults([])
    setSearchError(null) // Fix 3: clear previous error

    try {
      // Fix 3: proper timeout via AbortController + full error display
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 20_000)

      const r = await fetch(`${API}/api/movies/search?q=${encodeURIComponent(trimmed)}`, {
        signal: controller.signal,
      })
      clearTimeout(timeout)

      if (!r.ok) {
        throw new Error(`Server error: ${r.status}`)
      }

      const data = await r.json()

      // Fix 3: backend returns { results, error } — show error if present
      if (data.error) {
        setSearchError(data.error)
      }

      if (!data.results || data.results.length === 0) {
        setSearchError(data.error || `No results found for "${trimmed}". Try a different title.`)
      } else {
        setResults(data.results)
      }
    } catch (err: any) {
      // Fix 3: proper error classification
      if (err.name === 'AbortError') {
        setSearchError('Search timed out — the server took too long. Try a shorter query.')
      } else if (err.message?.includes('Failed to fetch') || err.message?.includes('NetworkError')) {
        setSearchError('Cannot reach the server. Make sure the Python backend is running.')
      } else {
        setSearchError(err.message || 'Search failed for an unknown reason.')
      }
    } finally {
      setIsSearching(false)
    }
  }

  const handleSelect = async (movie: Movie) => {
    setSelected(movie)
    setDetail(null)
    setDetailError(null)
    setDetailLoading(true)

    try {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 25_000)

      const r = await fetch(`${API}/api/movies/sources?url=${encodeURIComponent(movie.url)}`, {
        signal: controller.signal,
      })
      clearTimeout(timeout)

      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const data = await r.json()
      if (data.error) throw new Error(data.error)
      setDetail(data)
    } catch (err: any) {
      if (err.name === 'AbortError') {
        setDetailError('Timed out loading sources. The video may be geo-restricted.')
      } else {
        setDetailError(err.message || 'Could not load streaming sources.')
      }
    } finally {
      setDetailLoading(false)
    }
  }

  const handleDownload = async (url: string, quality: string) => {
    try {
      const r = await fetch(`${API}/api/download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, quality, turbo: false }),
      })
      if (r.ok) {
        setSelected(null)
      }
    } catch {}
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg-primary)', position: 'relative' }}>

      {/* Search bar */}
      <div style={{ padding: '14px 16px', borderBottom: '0.5px solid var(--border-color)', background: 'var(--bg-primary)' }}>
        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSearch(query)}
            placeholder="Search movies, shows, anime…"
            style={{
              flex: 1, height: '38px', padding: '0 14px',
              background: 'var(--bg-input)', border: '0.5px solid var(--border-color)',
              borderRadius: '8px', color: 'var(--text-primary)', fontSize: '14px', outline: 'none',
            }}
          />
          <button
            onClick={() => handleSearch(query)}
            disabled={isSearching || !query.trim()}
            style={{
              height: '38px', padding: '0 16px', display: 'flex', alignItems: 'center', gap: '6px',
              background: 'var(--accent-color)', border: 'none', borderRadius: '8px',
              color: '#fff', fontSize: '13px', fontWeight: 500, cursor: isSearching ? 'wait' : 'pointer',
              opacity: !query.trim() ? 0.5 : 1,
            }}
          >
            {isSearching ? <Loader size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Search size={14} />}
            {isSearching ? 'Searching…' : 'Search'}
          </button>
        </div>

        {/* Quick search chips */}
        <div style={{ display: 'flex', gap: '6px', marginTop: '10px', flexWrap: 'wrap' }}>
          {QUICK_SEARCHES.map(q => (
            <button
              key={q}
              onClick={() => handleSearch(q)}
              style={{
                padding: '4px 10px', fontSize: '12px', borderRadius: '20px',
                background: 'var(--bg-secondary)', border: '0.5px solid var(--border-color)',
                color: 'var(--text-secondary)', cursor: 'pointer',
              }}
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '16px', background: 'var(--bg-primary)' }}>

        {/* Fix 3: Prominent error state — not silent spinner */}
        {searchError && !isSearching && (
          <div style={{
            display: 'flex', alignItems: 'flex-start', gap: '12px', padding: '16px',
            background: 'var(--danger-bg)', border: '0.5px solid var(--danger-color)',
            borderRadius: '10px', marginBottom: '16px',
          }}>
            <AlertCircle size={18} color="var(--danger-color)" style={{ flexShrink: 0, marginTop: '1px' }} />
            <div>
              <p style={{ fontSize: '14px', fontWeight: 500, color: 'var(--danger-text)' }}>Search failed</p>
              <p style={{ fontSize: '13px', color: 'var(--danger-text)', marginTop: '4px', opacity: 0.85, lineHeight: 1.5 }}>
                {searchError}
              </p>
              <p style={{ fontSize: '12px', color: 'var(--danger-text)', marginTop: '6px', opacity: 0.6 }}>
                Make sure the Python server is running, or try a different search term.
              </p>
            </div>
          </div>
        )}

        {/* Spinner */}
        {isSearching && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '60px', gap: '12px', color: 'var(--text-secondary)' }}>
            <Loader size={20} style={{ animation: 'spin 1s linear infinite' }} />
            <span>Searching…</span>
          </div>
        )}

        {/* Empty state (no search yet) */}
        {!isSearching && !searchError && results.length === 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '60px 20px', gap: '12px' }}>
            <Film size={40} color="var(--text-tertiary)" />
            <p style={{ fontSize: '15px', fontWeight: 500, color: 'var(--text-secondary)' }}>Search for movies & shows</p>
            <p style={{ fontSize: '13px', color: 'var(--text-tertiary)', textAlign: 'center' }}>
              Type a title above and press Search or Enter
            </p>
          </div>
        )}

        {/* Results grid */}
        {results.length > 0 && (
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
            gap: '12px',
          }}>
            {results.map(movie => (
              <MovieCard
                key={movie.id}
                movie={movie}
                selected={selected?.id === movie.id}
                onClick={() => handleSelect(movie)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Detail panel overlay */}
      {selected && (
        <DetailPanel
          movie={selected}
          detail={detail}
          loading={detailLoading}
          error={detailError}
          onClose={() => setSelected(null)}
          onDownload={handleDownload}
        />
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  )
}
