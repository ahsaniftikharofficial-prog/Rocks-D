import { useState, useEffect, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  History, Search, Trash2, Download, Music, Image,
  FileText, ExternalLink, Clock, RefreshCw, X
} from 'lucide-react'
import { api } from '../lib/api'
import { Button, Badge, Card, useToast, Skeleton } from '../components/ui'

interface HistoryEntry {
  key: string; url: string; title: string; task: string
  out_path: string; ts: number
}

const TASK_ICON: Record<string, React.ReactNode> = {
  video: <Download size={13}/>,
  audio: <Music size={13}/>,
  thumb: <Image size={13}/>,
  subs:  <FileText size={13}/>,
  file:  <FileText size={13}/>,
}

const TASK_LABEL: Record<string, string> = {
  video: 'Video', audio: 'Audio', thumb: 'Thumbnail',
  subs: 'Subtitles', file: 'File',
}

function timeAgo(ts: number): string {
  const diff = Date.now() / 1000 - ts
  if (diff < 60)   return 'just now'
  if (diff < 3600) return `${Math.floor(diff/60)}m ago`
  if (diff < 86400)return `${Math.floor(diff/3600)}h ago`
  return `${Math.floor(diff/86400)}d ago`
}

function HistoryRow({ entry, onRedownload }: {
  entry: HistoryEntry; onRedownload: (entry: HistoryEntry) => void
}) {
  const icon = TASK_ICON[entry.task] || <Download size={13}/>
  const date = new Date(entry.ts * 1000)

  return (
    <motion.div layout initial={{opacity:0,y:6}} animate={{opacity:1,y:0}}
      exit={{opacity:0,height:0}} transition={{duration:0.2}}
      className="flex items-center gap-4 px-5 py-3.5 border-b border-border
                 last:border-0 hover:bg-surface2 transition-colors group"
    >
      {/* Task icon */}
      <div className="w-8 h-8 rounded-lg bg-surface3 flex items-center justify-center
                      flex-shrink-0 text-text-muted">
        {icon}
      </div>

      {/* Info */}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-text-primary truncate mb-0.5">
          {entry.title || entry.url}
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="muted" className="text-[10px]">{TASK_LABEL[entry.task] || entry.task}</Badge>
          {entry.out_path && (
            <p className="text-xs text-text-muted truncate max-w-64">{entry.out_path}</p>
          )}
        </div>
      </div>

      {/* Time */}
      <div className="flex-shrink-0 text-right">
        <p className="text-xs text-text-muted">{timeAgo(entry.ts)}</p>
        <p className="text-[10px] text-text-muted mt-0.5">
          {date.toLocaleDateString()} {date.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}
        </p>
      </div>

      {/* Actions - visible on hover */}
      <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
        <button onClick={() => onRedownload(entry)}
          className="w-7 h-7 flex items-center justify-center rounded-md text-text-muted
                     hover:bg-surface3 hover:text-text-primary transition-colors"
          title="Re-download">
          <RefreshCw size={12}/>
        </button>
        <button onClick={() => navigator.clipboard.writeText(entry.url)}
          className="w-7 h-7 flex items-center justify-center rounded-md text-text-muted
                     hover:bg-surface3 hover:text-text-primary transition-colors"
          title="Copy URL">
          <ExternalLink size={12}/>
        </button>
      </div>
    </motion.div>
  )
}

