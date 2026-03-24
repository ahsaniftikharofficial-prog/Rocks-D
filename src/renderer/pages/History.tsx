import { useState, useEffect, useMemo, useCallback } from 'react'
import {
import { API_BASE } from '../lib/constants'
  History, Search, Trash2, Download, Music, Image,
  FileText, ExternalLink, Clock, RefreshCw, X, Folder,
  Filter, ChevronDown
} from 'lucide-react'


interface Entry {
  key: string; url: string; title: string; task: string
  out_path: string; ts: number
}

const TASK_ICON: Record<string, React.ReactNode> = {
  video:<Download size={13}/>, audio:<Music size={13}/>,
  thumb:<Image size={13}/>, subs:<FileText size={13}/>, file:<FileText size={13}/>,
}
const TASK_LABEL: Record<string,string> = {
  video:'Video', audio:'Audio', thumb:'Thumbnail', subs:'Subtitles', file:'File'
}
const TASK_COLOR: Record<string,string> = {
  video:'var(--c-accent2)', audio:'var(--c-green)',
  thumb:'var(--c-amber)', subs:'var(--c-text2)'
}

function timeAgo(ts: number) {
  const d = Date.now()/1000 - ts
  if (d < 60)    return 'just now'
  if (d < 3600)  return `${Math.floor(d/60)}m ago`
  if (d < 86400) return `${Math.floor(d/3600)}h ago`
  if (d < 604800)return `${Math.floor(d/86400)}d ago`
  return new Date(ts*1000).toLocaleDateString()
}

