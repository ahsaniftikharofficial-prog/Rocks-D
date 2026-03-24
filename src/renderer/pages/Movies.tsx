import { useState, useRef, useCallback } from 'react'
import {
  Search, Film, Play, Download, Monitor, AlertCircle,
  Loader, X, Star, Clock, Calendar, ChevronRight,
  Tv, Globe, Filter, RefreshCw
} from 'lucide-react'
import { API_BASE } from '../lib/constants'


interface Movie {
  id: string; title: string; url: string; thumbnail: string
  duration_str?: string; view_count?: number|null
  uploader?: string; description?: string; year?: string
  rating?: number; type?: string
}
interface Source { url: string; quality: string; ext: string; size?: number|null }
interface Detail { title: string; thumbnail: string; duration_str: string; sources: Source[] }

const fmtViews = (n?: number|null) => {
  if (!n) return ''
  if (n >= 1e6) return `${(n/1e6).toFixed(1)}M views`
  if (n >= 1e3) return `${Math.round(n/1e3)}K views`
  return `${n} views`
}

// ── Movie Card ─────────────────────────────────────────────────────────────────
function MovieCard({ movie, onClick, selected }: { movie:Movie; onClick:()=>void; selected:boolean }) {
  const [imgErr, setImgErr] = useState(false)
  return (
    <div onClick={onClick} style={{
      borderRadius:10, overflow:'hidden', cursor:'pointer',
      background:'var(--c-surface)',
      border:`1px solid ${selected?'var(--c-accent)':'var(--c-line)'}`,
      transition:'all .15s', transform: selected?'scale(0.98)':'scale(1)',
      boxShadow: selected?'0 0 0 3px var(--c-accent-bg)':'none',
    }}
    onMouseEnter={e=>{if(!selected)(e.currentTarget as HTMLElement).style.borderColor='var(--c-line2)'}}
    onMouseLeave={e=>{if(!selected)(e.currentTarget as HTMLElement).style.borderColor='var(--c-line)'}}>
      {/* Poster */}
      <div style={{width:'100%',aspectRatio:'16/9',background:'var(--c-surface3)',
        overflow:'hidden',position:'relative'}}>
        {movie.thumbnail && !imgErr
          ? <img src={movie.thumbnail} alt="" onError={()=>setImgErr(true)}
              style={{width:'100%',height:'100%',objectFit:'cover'}}/>
          : <div style={{width:'100%',height:'100%',display:'flex',alignItems:'center',
              justifyContent:'center'}}>
              <Film size={28} color="var(--c-text4)"/>
            </div>
        }
        {/* Duration badge */}
        {movie.duration_str && (
          <div style={{position:'absolute',bottom:6,right:6,
            background:'rgba(0,0,0,.8)',color:'#fff',fontSize:10,
            padding:'2px 5px',borderRadius:4,fontWeight:600}}>
            {movie.duration_str}
          </div>
        )}
        {/* Type badge */}
        {movie.type && (
          <div style={{position:'absolute',top:6,left:6,
            background:movie.type==='tv'?'rgba(123,110,246,.9)':'rgba(0,0,0,.7)',
            color:'#fff',fontSize:10,padding:'2px 6px',borderRadius:4,fontWeight:600}}>
            {movie.type==='tv'?'TV':'Movie'}
          </div>
        )}
        {/* Selected overlay */}
        {selected && (
          <div style={{position:'absolute',inset:0,background:'rgba(123,110,246,.2)',
            display:'flex',alignItems:'center',justifyContent:'center'}}>
            <div style={{width:36,height:36,borderRadius:'50%',background:'var(--c-accent)',
              display:'flex',alignItems:'center',justifyContent:'center'}}>
              <Play size={16} fill="#fff" color="#fff"/>
            </div>
          </div>
        )}
      </div>
      {/* Info */}
      <div style={{padding:'8px 10px'}}>
        <p style={{fontSize:12,fontWeight:600,color:'var(--c-text1)',lineHeight:1.4,
          display:'-webkit-box',WebkitLineClamp:2,WebkitBoxOrient:'vertical',overflow:'hidden'}}>
          {movie.title}
        </p>
        <div style={{display:'flex',alignItems:'center',gap:6,marginTop:4}}>
          {movie.rating && movie.rating > 0 && (
            <span style={{display:'flex',alignItems:'center',gap:2,fontSize:10,
              color:'var(--c-amber)'}}>
              <Star size={9} fill="currentColor"/>{movie.rating.toFixed(1)}
            </span>
          )}
          {movie.year && <span style={{fontSize:10,color:'var(--c-text4)'}}>{movie.year}</span>}
          {movie.view_count && <span style={{fontSize:10,color:'var(--c-text4)'}}>{fmtViews(movie.view_count)}</span>}
        </div>
      </div>
    </div>
  )
}

