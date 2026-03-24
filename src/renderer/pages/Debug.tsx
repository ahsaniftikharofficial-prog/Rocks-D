import { useState, useEffect, useCallback } from 'react'
import { RefreshCw, Copy, Trash2, CheckCircle, AlertCircle, Info, AlertTriangle } from 'lucide-react'
import { API_BASE } from '../lib/constants'


interface LogLine {
  ts: string; level: 'error'|'warn'|'info'|'debug'; msg: string; raw: string
}

function parseLine(raw: string): LogLine {
  const ts = raw.match(/\[([^\]]+)\]/)?.[1] || ''
  const lc = raw.toLowerCase()
  const level = lc.includes('error') || lc.includes('failed') || lc.includes('crash') ? 'error'
    : lc.includes('warn') ? 'warn'
    : lc.includes('info') ? 'info'
    : 'debug'
  const msg = raw.replace(/\[[^\]]+\]\s*/,'').trim()
  return { ts, level, msg, raw }
}

const LEVEL_COLOR = {
  error: 'var(--c-red)',
  warn:  'var(--c-amber)',
  info:  'var(--c-green)',
  debug: 'var(--c-text3)',
}
const LEVEL_ICON = {
  error: <AlertCircle size={11}/>,
  warn:  <AlertTriangle size={11}/>,
  info:  <CheckCircle size={11}/>,
  debug: <Info size={11}/>,
}

