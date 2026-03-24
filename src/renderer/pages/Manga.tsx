import { useState, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Search, BookOpen, Star, Download, ExternalLink, Loader, AlertCircle } from 'lucide-react'
import { Button, Badge, Skeleton, useToast } from '../components/ui'
import { API_BASE } from '../lib/constants'

interface MangaResult {
  id: string; title: string; year: string; rating: number
  language: string; poster: string; overview?: string; chapters?: number
}

function MangaCard({ item, selected, onSelect }: {
  item: MangaResult; selected: boolean; onSelect: (i: MangaResult) => void
}) {
  return (
    <motion.div layout whileHover={{ y: -4 }} whileTap={{ scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 400, damping: 28 }}
      onClick={() => onSelect(item)}
      className={`cursor-pointer rounded-xl overflow-hidden border transition-all ${
        selected ? 'border-success shadow-[0_0_20px_rgba(78,205,196,0.25)]' : 'border-border hover:border-border-bright'
      }`}
      style={{ background: 'linear-gradient(135deg,#1A2E2A,#1E3530)' }}
    >
      <div className="relative aspect-[2/3] bg-surface3">
        {item.poster
          ? <img src={item.poster} alt={item.title} className="w-full h-full object-cover"
              onError={e=>{(e.target as HTMLImageElement).style.display='none'}}/>
          : <div className="w-full h-full flex items-center justify-center">
              <BookOpen size={32} className="text-success opacity-30"/>
            </div>
        }
        {item.rating > 0 && (
          <div className="absolute top-2 right-2 flex items-center gap-1 bg-black/70 px-1.5 py-0.5 rounded backdrop-blur-sm">
            <Star size={9} className="text-warning fill-warning"/>
            <span className="text-[10px] text-white font-bold">{item.rating}</span>
          </div>
        )}
        <div className="absolute bottom-2 left-2">
          <Badge variant="success" className="text-[10px]">📖 Manga</Badge>
        </div>
      </div>
      <div className="p-3">
        <p className="text-xs font-semibold text-text-primary line-clamp-2 leading-snug mb-1">{item.title}</p>
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-text-muted">{item.year}</span>
          {item.chapters && <span className="text-[10px] text-success">{item.chapters} ch.</span>}
        </div>
      </div>
    </motion.div>
  )
}

