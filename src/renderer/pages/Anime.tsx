import { useState, useEffect, useCallback, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Search, Zap, Star, Download, Play, Loader, AlertCircle, Flame, List } from 'lucide-react'
import { api } from '../lib/api'
import { Button, Badge, Skeleton, useToast } from '../components/ui'
import { API_BASE } from '../lib/constants'

interface AnimeResult {
  id: string; title: string; year: string; rating: number
  language: string; type: string; poster: string; hindi: boolean; overview?: string
}
interface Source { quality: string; url: string; size: string }

function AnimeCard({ item, selected, onSelect }: {
  item: AnimeResult; selected: boolean; onSelect: (i: AnimeResult) => void
}) {
  return (
    <motion.div layout whileHover={{ y: -4 }} whileTap={{ scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 400, damping: 28 }}
      onClick={() => onSelect(item)}
      className={`cursor-pointer rounded-xl overflow-hidden border transition-all duration-200
        ${selected ? 'border-coral shadow-[0_0_20px_rgba(255,107,107,0.3)]' : 'border-border hover:border-border-bright'}`}
      style={{ background: 'linear-gradient(135deg,#1E1A2E,#231E35)' }}
    >
      <div className="relative aspect-[2/3] bg-surface3">
        {item.poster
          ? <img src={item.poster} alt={item.title} className="w-full h-full object-cover"
              onError={e=>{(e.target as HTMLImageElement).style.display='none'}}/>
          : <div className="w-full h-full flex items-center justify-center">
              <Zap size={32} className="text-coral opacity-30"/>
            </div>
        }
        {item.rating > 0 && (
          <div className="absolute top-2 right-2 flex items-center gap-1 bg-black/70 px-1.5 py-0.5 rounded backdrop-blur-sm">
            <Star size={9} className="text-warning fill-warning"/>
            <span className="text-[10px] text-white font-bold">{item.rating}</span>
          </div>
        )}
        <div className="absolute bottom-2 left-2">
          <Badge variant="coral" className="text-[10px]">
            {item.type === 'tv' ? '📺 Series' : '🎬 Movie'}
          </Badge>
        </div>
      </div>
      <div className="p-3">
        <p className="text-xs font-semibold text-text-primary line-clamp-2 leading-snug mb-1">{item.title}</p>
        <span className="text-[10px] text-text-muted">{item.year}</span>
      </div>
    </motion.div>
  )
}

function AnimeSourcePanel({ item, onClose }: { item: AnimeResult; onClose: () => void }) {
  const toast = useToast()
  const [sources, setSources] = useState<Source[]>([])
  const [loading, setLoading] = useState(true)
  const [dl, setDl] = useState('')

  useEffect(() => {
    fetch(`${API_BASE}/api/movies/sources?id=${item.id}`)
      .then(r => r.json()).then(d => { if (Array.isArray(d)) setSources(d) })
      .catch(() => {}).finally(() => setLoading(false))
  }, [item.id])

  const handleDownload = async (src: Source) => {
    setDl(src.quality)
    try {
      await api.startDownload({ url: src.url, task: 'file' })
      toast.success('Download started', `${item.title} · ${src.quality}`)
      onClose()
    } catch (err) { toast.error('Failed', String(err)) }
    finally { setDl('') }
  }

  return (
    <motion.div initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:8}}
      className="bg-surface border border-[#FF6B6B44] rounded-xl overflow-hidden"
      style={{ boxShadow: '0 0 40px rgba(255,107,107,0.08)' }}
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-border">
        <div>
          <p className="text-sm font-bold text-text-primary">{item.title}</p>
          <p className="text-xs text-text-muted mt-0.5">{item.year} · Anime {item.type==='tv'?'Series':'Movie'}</p>
        </div>
        <button onClick={onClose} className="text-text-muted hover:text-text-primary text-xl leading-none">×</button>
      </div>
      <div className="p-5 space-y-3">
        {loading ? <div className="space-y-2">{[1,2,3].map(i=><Skeleton key={i} height={48} rounded="md"/>)}</div>
        : sources.length === 0
          ? <p className="text-sm text-text-muted text-center py-6">No sources found</p>
          : sources.map((src, i) => (
            <div key={i} className="flex items-center justify-between p-3 bg-surface2 rounded-lg border border-border hover:border-coral/40 transition-colors">
              <div className="flex items-center gap-3">
                <Badge variant="coral">{src.quality}</Badge>
                {src.size && <span className="text-xs text-text-muted">{src.size}</span>}
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" icon={<Play size={13}/>}
                  onClick={() => { window.open(src.url,'_blank'); toast.info('Opening…') }}>Stream</Button>
                <Button size="sm" loading={dl===src.quality} icon={<Download size={13}/>}
                  onClick={() => handleDownload(src)}>Download</Button>
              </div>
            </div>
          ))
        }
      </div>
    </motion.div>
  )
}