export default function HistoryPage() {
  const toast = useToast()
  const [history, setHistory]   = useState<HistoryEntry[]>([])
  const [loading, setLoading]   = useState(true)
  const [query, setQuery]       = useState('')
  const [filter, setFilter]     = useState('all')
  const [clearing, setClearing] = useState(false)

  const load = () => {
    setLoading(true)
    api.getHistory()
      .then((h: HistoryEntry[]) => setHistory(h))
      .catch(() => toast.error('Failed to load history'))
      .finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [])

  const filtered = useMemo(() => {
    let h = history
    if (filter !== 'all') h = h.filter(e => e.task === filter)
    if (query.trim()) {
      const q = query.toLowerCase()
      h = h.filter(e =>
        e.title?.toLowerCase().includes(q) ||
        e.url?.toLowerCase().includes(q) ||
        e.out_path?.toLowerCase().includes(q)
      )
    }
    return h
  }, [history, query, filter])

  const handleClear = async () => {
    setClearing(true)
    try {
      await api.clearHistory()
      setHistory([])
      toast.success('History cleared')
    } catch { toast.error('Failed to clear history') }
    finally { setClearing(false) }
  }

  const handleRedownload = async (entry: HistoryEntry) => {
    try {
      const r = await fetch('http://localhost:7433/api/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: entry.url, task: entry.task || 'video' }),
      })
      if (!r.ok) throw new Error('Server error')
      toast.success('Re-queued', entry.title || entry.url)
    } catch { toast.error('Failed to start download') }
  }

  const FILTERS = [
    { value:'all',   label:'All' },
    { value:'video', label:'Video' },
    { value:'audio', label:'Audio' },
    { value:'thumb', label:'Thumbnail' },
    { value:'subs',  label:'Subtitles' },
  ]

  return (
    <div className="flex-1 overflow-y-auto p-8 space-y-5 animate-fade-in">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary mb-1">Download History</h1>
          <p className="text-text-secondary text-sm">
            {history.length} total download{history.length !== 1 ? 's' : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" icon={<RefreshCw size={13}/>} onClick={load}>
            Refresh
          </Button>
          {history.length > 0 && (
            <Button variant="danger" size="sm" loading={clearing}
              icon={<Trash2 size={13}/>} onClick={handleClear}>
              Clear All
            </Button>
          )}
        </div>
      </div>

      {/* Search + Filter */}
      <div className="flex items-center gap-3">
        <div className="flex-1 relative bg-surface border border-border rounded-lg
                        overflow-hidden focus-within:border-accent transition-colors">
          <div className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
            <Search size={15} className="text-text-muted"/>
          </div>
          <input value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Search by title, URL, or file path..."
            className="w-full bg-transparent pl-9 pr-4 py-2.5 text-sm text-text-primary
                       placeholder:text-text-muted outline-none"
            style={{ userSelect: 'text' }}
          />
          {query && (
            <button onClick={() => setQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary">
              <X size={13}/>
            </button>
          )}
        </div>

        <div className="flex gap-1">
          {FILTERS.map(f => (
            <button key={f.value} onClick={() => setFilter(f.value)}
              className={`px-3 py-2 rounded-md text-xs font-semibold transition-all ${
                filter === f.value
                  ? 'bg-accent text-white'
                  : 'bg-surface text-text-secondary border border-border hover:border-border-bright'
              }`}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* History list */}
      <Card padding="none">
        {loading ? (
          <div className="space-y-0">
            {[1,2,3,4,5].map(i => (
              <div key={i} className="flex items-center gap-4 px-5 py-3.5 border-b border-border">
                <Skeleton width={32} height={32} rounded="lg"/>
                <div className="flex-1 space-y-2">
                  <Skeleton height={13} width="55%"/>
                  <Skeleton height={11} width="35%"/>
                </div>
                <Skeleton width={60} height={13}/>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-4">
            <div className="w-14 h-14 rounded-2xl bg-surface3 flex items-center justify-center">
              <History size={24} className="text-text-muted"/>
            </div>
            <div className="text-center">
              <p className="text-text-secondary font-semibold mb-1">
                {query || filter !== 'all' ? 'No results match your search' : 'No download history yet'}
              </p>
              <p className="text-text-muted text-sm">
                {query || filter !== 'all'
                  ? 'Try a different search term or filter'
                  : 'Your completed downloads will appear here'}
              </p>
            </div>
          </div>
        ) : (
          <AnimatePresence mode="popLayout">
            {filtered.map(entry => (
              <HistoryRow key={entry.key || entry.ts}
                entry={entry} onRedownload={handleRedownload} />
            ))}
          </AnimatePresence>
        )}
      </Card>
    </div>
  )
}