// ── Detail Drawer ──────────────────────────────────────────────────────────────
function DetailDrawer({ movie, detail, loading, error, onClose, onDownload }: {
  movie: Movie; detail: Detail|null; loading: boolean
  error: string|null; onClose: ()=>void; onDownload: (url:string,q:string)=>void
}) {
  const openExternal = (url: string) => {
    const w = window as any
    if (w.electron?.openExternal) w.electron.openExternal(url)
    else window.open(url, '_blank')
  }

  return (
    <div style={{position:'absolute',inset:0,zIndex:20,display:'flex',flexDirection:'column',
      background:'var(--c-base)',overflowY:'auto'}}>
      {/* Header */}
      <div style={{position:'sticky',top:0,zIndex:10,background:'var(--c-base)',
        borderBottom:'1px solid var(--c-line)',padding:'10px 14px',
        display:'flex',alignItems:'center',gap:10}}>
        <button onClick={onClose} style={{background:'none',border:'none',cursor:'pointer',
          color:'var(--c-text3)',display:'flex',padding:4,borderRadius:6}}
          onMouseEnter={e=>(e.currentTarget as HTMLElement).style.background='var(--c-hover)'}
          onMouseLeave={e=>(e.currentTarget as HTMLElement).style.background='none'}>
          <X size={16}/>
        </button>
        <p style={{fontSize:13,fontWeight:600,color:'var(--c-text1)',flex:1,
          overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
          {movie.title}
        </p>
        {movie.year && <span style={{fontSize:11,color:'var(--c-text3)'}}>{movie.year}</span>}
      </div>

      {/* Thumbnail */}
      <div style={{width:'100%',aspectRatio:'16/9',background:'var(--c-surface3)',
        flexShrink:0,overflow:'hidden'}}>
        {movie.thumbnail
          ? <img src={movie.thumbnail} alt="" style={{width:'100%',height:'100%',objectFit:'cover'}}/>
          : <div style={{width:'100%',height:'100%',display:'flex',alignItems:'center',
              justifyContent:'center'}}><Film size={40} color="var(--c-text4)"/></div>
        }
      </div>

      <div style={{padding:16,flex:1}}>
        {/* Meta row */}
        <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:14,
          flexWrap:'wrap'}}>
          {movie.rating && movie.rating > 0 && (
            <span style={{display:'flex',alignItems:'center',gap:3,fontSize:12,
              color:'var(--c-amber)',fontWeight:600}}>
              <Star size={12} fill="currentColor"/>{movie.rating.toFixed(1)}
            </span>
          )}
          {movie.duration_str && (
            <span style={{display:'flex',alignItems:'center',gap:3,fontSize:12,color:'var(--c-text3)'}}>
              <Clock size={11}/>{movie.duration_str}
            </span>
          )}
          {movie.year && (
            <span style={{display:'flex',alignItems:'center',gap:3,fontSize:12,color:'var(--c-text3)'}}>
              <Calendar size={11}/>{movie.year}
            </span>
          )}
          {movie.view_count && (
            <span style={{fontSize:12,color:'var(--c-text3)'}}>{fmtViews(movie.view_count)}</span>
          )}
        </div>

        {/* Description */}
        {movie.description && (
          <p style={{fontSize:12,color:'var(--c-text2)',lineHeight:1.6,marginBottom:14,
            display:'-webkit-box',WebkitLineClamp:3,WebkitBoxOrient:'vertical',overflow:'hidden'}}>
            {movie.description}
          </p>
        )}

        {/* Action buttons */}
        <div style={{display:'flex',gap:8,marginBottom:16}}>
          <button onClick={()=>openExternal(movie.url)}
            style={{flex:1,height:38,display:'flex',alignItems:'center',justifyContent:'center',
              gap:6,background:'var(--c-surface2)',border:'1px solid var(--c-line2)',
              borderRadius:8,cursor:'pointer',fontSize:12,color:'var(--c-text1)',fontWeight:500}}>
            <Globe size={13}/> Browser
          </button>
          <button onClick={()=>openExternal(`vlc://${movie.url}`)}
            style={{flex:1,height:38,display:'flex',alignItems:'center',justifyContent:'center',
              gap:6,background:'var(--c-surface2)',border:'1px solid var(--c-line2)',
              borderRadius:8,cursor:'pointer',fontSize:12,color:'var(--c-text1)',fontWeight:500}}>
            <Play size={13}/> VLC
          </button>
          <button onClick={()=>onDownload(movie.url,'Best')}
            style={{flex:1,height:38,display:'flex',alignItems:'center',justifyContent:'center',
              gap:6,background:'var(--c-accent)',border:'none',
              borderRadius:8,cursor:'pointer',fontSize:12,color:'#fff',fontWeight:600}}>
            <Download size={13}/> Download
          </button>
        </div>

        {/* Loading */}
        {loading && (
          <div style={{display:'flex',alignItems:'center',gap:8,padding:'20px 0',
            color:'var(--c-text3)'}}>
            <Loader size={15} style={{animation:'spin 1s linear infinite'}}/>
            <span style={{fontSize:12}}>Loading sources…</span>
          </div>
        )}

        {/* Error */}
        {error && !loading && (
          <div style={{display:'flex',gap:10,padding:12,background:'var(--c-red-bg)',
            border:'1px solid rgba(242,95,92,.2)',borderRadius:8,marginBottom:12}}>
            <AlertCircle size={14} color="var(--c-red)" style={{flexShrink:0,marginTop:1}}/>
            <div>
              <p style={{fontSize:12,fontWeight:600,color:'var(--c-red)'}}>Could not load sources</p>
              <p style={{fontSize:11,color:'var(--c-red)',marginTop:2,opacity:.8}}>{error}</p>
            </div>
          </div>
        )}

        {/* Sources */}
        {detail && detail.sources.length > 0 && (
          <div>
            <p style={{fontSize:10,fontWeight:600,color:'var(--c-text4)',
              letterSpacing:'0.08em',marginBottom:8,textTransform:'uppercase'}}>
              Sources ({detail.sources.length})
            </p>
            {detail.sources.map((src,i) => (
              <div key={i} style={{display:'flex',alignItems:'center',gap:8,
                padding:'8px 10px',background:'var(--c-surface)',
                border:'1px solid var(--c-line)',borderRadius:8,marginBottom:6}}>
                <div style={{flex:1,minWidth:0}}>
                  <p style={{fontSize:12,fontWeight:600,color:'var(--c-text1)'}}>{src.quality}</p>
                  <p style={{fontSize:10,color:'var(--c-text3)'}}>
                    {src.ext.toUpperCase()}
                    {src.size?` · ${(src.size/1e6).toFixed(0)} MB`:''}
                  </p>
                </div>
                {[
                  {icon:<Globe size={12}/>, fn:()=>openExternal(src.url), title:'Browser'},
                  {icon:<Play size={12}/>,  fn:()=>openExternal(`vlc://${src.url}`), title:'VLC'},
                  {icon:<Download size={12}/>, fn:()=>onDownload(src.url,src.quality),
                    accent:true, title:'Download'},
                ].map((btn,j)=>(
                  <button key={j} title={btn.title} onClick={btn.fn}
                    style={{width:28,height:28,display:'flex',alignItems:'center',
                      justifyContent:'center',borderRadius:6,cursor:'pointer',border:'1px solid',
                      borderColor:btn.accent?'var(--c-accent)':'var(--c-line)',
                      background:btn.accent?'var(--c-accent-bg)':'var(--c-surface2)',
                      color:btn.accent?'var(--c-accent2)':'var(--c-text2)'}}>
                    {btn.icon}
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  )
}

// ── Filter bar ─────────────────────────────────────────────────────────────────
const FILTERS = [
  {k:'all',l:'All'},
  {k:'movie',l:'Movies'},
  {k:'tv',l:'TV Shows'},
]

const QUICK = [
  'Action Hindi','Comedy 2024','Thriller English','Sci-fi','Drama',
  'Horror','Romance','Animation','Documentary','Crime'
]

// ── Main ──────────────────────────────────────────────────────────────────────
export default function MoviesPage() {
  const [query,     setQuery]     = useState('')
  const [results,   setResults]   = useState<Movie[]>([])
  const [loading,   setLoading]   = useState(false)
  const [error,     setError]     = useState<string|null>(null)
  const [selected,  setSelected]  = useState<Movie|null>(null)
  const [detail,    setDetail]    = useState<Detail|null>(null)
  const [detailLoading, setDL]    = useState(false)
  const [detailError,   setDE]    = useState<string|null>(null)
  const [filter,    setFilter]    = useState('all')
  const inputRef = useRef<HTMLInputElement>(null)

  const search = useCallback(async (q: string) => {
    const trimmed = q.trim(); if (!trimmed) return
    setQuery(trimmed); setLoading(true); setResults([]); setError(null)
    try {
      const ctrl = new AbortController()
      const t = setTimeout(() => ctrl.abort(), 20000)
      const r = await fetch(`${API_BASE}/api/movies/search?q=${encodeURIComponent(trimmed)}`,
        { signal: ctrl.signal })
      clearTimeout(t)
      if (!r.ok) throw new Error(`Server error ${r.status}`)
      const data = await r.json()
      if (data.error) throw new Error(data.error)
      const items = data.results || data || []
      if (!items.length) throw new Error(`No results for "${trimmed}"`)
      setResults(items)
    } catch(e: any) {
      setError(e.name==='AbortError'
        ? 'Search timed out. Try a shorter query.'
        : e.message || 'Search failed')
    } finally { setLoading(false) }
  }, [])

  const selectMovie = async (movie: Movie) => {
    setSelected(movie); setDetail(null); setDE(null); setDL(true)
    try {
      const ctrl = new AbortController()
      const t = setTimeout(() => ctrl.abort(), 20000)
      const r = await fetch(`${API_BASE}/api/movies/sources?url=${encodeURIComponent(movie.url)}`,
        { signal: ctrl.signal })
      clearTimeout(t)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const data = await r.json()
      if (data.error) throw new Error(data.error)
      setDetail(data)
    } catch(e: any) {
      setDE(e.name==='AbortError'?'Timed out loading sources.':e.message||'Could not load sources.')
    } finally { setDL(false) }
  }

  const handleDownload = async (url: string, quality: string) => {
    await fetch(`${API_BASE}/api/download`,{
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({url,quality,turbo:false})
    }).catch(()=>{})
    setSelected(null)
  }

  const filtered = filter === 'all' ? results
    : results.filter(m => m.type === filter)

  return (
    <div style={{display:'flex',flexDirection:'column',height:'100%',
      background:'var(--c-base)',position:'relative'}}>

      {/* Search header */}
      <div style={{padding:'16px 16px 10px',borderBottom:'1px solid var(--c-line)',
        background:'var(--c-base)',flexShrink:0}}>
        <div style={{display:'flex',gap:8,marginBottom:10}}>
          <div style={{flex:1,display:'flex',alignItems:'center',gap:8,
            background:'var(--c-surface)',border:'1px solid var(--c-line2)',
            borderRadius:10,padding:'0 12px',
            transition:'border-color .15s'}}>
            <Search size={14} color="var(--c-text3)"/>
            <input ref={inputRef} value={query}
              onChange={e=>setQuery(e.target.value)}
              onKeyDown={e=>e.key==='Enter'&&search(query)}
              placeholder="Search movies, shows, anime…"
              style={{flex:1,height:38,background:'transparent',border:'none',
                color:'var(--c-text1)',fontSize:13,outline:'none'}}
            />
            {query && <button onClick={()=>setQuery('')}
              style={{background:'none',border:'none',cursor:'pointer',
                color:'var(--c-text3)',display:'flex'}}>
              <X size={13}/>
            </button>}
          </div>
          <button onClick={()=>search(query)} disabled={loading||!query.trim()}
            style={{height:38,padding:'0 16px',display:'flex',alignItems:'center',gap:6,
              background:'var(--c-accent)',border:'none',borderRadius:10,
              color:'#fff',fontSize:12,fontWeight:600,cursor:'pointer',
              opacity:!query.trim()?0.5:1}}>
            {loading?<Loader size={13} style={{animation:'spin 1s linear infinite'}}/>:<Search size={13}/>}
            {loading?'Searching':'Search'}
          </button>
        </div>

        {/* Filter + quick chips */}
        <div style={{display:'flex',alignItems:'center',gap:6,flexWrap:'wrap'}}>
          {FILTERS.map(f=>(
            <button key={f.k} onClick={()=>setFilter(f.k)}
              style={{padding:'3px 10px',borderRadius:20,fontSize:11,fontWeight:500,
                cursor:'pointer',border:'1px solid',transition:'all .12s',
                borderColor:filter===f.k?'var(--c-accent)':'var(--c-line)',
                background:filter===f.k?'var(--c-accent-bg)':'transparent',
                color:filter===f.k?'var(--c-accent2)':'var(--c-text3)'}}>
              {f.l}
            </button>
          ))}
          <div style={{width:1,height:14,background:'var(--c-line)',margin:'0 2px'}}/>
          <div style={{display:'flex',gap:5,overflowX:'auto'}}>
            {QUICK.map(q=>(
              <button key={q} onClick={()=>search(q)}
                style={{padding:'3px 9px',borderRadius:20,fontSize:11,cursor:'pointer',
                  border:'1px solid var(--c-line)',background:'transparent',
                  color:'var(--c-text3)',whiteSpace:'nowrap',flexShrink:0}}>
                {q}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Content */}
      <div style={{flex:1,overflowY:'auto',padding:16}}>

        {/* Error */}
        {error && !loading && (
          <div style={{display:'flex',gap:12,padding:14,background:'var(--c-red-bg)',
            border:'1px solid rgba(242,95,92,.2)',borderRadius:10,marginBottom:16}}>
            <AlertCircle size={16} color="var(--c-red)" style={{flexShrink:0,marginTop:1}}/>
            <div>
              <p style={{fontSize:13,fontWeight:600,color:'var(--c-red)'}}>Search failed</p>
              <p style={{fontSize:12,color:'var(--c-red)',marginTop:3,opacity:.85}}>{error}</p>
            </div>
          </div>
        )}

        {/* Loading */}
        {loading && (
          <div style={{display:'flex',alignItems:'center',justifyContent:'center',
            gap:10,padding:60,color:'var(--c-text3)'}}>
            <Loader size={18} style={{animation:'spin 1s linear infinite'}}/>
            <span style={{fontSize:13}}>Searching…</span>
          </div>
        )}

        {/* Empty state */}
        {!loading && !error && results.length===0 && (
          <div style={{display:'flex',flexDirection:'column',alignItems:'center',
            padding:'60px 20px',gap:14}}>
            <div style={{width:56,height:56,borderRadius:14,background:'var(--c-surface2)',
              display:'flex',alignItems:'center',justifyContent:'center'}}>
              <Film size={26} color="var(--c-text4)"/>
            </div>
            <p style={{fontSize:15,fontWeight:600,color:'var(--c-text2)'}}>Search movies & shows</p>
            <p style={{fontSize:12,color:'var(--c-text3)',textAlign:'center',maxWidth:280}}>
              Search any title above or click a quick filter to get started
            </p>
          </div>
        )}

        {/* Results */}
        {filtered.length > 0 && (
          <>
            <p style={{fontSize:11,color:'var(--c-text4)',marginBottom:10,fontWeight:500}}>
              {filtered.length} result{filtered.length!==1?'s':''}
              {filter!=='all'?` · ${FILTERS.find(f=>f.k===filter)?.l}`:''}
            </p>
            <div style={{display:'grid',
              gridTemplateColumns:'repeat(auto-fill,minmax(160px,1fr))',gap:10}}>
              {filtered.map(m=>(
                <MovieCard key={m.id} movie={m}
                  selected={selected?.id===m.id}
                  onClick={()=>selectMovie(m)}/>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Detail drawer */}
      {selected && (
        <DetailDrawer movie={selected} detail={detail}
          loading={detailLoading} error={detailError}
          onClose={()=>setSelected(null)}
          onDownload={handleDownload}/>
      )}
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  )
}