const ANIME_SEARCHES = ['Naruto', 'One Piece', 'Attack on Titan', 'Demon Slayer', 'Dragon Ball', 'My Hero Academia', 'Jujutsu Kaisen']

export default function AnimePage() {
  const [query, setQuery]     = useState('')
  const [results, setResults] = useState<AnimeResult[]>([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const [selected, setSelected] = useState<AnimeResult|null>(null)

  const doSearch = useCallback(async (q = query) => {
    if (!q.trim()) return
    setLoading(true); setSelected(null); setSearched(false)
    try {
      const data = await fetch(
        `${API_BASE}/api/movies/search?q=${encodeURIComponent(q + ' anime')}&type=all`
      ).then(r => r.json())
      if (Array.isArray(data)) { setResults(data); setSearched(true) }
    } catch { setResults([]); setSearched(true) }
    finally { setLoading(false) }
  }, [query])

  return (
    <div className="flex-1 overflow-y-auto p-8 space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-text-primary mb-1 flex items-center gap-2">
          <Zap size={22} className="text-coral"/>Anime
        </h1>
        <p className="text-text-secondary text-sm">Search and stream or download anime series and movies</p>
      </div>

      <div className="flex gap-3">
        <div className="flex-1 relative bg-surface rounded-xl overflow-hidden border border-border focus-within:border-coral transition-colors">
          <div className="absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none">
            {loading ? <Loader size={18} className="animate-spin text-coral"/> : <Search size={18} className="text-text-muted"/>}
          </div>
          <input value={query} onChange={e => setQuery(e.target.value)}
            onKeyDown={e => e.key==='Enter' && doSearch()}
            placeholder="Search anime series, movies..."
            className="w-full bg-transparent pl-12 pr-4 py-4 text-base text-text-primary placeholder:text-text-muted outline-none"
            style={{ userSelect:'text' }}
          />
        </div>
        <Button onClick={() => doSearch()} loading={loading} icon={<Search size={15}/>} size="lg">Search</Button>
      </div>

      {!searched && !loading && (
        <div className="space-y-4">
          <p className="text-xs text-text-muted font-semibold uppercase tracking-wide">Popular Anime</p>
          <div className="flex gap-2 flex-wrap">
            {ANIME_SEARCHES.map(q => (
              <button key={q} onClick={() => { setQuery(q); doSearch(q) }}
                className="px-4 py-2 bg-surface border border-border rounded-full text-sm text-text-secondary hover:text-coral hover:border-coral/40 transition-all">
                {q}
              </button>
            ))}
          </div>
          <div className="flex flex-col items-center py-12 gap-4">
            <motion.div className="w-16 h-16 rounded-2xl flex items-center justify-center"
              style={{ background:'#FF6B6B22', border:'1px solid #FF6B6B33' }}
              animate={{ boxShadow: ['0 0 0px rgba(255,107,107,0)', '0 0 24px rgba(255,107,107,0.3)', '0 0 0px rgba(255,107,107,0)'] }}
              transition={{ duration: 3, repeat: Infinity }}>
              <Zap size={28} className="text-coral"/>
            </motion.div>
            <div className="text-center">
              <p className="text-text-secondary font-semibold mb-1">Find your anime</p>
              <p className="text-text-muted text-sm">Search by title, genre, or studio</p>
            </div>
          </div>
        </div>
      )}

      <AnimatePresence>
        {selected && <AnimeSourcePanel item={selected} onClose={() => setSelected(null)}/>}
      </AnimatePresence>

      {results.length > 0 && (
        <motion.div layout className="grid gap-4" style={{ gridTemplateColumns:'repeat(auto-fill,minmax(140px,1fr))' }}>
          <AnimatePresence>
            {results.map((item, i) => (
              <motion.div key={item.id||i} initial={{opacity:0,y:12}} animate={{opacity:1,y:0}}
                transition={{ delay: Math.min(i*0.03, 0.4) }}>
                <AnimeCard item={item} selected={selected?.id===item.id}
                  onSelect={it => setSelected(prev => prev?.id===it.id ? null : it)}/>
              </motion.div>
            ))}
          </AnimatePresence>
        </motion.div>
      )}

      {searched && results.length===0 && !loading && (
        <div className="flex flex-col items-center py-12 gap-3">
          <AlertCircle size={28} className="text-text-muted"/>
          <p className="text-text-secondary">No anime found for "{query}"</p>
        </div>
      )}
    </div>
  )
}