function MangaPanel({ item, onClose }: { item: MangaResult; onClose: () => void }) {
  const toast = useToast()

  const openOnline = (site: string) => {
    const urls: Record<string, string> = {
      'MangaDex':    `https://mangadex.org/search?q=${encodeURIComponent(item.title)}`,
      'MangaPlus':   `https://mangaplus.shueisha.co.jp/search_result?keyword=${encodeURIComponent(item.title)}`,
      'MangaKakalot':`https://mangakakalot.com/search/story/${encodeURIComponent(item.title.replace(/ /g,'_'))}`,
    }
    window.open(urls[site] || urls['MangaDex'], '_blank')
    toast.info(`Opening ${site}`, item.title)
  }

  return (
    <motion.div initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:8}}
      className="bg-surface border border-[#4ECDC444] rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4 border-b border-border">
        <div>
          <p className="text-sm font-bold text-text-primary">{item.title}</p>
          <p className="text-xs text-text-muted mt-0.5">
            {item.year}{item.chapters ? ` · ${item.chapters} chapters` : ''}
          </p>
        </div>
        <button onClick={onClose} className="text-text-muted hover:text-text-primary text-xl">×</button>
      </div>

      {item.overview && (
        <div className="px-5 py-3 bg-bg border-b border-border">
          <p className="text-xs text-text-secondary leading-relaxed">{item.overview}</p>
        </div>
      )}

      <div className="p-5 space-y-4">
        <div>
          <p className="text-xs text-text-muted font-semibold uppercase tracking-wide mb-3">Read Online</p>
          <div className="grid grid-cols-3 gap-2">
            {['MangaDex', 'MangaPlus', 'MangaKakalot'].map(site => (
              <button key={site} onClick={() => openOnline(site)}
                className="flex flex-col items-center gap-2 p-4 bg-surface2 border border-border hover:border-success/40 rounded-xl transition-all group">
                <ExternalLink size={18} className="text-text-muted group-hover:text-success transition-colors"/>
                <span className="text-xs text-text-secondary group-hover:text-text-primary font-medium">{site}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="p-3 bg-[#4ECDC411] border border-[#4ECDC433] rounded-lg">
          <p className="text-xs text-success">
            💡 Manga reading opens in your browser via free online readers. No download needed.
          </p>
        </div>
      </div>
    </motion.div>
  )
}

const MANGA_SEARCHES = ['One Piece', 'Naruto', 'Dragon Ball', 'Berserk', 'Vinland Saga', 'Chainsaw Man', 'Blue Lock']

export default function MangaPage() {
  const [query, setQuery]     = useState('')
  const [results, setResults] = useState<MangaResult[]>([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const [selected, setSelected] = useState<MangaResult|null>(null)

  const doSearch = useCallback(async (q = query) => {
    if (!q.trim()) return
    setLoading(true); setSelected(null); setSearched(false)
    try {
      // Search via MangaDex API (free, no auth needed)
      const data = await fetch(
        `https://api.mangadex.org/manga?title=${encodeURIComponent(q)}&limit=20&includes[]=cover_art&order[relevance]=desc`
      ).then(r => r.json())
      const items: MangaResult[] = (data.data || []).map((m: any) => {
        const attrs = m.attributes || {}
        const title = attrs.title?.en || attrs.title?.['ja-ro'] || Object.values(attrs.title||{})[0] || 'Unknown'
        // Find cover
        const coverRel = (m.relationships||[]).find((r: any) => r.type==='cover_art')
        const covFile = coverRel?.attributes?.fileName
        const poster = covFile ? `https://uploads.mangadex.org/covers/${m.id}/${covFile}.256.jpg` : ''
        return {
          id: m.id,
          title: String(title),
          year: String(attrs.year || ''),
          rating: 0,
          language: attrs.originalLanguage || 'ja',
          poster,
          overview: attrs.description?.en?.slice(0,200) || '',
          chapters: attrs.lastChapter ? parseInt(attrs.lastChapter) : undefined,
        }
      })
      setResults(items); setSearched(true)
    } catch {
      // Fallback: try movies API
      try {
        const data = await fetch(
          `${API_BASE}/api/movies/search?q=${encodeURIComponent(q + ' manga')}&type=all`
        ).then(r => r.json())
        if (Array.isArray(data)) setResults(data.map((d: any) => ({ ...d, chapters: undefined })))
      } catch {}
      setSearched(true)
    }
    finally { setLoading(false) }
  }, [query])

  return (
    <div className="flex-1 overflow-y-auto p-8 space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-text-primary mb-1 flex items-center gap-2">
          <BookOpen size={22} className="text-success"/>Manga
        </h1>
        <p className="text-text-secondary text-sm">Browse and read manga via MangaDex and other free readers</p>
      </div>

      <div className="flex gap-3">
        <div className="flex-1 relative bg-surface rounded-xl border border-border focus-within:border-success overflow-hidden transition-colors">
          <div className="absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none">
            {loading ? <Loader size={18} className="animate-spin text-success"/> : <Search size={18} className="text-text-muted"/>}
          </div>
          <input value={query} onChange={e => setQuery(e.target.value)}
            onKeyDown={e => e.key==='Enter' && doSearch()}
            placeholder="Search manga titles..."
            className="w-full bg-transparent pl-12 pr-4 py-4 text-base text-text-primary placeholder:text-text-muted outline-none"
            style={{ userSelect:'text' }}
          />
        </div>
        <Button onClick={() => doSearch()} loading={loading} icon={<Search size={15}/>} size="lg">Search</Button>
      </div>

      {!searched && !loading && (
        <div className="space-y-4">
          <p className="text-xs text-text-muted font-semibold uppercase tracking-wide">Popular Manga</p>
          <div className="flex gap-2 flex-wrap">
            {MANGA_SEARCHES.map(q => (
              <button key={q} onClick={() => { setQuery(q); doSearch(q) }}
                className="px-4 py-2 bg-surface border border-border rounded-full text-sm text-text-secondary hover:text-success hover:border-success/40 transition-all">
                {q}
              </button>
            ))}
          </div>
          <div className="flex flex-col items-center py-12 gap-4">
            <motion.div className="w-16 h-16 rounded-2xl flex items-center justify-center"
              style={{ background:'#4ECDC422', border:'1px solid #4ECDC433' }}
              animate={{ boxShadow: ['0 0 0px rgba(78,205,196,0)', '0 0 24px rgba(78,205,196,0.25)', '0 0 0px rgba(78,205,196,0)'] }}
              transition={{ duration: 3, repeat: Infinity }}>
              <BookOpen size={28} className="text-success"/>
            </motion.div>
            <div className="text-center">
              <p className="text-text-secondary font-semibold mb-1">Discover manga</p>
              <p className="text-text-muted text-sm">Powered by MangaDex — 60,000+ titles</p>
            </div>
          </div>
        </div>
      )}

      <AnimatePresence>
        {selected && <MangaPanel item={selected} onClose={() => setSelected(null)}/>}
      </AnimatePresence>

      {results.length > 0 && (
        <motion.div layout className="grid gap-4" style={{ gridTemplateColumns:'repeat(auto-fill,minmax(140px,1fr))' }}>
          <AnimatePresence>
            {results.map((item, i) => (
              <motion.div key={item.id||i} initial={{opacity:0,y:12}} animate={{opacity:1,y:0}}
                transition={{ delay: Math.min(i*0.03, 0.4) }}>
                <MangaCard item={item} selected={selected?.id===item.id}
                  onSelect={it => setSelected(prev => prev?.id===it.id ? null : it)}/>
              </motion.div>
            ))}
          </AnimatePresence>
        </motion.div>
      )}

      {searched && results.length===0 && !loading && (
        <div className="flex flex-col items-center py-12 gap-3">
          <AlertCircle size={28} className="text-text-muted"/>
          <p className="text-text-secondary">No manga found for "{query}"</p>
          <p className="text-text-muted text-sm">Try a different title or check spelling</p>
        </div>
      )}
    </div>
  )
}