export default function DebugPage() {
  const [lines, setLines]   = useState<LogLine[]>([])
  const [filter, setFilter] = useState('all')
  const [logPath, setPath]  = useState('')
  const [copied, setCopied] = useState(false)
  const [serverOk, setServerOk] = useState<boolean|null>(null)
  const [serverInfo, setServerInfo] = useState<any>(null)

  const loadLogs = useCallback(async () => {
    // Get electron log path via preload
    try {
      const p = await (window as any).electron?.getLogPath?.()
      if (p) setPath(p)
    } catch {}

    // Get server diagnostics
    try {
      const r = await fetch(`${API_BASE}/api/diagnostics`)
      if (r.ok) { setServerOk(true); setServerInfo(await r.json()) }
      else setServerOk(false)
    } catch { setServerOk(false) }

    // Read Electron debug log via preload bridge
    try {
      const logPath = await (window as any).electron?.getLogPath?.()
      if (logPath) {
        // Electron log is a file — read it via fetch in dev or preload in prod
        // For now show the log path so the user can open it
        setPath(logPath)
      }
    } catch {}
    // Start with empty in-memory log; errors captured below via window.onerror
    setLines([])
  }, [])

  // Capture renderer errors into localStorage
  useEffect(() => {
    loadLogs()

    // Capture runtime errors in-memory (avoids filling localStorage with unbounded data)
    const captured: string[] = []
    const origError = window.onerror
    window.onerror = (msg, src, line, col) => {
      const entry = `[${new Date().toISOString()}] ERROR: ${msg} (${src}:${line}:${col})`
      captured.push(entry)
      setLines(prev => [...prev, { ts: new Date().toISOString(), level: 'error', msg: String(msg), raw: entry }])
      return false
    }
    const origUnhandled = window.onunhandledrejection
    window.onunhandledrejection = (e) => {
      const entry = `[${new Date().toISOString()}] UNHANDLED: ${e.reason}`
      captured.push(entry)
      setLines(prev => [...prev, { ts: new Date().toISOString(), level: 'error', msg: String(e.reason), raw: entry }])
    }
    return () => { window.onerror = origError; window.onunhandledrejection = origUnhandled }
  }, [])

  const filtered = filter === 'all' ? lines : lines.filter(l => l.level === filter)

  const copyAll = () => {
    const text = [
      `=== Rocks D. Downloader Debug Log ===`,
      `Time: ${new Date().toISOString()}`,
      `Server: ${serverOk ? 'OK' : 'OFFLINE'}`,
      serverInfo ? `yt-dlp: ${serverInfo.ytdlp_ok ? 'OK' : 'MISSING'}` : '',
      serverInfo ? `ffmpeg: ${serverInfo.ffmpeg_ok ? 'OK' : 'MISSING'}` : '',
      `Log file: ${logPath}`,
      ``,
      ...lines.map(l => l.raw)
    ].filter(Boolean).join('\n')
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const clearLogs = () => { setLines([]) }

  return (
    <div style={{flex:1,display:'flex',flexDirection:'column',overflow:'hidden',
      background:'var(--c-base)'}}>

      {/* Header */}
      <div style={{padding:'16px',borderBottom:'1px solid var(--c-line)',flexShrink:0}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:12}}>
          <div>
            <h1 style={{fontSize:18,fontWeight:700,color:'var(--c-text1)'}}>Debug Center</h1>
            <p style={{fontSize:12,color:'var(--c-text3)',marginTop:2}}>
              {logPath ? `Log: ${logPath}` : 'Diagnostics and error logs'}
            </p>
          </div>
          <div style={{display:'flex',gap:6}}>
            <button onClick={loadLogs}
              style={{height:32,padding:'0 10px',display:'flex',alignItems:'center',gap:5,
                background:'transparent',border:'1px solid var(--c-line2)',borderRadius:7,
                color:'var(--c-text2)',cursor:'pointer',fontSize:11}}>
              <RefreshCw size={11}/>Refresh
            </button>
            <button onClick={copyAll}
              style={{height:32,padding:'0 10px',display:'flex',alignItems:'center',gap:5,
                background:copied?'var(--c-green-bg)':'transparent',
                border:`1px solid ${copied?'var(--c-green)':'var(--c-line2)'}`,
                borderRadius:7,color:copied?'var(--c-green)':'var(--c-text2)',
                cursor:'pointer',fontSize:11}}>
              {copied?<CheckCircle size={11}/>:<Copy size={11}/>}
              {copied?'Copied!':'Copy All'}
            </button>
            <button onClick={clearLogs}
              style={{height:32,padding:'0 10px',display:'flex',alignItems:'center',gap:5,
                background:'var(--c-red-bg)',border:'1px solid rgba(242,95,92,.2)',
                borderRadius:7,color:'var(--c-red)',cursor:'pointer',fontSize:11}}>
              <Trash2 size={11}/>Clear
            </button>
          </div>
        </div>

        {/* Status cards */}
        <div style={{display:'flex',gap:8,marginBottom:12}}>
          {[
            { label:'Server',  ok:serverOk,              val:serverOk?'Running on :7433':'Offline' },
            { label:'yt-dlp',  ok:serverInfo?.ytdlp_ok,  val:serverInfo?.ytdlp_ok?'Found':'Not found' },
            { label:'ffmpeg',  ok:serverInfo?.ffmpeg_ok,  val:serverInfo?.ffmpeg_ok?'Found':'Not found' },
            { label:'Errors',  ok:lines.filter(l=>l.level==='error').length===0,
              val:`${lines.filter(l=>l.level==='error').length} errors` },
          ].map(s=>(
            <div key={s.label} style={{flex:1,padding:'8px 12px',borderRadius:8,
              background:s.ok==null?'var(--c-surface)':s.ok?'var(--c-green-bg)':'var(--c-red-bg)',
              border:`1px solid ${s.ok==null?'var(--c-line)':s.ok?'rgba(35,201,125,.2)':'rgba(242,95,92,.2)'}`}}>
              <p style={{fontSize:10,fontWeight:600,color:'var(--c-text3)',textTransform:'uppercase',
                letterSpacing:'0.06em',marginBottom:2}}>{s.label}</p>
              <p style={{fontSize:12,fontWeight:600,
                color:s.ok==null?'var(--c-text2)':s.ok?'var(--c-green)':'var(--c-red)'}}>
                {s.val ?? '…'}
              </p>
            </div>
          ))}
        </div>

        {/* Filter */}
        <div style={{display:'flex',gap:4}}>
          {['all','error','warn','info','debug'].map(f=>(
            <button key={f} onClick={()=>setFilter(f)}
              style={{padding:'3px 10px',borderRadius:6,fontSize:11,fontWeight:500,
                cursor:'pointer',border:'1px solid',
                borderColor:filter===f?'var(--c-accent)':'var(--c-line)',
                background:filter===f?'var(--c-accent-bg)':'transparent',
                color:filter===f?'var(--c-accent2)':'var(--c-text3)',
                textTransform:'capitalize'}}>
              {f}
            </button>
          ))}
        </div>
      </div>

      {/* Log lines */}
      <div style={{flex:1,overflowY:'auto',fontFamily:'monospace'}}>
        {filtered.length === 0 ? (
          <div style={{display:'flex',flexDirection:'column',alignItems:'center',
            justifyContent:'center',height:'60%',gap:12}}>
            <CheckCircle size={32} color="var(--c-green)"/>
            <p style={{fontSize:13,color:'var(--c-text2)',fontWeight:600}}>No log entries</p>
            <p style={{fontSize:12,color:'var(--c-text3)'}}>
              {filter==='all'?'Everything looks clean.':'No entries at this level.'}
            </p>
          </div>
        ) : (
          filtered.map((l,i)=>(
            <div key={i} style={{display:'flex',gap:10,padding:'5px 14px',
              borderBottom:'1px solid var(--c-line)',
              background:l.level==='error'?'rgba(242,95,92,.04)':
                l.level==='warn'?'rgba(245,165,36,.03)':'transparent'}}>
              <span style={{color:LEVEL_COLOR[l.level],flexShrink:0,
                display:'flex',alignItems:'center',paddingTop:2}}>
                {LEVEL_ICON[l.level]}
              </span>
              <span style={{fontSize:10,color:'var(--c-text4)',flexShrink:0,
                paddingTop:2,whiteSpace:'nowrap'}}>
                {l.ts.slice(11,19)}
              </span>
              <span style={{fontSize:11,color:l.level==='error'?'var(--c-red)':
                l.level==='warn'?'var(--c-amber)':'var(--c-text2)',
                wordBreak:'break-all',lineHeight:1.5}}>
                {l.msg||l.raw}
              </span>
            </div>
          ))
        )}
      </div>

      {/* Footer tip */}
      <div style={{padding:'8px 14px',borderTop:'1px solid var(--c-line)',flexShrink:0}}>
        <p style={{fontSize:10,color:'var(--c-text4)'}}>
          💡 When reporting bugs: click "Copy All" and paste the full log.
          Electron log: <span style={{color:'var(--c-accent2)',fontFamily:'monospace'}}>{logPath||'...'}</span>
        </p>
      </div>
    </div>
  )
}