function HistoryRow({ entry, onRedownload }: { entry:Entry; onRedownload:(e:Entry)=>void }) {
  const icon = TASK_ICON[entry.task] || <Download size={13}/>
  const color = TASK_COLOR[entry.task] || 'var(--c-text2)'
  const openFolder = () => {
    const w = window as any
    if (w.electron?.showItemInFolder && entry.out_path)
      w.electron.showItemInFolder(entry.out_path)
  }

  return (
    <div style={{display:'flex',alignItems:'center',gap:12,padding:'10px 16px',
      borderBottom:'1px solid var(--c-line)',transition:'background .1s'}}
      onMouseEnter={e=>(e.currentTarget as HTMLElement).style.background='var(--c-hover)'}
      onMouseLeave={e=>(e.currentTarget as HTMLElement).style.background='transparent'}>

      {/* Task icon */}
      <div style={{width:32,height:32,borderRadius:8,flexShrink:0,
        background:'var(--c-surface3)',display:'flex',alignItems:'center',
        justifyContent:'center',color}}>
        {icon}
      </div>

      {/* Info */}
      <div style={{flex:1,minWidth:0}}>
        <p style={{fontSize:12,fontWeight:600,color:'var(--c-text1)',
          overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',marginBottom:2}}>
          {entry.title || entry.url}
        </p>
        <div style={{display:'flex',alignItems:'center',gap:6}}>
          <span style={{fontSize:10,fontWeight:500,color,background:'var(--c-surface3)',
            padding:'1px 6px',borderRadius:10}}>
            {TASK_LABEL[entry.task]||entry.task}
          </span>
          {entry.out_path && (
            <p style={{fontSize:10,color:'var(--c-text4)',overflow:'hidden',
              textOverflow:'ellipsis',whiteSpace:'nowrap',maxWidth:240}}>
              {entry.out_path.split(/[/\\]/).pop()}
            </p>
          )}
        </div>
      </div>

      {/* Time */}
      <div style={{flexShrink:0,textAlign:'right'}}>
        <p style={{fontSize:10,color:'var(--c-text3)'}}>{timeAgo(entry.ts)}</p>
        <p style={{fontSize:10,color:'var(--c-text4)',marginTop:1}}>
          {new Date(entry.ts*1000).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
        </p>
      </div>

      {/* Actions — show on hover via CSS */}
      <div style={{display:'flex',gap:4,flexShrink:0}} className="row-actions">
        {[
          {icon:<RefreshCw size={11}/>, fn:()=>onRedownload(entry), title:'Re-download'},
          {icon:<Folder size={11}/>,    fn:openFolder, title:'Open folder'},
          {icon:<ExternalLink size={11}/>, fn:()=>navigator.clipboard.writeText(entry.url),
           title:'Copy URL'},
        ].map((b,i)=>(
          <button key={i} title={b.title} onClick={b.fn}
            style={{width:26,height:26,display:'flex',alignItems:'center',
              justifyContent:'center',borderRadius:5,border:'none',
              background:'var(--c-surface3)',color:'var(--c-text3)',cursor:'pointer'}}>
            {b.icon}
          </button>
        ))}
      </div>
    </div>
  )
}

const FILTERS = ['All','Video','Audio','Thumbnail','Subtitles']

export default function HistoryPage() {
  const [entries,   setEntries]  = useState<Entry[]>([])
  const [loading,   setLoading]  = useState(true)
  const [query,     setQuery]    = useState('')
  const [filter,    setFilter]   = useState('All')
  const [clearing,  setClearing] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    fetch(`${API_BASE}/api/history`)
      .then(r=>r.json())
      .then(d=>setEntries(Array.isArray(d)?d:[]))
      .catch(()=>setEntries([]))
      .finally(()=>setLoading(false))
  }, [])

  useEffect(() => { load() }, [])

  const filtered = useMemo(() => {
    let h = entries
    if (filter !== 'All') {
      const map: Record<string,string> = {Video:'video',Audio:'audio',Thumbnail:'thumb',Subtitles:'subs'}
      h = h.filter(e=>e.task===map[filter])
    }
    if (query.trim()) {
      const q = query.toLowerCase()
      h = h.filter(e=>
        e.title?.toLowerCase().includes(q)||
        e.url?.toLowerCase().includes(q)||
        e.out_path?.toLowerCase().includes(q))
    }
    return h
  }, [entries, query, filter])

  const [toast, setToast] = useState<string|null>(null)

  const redownload = async (e: Entry) => {
    try {
      const r = await fetch(`${API_BASE}/api/download`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: e.url, task: e.task }),
      })
      if (!r.ok) throw new Error(`Server error ${r.status}`)
      setToast(`Re-queued: ${(e.title || e.url).slice(0, 50)}`)
      setTimeout(() => setToast(null), 3000)
    } catch (err: any) {
      setToast(`Failed: ${err?.message || 'Unknown error'}`)
      setTimeout(() => setToast(null), 4000)
    }
  }

  const clearAll = async () => {
    setClearing(true)
    await fetch(`${API_BASE}/api/history`,{method:'DELETE'}).catch(()=>{})
    setEntries([]); setClearing(false)
  }

  // Group by day
  const grouped = useMemo(() => {
    const groups: Record<string,Entry[]> = {}
    filtered.forEach(e => {
      const day = new Date(e.ts*1000).toLocaleDateString('en-US',
        {weekday:'long',month:'long',day:'numeric'})
      if (!groups[day]) groups[day] = []
      groups[day].push(e)
    })
    return groups
  }, [filtered])

  return (
    <div style={{flex:1,display:'flex',flexDirection:'column',overflow:'hidden',
      background:'var(--c-base)'}}>
      {/* Inline toast */}
      {toast && (
        <div style={{position:'fixed',bottom:20,right:20,zIndex:9999,
          padding:'10px 16px',borderRadius:10,background:'var(--c-surface3)',
          border:'1px solid var(--c-line2)',fontSize:12,color:'var(--c-text1)',
          boxShadow:'0 8px 24px rgba(0,0,0,.4)',animation:'slideDown .2s ease'}}>
          {toast}
        </div>
      )}

      {/* Header */}
      <div style={{padding:'16px 16px 10px',borderBottom:'1px solid var(--c-line)',flexShrink:0}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:12}}>
          <div>
            <h1 style={{fontSize:18,fontWeight:700,color:'var(--c-text1)',letterSpacing:'-0.01em'}}>
              History
            </h1>
            <p style={{fontSize:12,color:'var(--c-text3)',marginTop:2}}>
              {entries.length} download{entries.length!==1?'s':''}
            </p>
          </div>
          <div style={{display:'flex',gap:6}}>
            <button onClick={load}
              style={{height:32,padding:'0 10px',display:'flex',alignItems:'center',gap:5,
                background:'transparent',border:'1px solid var(--c-line2)',borderRadius:7,
                color:'var(--c-text2)',cursor:'pointer',fontSize:11}}>
              <RefreshCw size={11}/>Refresh
            </button>
            {entries.length>0&&(
              <button onClick={clearAll} disabled={clearing}
                style={{height:32,padding:'0 10px',display:'flex',alignItems:'center',gap:5,
                  background:'var(--c-red-bg)',border:'1px solid rgba(242,95,92,.2)',
                  borderRadius:7,color:'var(--c-red)',cursor:'pointer',fontSize:11}}>
                <Trash2 size={11}/>Clear All
              </button>
            )}
          </div>
        </div>

        {/* Search + filters */}
        <div style={{display:'flex',gap:8,alignItems:'center'}}>
          <div style={{flex:1,display:'flex',alignItems:'center',gap:8,
            background:'var(--c-surface)',border:'1px solid var(--c-line2)',
            borderRadius:8,padding:'0 10px',height:34}}>
            <Search size={13} color="var(--c-text4)"/>
            <input value={query} onChange={e=>setQuery(e.target.value)}
              placeholder="Search by title, URL or file path…"
              style={{flex:1,background:'transparent',border:'none',
                color:'var(--c-text1)',fontSize:12,outline:'none'}}/>
            {query&&<button onClick={()=>setQuery('')}
              style={{background:'none',border:'none',cursor:'pointer',
                color:'var(--c-text3)',display:'flex'}}>
              <X size={11}/>
            </button>}
          </div>
          <div style={{display:'flex',gap:4}}>
            {FILTERS.map(f=>(
              <button key={f} onClick={()=>setFilter(f)}
                style={{padding:'4px 10px',borderRadius:6,fontSize:11,fontWeight:500,
                  cursor:'pointer',border:'1px solid',transition:'all .12s',
                  borderColor:filter===f?'var(--c-accent)':'var(--c-line)',
                  background:filter===f?'var(--c-accent-bg)':'transparent',
                  color:filter===f?'var(--c-accent2)':'var(--c-text3)'}}>
                {f}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* List */}
      <div style={{flex:1,overflowY:'auto'}}>
        {loading ? (
          Array.from({length:5}).map((_,i)=>(
            <div key={i} style={{display:'flex',gap:12,padding:'10px 16px',
              borderBottom:'1px solid var(--c-line)'}}>
              <div style={{width:32,height:32,borderRadius:8,background:'var(--c-surface3)',
                animation:'pulse 1.5s ease-in-out infinite'}}/>
              <div style={{flex:1}}>
                <div style={{height:12,width:'55%',borderRadius:4,background:'var(--c-surface3)',
                  animation:'pulse 1.5s ease-in-out infinite',marginBottom:6}}/>
                <div style={{height:10,width:'30%',borderRadius:4,background:'var(--c-surface3)',
                  animation:'pulse 1.5s ease-in-out infinite'}}/>
              </div>
            </div>
          ))
        ) : filtered.length === 0 ? (
          <div style={{display:'flex',flexDirection:'column',alignItems:'center',
            justifyContent:'center',height:'60%',gap:12}}>
            <div style={{width:48,height:48,borderRadius:12,background:'var(--c-surface2)',
              display:'flex',alignItems:'center',justifyContent:'center'}}>
              <History size={22} color="var(--c-text4)"/>
            </div>
            <p style={{fontSize:13,fontWeight:600,color:'var(--c-text2)'}}>
              {query||filter!=='All'?'No results match':'No download history yet'}
            </p>
            <p style={{fontSize:12,color:'var(--c-text3)'}}>
              {query||filter!=='All'?'Try a different search or filter':'Completed downloads will appear here'}
            </p>
          </div>
        ) : (
          Object.entries(grouped).map(([day,items])=>(
            <div key={day}>
              <p style={{fontSize:10,fontWeight:600,color:'var(--c-text4)',
                letterSpacing:'0.06em',padding:'8px 16px 4px',
                background:'var(--c-surface)',borderBottom:'1px solid var(--c-line)'}}>
                {day}
              </p>
              {items.map(e=>(
                <HistoryRow key={e.key||e.ts} entry={e} onRedownload={redownload}/>
              ))}
            </div>
          ))
        )}
      </div>
      <style>{`
        @keyframes pulse{0%,100%{opacity:.4}50%{opacity:.8}}
        .row-actions button:hover{background:var(--c-surface2)!important;color:var(--c-text1)!important}
      `}</style>
    </div>
  )
}
