import { useState, useEffect, useCallback } from 'react'
import {
  Download, Zap, Music, Image, FileText,
  Scissors, Folder, X, PauseCircle, PlayCircle,
  StopCircle, Clipboard, Loader, AlertCircle,
  CheckCircle, Info, Trash2,
} from 'lucide-react'
import { api, stream } from '../lib/api'
import { API_BASE } from '../lib/constants'
import { downloadStateStore } from '../lib/downloadStateStore'
import { settingsStore } from '../lib/settingsStore'
import { useJobManager } from '../hooks/useJobManager'
import { useVideoFetch }  from '../hooks/useVideoFetch'
import JobRow            from '../components/download/JobRow'
import InfoCard          from '../components/download/InfoCard'
import PropertiesModal   from '../components/PropertiesModal'
import { playNotifySound } from '../App'
import type { Job } from '../hooks/useJobManager'

const TASKS = [
  { key: 'video', icon: <Download size={12}/>, label: 'Video' },
  { key: 'audio', icon: <Music    size={12}/>, label: 'Audio' },
  { key: 'thumb', icon: <Image    size={12}/>, label: 'Thumbnail' },
  { key: 'subs',  icon: <FileText size={12}/>, label: 'Subtitles' },
]

const hms = (s: number) => {
  s = Math.round(s)
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
    : `${m}:${String(ss).padStart(2, '0')}`
}

interface Toast { id: number; type: 'ok'|'err'|'info'|'warn'; title: string; msg: string }

function useToast() {
  const [list, set] = useState<Toast[]>([])
  const add = useCallback((type: Toast['type'], title: string, msg = '') => {
    const id = Date.now()
    set(p => [...p.slice(-4), { id, type, title, msg }])
    setTimeout(() => set(p => p.filter(t => t.id !== id)), 4500)
  }, [])
  return {
    list,
    ok:   (t: string, m?: string) => add('ok',   t, m || ''),
    err:  (t: string, m?: string) => add('err',  t, m || ''),
    info: (t: string, m?: string) => add('info', t, m || ''),
    warn: (t: string, m?: string) => add('warn', t, m || ''),
  }
}

function Toasts({ list }: { list: Toast[] }) {
  const col = { ok:'var(--c-green)', err:'var(--c-red)', info:'var(--c-accent)', warn:'var(--c-amber)' }
  const ico = { ok:<CheckCircle size={13}/>, err:<AlertCircle size={13}/>, info:<Info size={13}/>, warn:<AlertCircle size={13}/> }
  return (
    <div style={{ position:'fixed', bottom:20, right:20, zIndex:9999, display:'flex', flexDirection:'column', gap:8, pointerEvents:'none' }}>
      {list.map(t => (
        <div key={t.id} style={{ display:'flex', alignItems:'flex-start', gap:10, padding:'10px 14px',
          borderRadius:10, border:'1px solid var(--c-line2)', background:'var(--c-surface3)',
          boxShadow:'0 8px 32px rgba(0,0,0,.5)', animation:'slideDown .2s cubic-bezier(.16,1,.3,1)', minWidth:240, maxWidth:320 }}>
          <span style={{ color:col[t.type], flexShrink:0, marginTop:1 }}>{ico[t.type]}</span>
          <div>
            <p style={{ fontSize:12, fontWeight:600, color:'var(--c-text1)' }}>{t.title}</p>
            {t.msg && <p style={{ fontSize:11, color:'var(--c-text2)', marginTop:2, lineHeight:1.4 }}>{t.msg}</p>}
          </div>
        </div>
      ))}
    </div>
  )
}

function ConnBadge({ state }: { state: 'connecting'|'connected'|'disconnected' }) {
  const map = {
    connecting:   { dot:'var(--c-amber)', label:'Connecting\u2026' },
    connected:    { dot:'var(--c-green)', label:'Live' },
    disconnected: { dot:'var(--c-red)',   label:'Disconnected' },
  }
  const { dot, label } = map[state]
  return (
    <span style={{ display:'flex', alignItems:'center', gap:5, fontSize:11, color:'var(--c-text4)',
      padding:'2px 8px', borderRadius:6, background:'var(--c-surface)', border:'1px solid var(--c-line)' }}>
      <span style={{ width:6, height:6, borderRadius:'50%', background:dot, flexShrink:0 }}/>
      {label}
    </span>
  )
}

function qBtn(bg='transparent', border='var(--c-line2)', color='var(--c-text2)'): React.CSSProperties {
  return { height:26, padding:'0 9px', display:'flex', alignItems:'center', gap:4,
    background:bg, border:`1px solid ${border}`, borderRadius:6, color, cursor:'pointer', fontSize:11, fontWeight:500 }
}

export default function DownloadPage() {
  const toast = useToast()
  const { jobs, connState, addJob, replaceJob, activeCount, pausedCount, doneCount } = useJobManager()
  const { videoInfo, fetchingQ, fetchingD, fetchErr, aspect, platform, trimEnd,
    setTrimEnd, setVI, setFetchErr, doFetch, scheduleFetch, clearInfo } = useVideoFetch()

  // ── Persistent state — survives navigation away and back ──────────────────
  // On mount we restore from the store; on unmount we save back.
  const _saved = downloadStateStore.get()
  const defaultQ = settingsStore.get<string>('default_quality') || '1080p'

  const [url,       setUrl]      = useState(_saved.url)
  const [batchMode, setBatch]    = useState(_saved.batchMode)
  const [batchText, setBText]    = useState(_saved.batchText)
  const [focused,   setFocused]  = useState(false)
  const [tasks,     setTasks]    = useState<string[]>(_saved.tasks)
  const [selQ,      setSelQ]     = useState(_saved.selQ || defaultQ)
  const [turbo,     setTurbo]    = useState(_saved.turbo)
  const [noWM,      setNoWM]     = useState(_saved.noWatermark)
  const [trimOpen,  setTrimOpen] = useState(_saved.trimOpen)
  const [trimStart, setTrimStart]= useState(_saved.trimStart)
  const [propJob,   setPropJob]  = useState<Job|null>(null)

  // Save state to store on every relevant change
  useEffect(() => {
    downloadStateStore.set({ url, batchMode, batchText, tasks, selQ, turbo,
      noWatermark: noWM, trimOpen, trimStart })
  }, [url, batchMode, batchText, tasks, selQ, turbo, noWM, trimOpen, trimStart])

  // Also persist video preview state
  useEffect(() => {
    downloadStateStore.set({ videoInfo, aspect, platform, fetchErr: fetchErr || null })
  }, [videoInfo, aspect, platform, fetchErr])

  // When confirmed qualities arrive, auto-correct selection if current pick
  // doesn't exist in the real quality list (e.g. was showing 4K for a 720p video)
  useEffect(() => {
    if (!videoInfo?.qualities_confirmed) return
    const realQualities = videoInfo.qualities ?? []
    const currentExists = realQualities.some(q => q.label === selQ)
    if (!currentExists && realQualities.length > 0) {
      const PREF = ['1080p', '720p', '1440p', '4K', '480p', '360p', 'HD', 'Best']
      const best = PREF.find(p => realQualities.some(q => q.label === p))
        ?? realQualities[0]?.label
      if (best) { setSelQ(best) }
    }
  }, [videoInfo?.qualities_confirmed, videoInfo?.qualities]) // eslint-disable-line

  // Subscribe to WS events for toasts (complete/error notifications)
  useEffect(() => {
    const unsub = stream.on((d) => {
      if (d.type === 'complete') { toast.ok('Download complete', (d.title as string)||''); try { playNotifySound() } catch {} }
      else if (d.type === 'error') { toast.err('Download failed', ((d.error as string)||'Unknown error').slice(0,80)) }
    })
    return unsub
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { scheduleFetch(url, batchMode) }, [url, batchMode]) // eslint-disable-line

  const handlePaste = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (!text.trim()) { toast.warn('Clipboard empty','Nothing to paste'); return }
      if (!text.startsWith('http')) { toast.warn('Not a URL','Clipboard does not contain a link'); return }
      const t = text.trim(); setUrl(t)
      if (batchMode) setBText(p => p ? p+'\n'+t : t)
      else doFetch(t).then(res => { if (res?.bestQuality) setSelQ(res.bestQuality) })
    } catch { toast.err('Paste failed','Allow clipboard access in browser settings') }
  }, [batchMode, doFetch])

  const handleDownload = useCallback(async () => {
    const u = url.trim()
    if (!u) { toast.err('No URL','Paste a video URL first'); return }
    if (!u.startsWith('http')) { toast.err('Invalid URL','URL must start with http or https'); return }
    const trim = trimOpen && trimEnd > 0 ? { start:String(Math.round(trimStart)), end:String(Math.round(trimEnd)) } : null
    let queued = 0
    for (const task of tasks) {
      try {
        const r = await fetch(`${API_BASE}/api/download`, {
          method:'POST', headers:{'Content-Type':'application/json'},
          body: JSON.stringify({ url:u, quality:selQ, audio_only:task==='audio',
            thumbnail_only:task==='thumb', subtitles:task==='subs', task, turbo, no_watermark:noWM,
            trim: task==='video' ? trim : null }),
        })
        if (!r.ok) throw new Error(`Server error ${r.status}`)
        const data = await r.json()
        if (data.job_id) {
          addJob({ id:data.job_id, url:u, title:videoInfo?.title||u, thumbnail:videoInfo?.thumbnail||'',
            status:'pending', progress:0, speed:'', eta:'', quality:selQ, audio_only:task==='audio', task })
          queued++
        } else if (data.error) { toast.err('Queue failed', data.error) }
      } catch(e:any) {
        toast.err('Download failed',
          e?.message?.includes('Failed to fetch') ? 'Cannot reach server — is the Python backend running?' : e?.message||'Unknown error')
      }
    }
    if (queued > 0) { toast.ok(queued>1?`${queued} downloads queued`:'Added to queue',(videoInfo?.title||u).slice(0,60)); setUrl(''); clearInfo() }
  }, [url, tasks, selQ, turbo, noWM, trimOpen, trimStart, trimEnd, videoInfo, addJob, clearInfo])

  const handleBatch = useCallback(async () => {
    const urls = batchText.split('\n').map(u=>u.trim()).filter(u=>u.startsWith('http'))
    if (!urls.length) { toast.err('No valid URLs','Paste URLs starting with http, one per line'); return }
    try {
      const r = await fetch(`${API_BASE}/api/download/batch`, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ urls, quality:selQ, audio_only:tasks.includes('audio'), subtitles:tasks.includes('subs'), turbo }),
      })
      if (!r.ok) throw new Error(`Server error ${r.status}`)
      const d = await r.json(); if (d.error) throw new Error(d.error)
      toast.ok(`${d.count||urls.length} downloads queued`); setBText('')
    } catch(e:any) {
      toast.err('Batch failed', e?.message?.includes('Failed to fetch') ? 'Cannot reach server' : e?.message||'Unknown error')
    }
  }, [batchText, selQ, tasks, turbo])

  const handleRetry = useCallback(async (job: Job) => {
    try {
      const r = await fetch(`${API_BASE}/api/download`, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ url:job.url, quality:job.quality, audio_only:job.audio_only, task:job.task, turbo:false }),
      })
      if (!r.ok) throw new Error(`Server error ${r.status}`)
      const data = await r.json()
      if (data.job_id) {
        replaceJob(job.id, { ...job, id:data.job_id, status:'pending', progress:0, speed:'', eta:'', error:null })
        toast.info('Retrying download', job.title?.slice(0,50)||job.url)
      }
    } catch(e:any) { toast.err('Retry failed', (e as any)?.message||'Unknown error') }
  }, [replaceJob])

  const handlePauseAll  = async () => { if (!activeCount) { toast.warn('Nothing active',''); return } try { await api.pauseAll();  toast.info(`Paused ${activeCount}`) }  catch { toast.err('Pause failed','') } }
  const handleResumeAll = async () => { if (!pausedCount) { toast.warn('Nothing paused',''); return } try { await api.resumeAll(); toast.info(`Resumed ${pausedCount}`) } catch { toast.err('Resume failed','') } }
  const handleStopAll   = async () => { if (!activeCount&&!pausedCount) { toast.warn('Nothing running',''); return } try { await api.stopAll(); toast.warn('Stopped all downloads') } catch { toast.err('Stop failed','') } }
  const handleClearDone = async () => { if (!doneCount) { toast.info('Queue clean',''); return } try { await api.removeCompleted(); toast.info(`Cleared ${doneCount}`) } catch { toast.err('Clear failed','') } }

  const serverOk = connState !== 'disconnected'

  return (
    <>
    <div style={{ flex:1, display:'flex', flexDirection:'column', overflow:'hidden', background:'var(--c-base)' }}>
      <Toasts list={toast.list}/>

      {!serverOk && (
        <div style={{ background:'var(--c-red-bg)', borderBottom:'1px solid rgba(242,95,92,.3)', padding:'8px 20px', display:'flex', alignItems:'center', gap:8 }}>
          <AlertCircle size={13} color="var(--c-red)"/>
          <span style={{ fontSize:12, color:'var(--c-red)', fontWeight:500 }}>Python server is offline — </span>
          <span style={{ fontSize:12, color:'var(--c-red)', opacity:.8 }}>
            run <code style={{ background:'rgba(0,0,0,.3)', padding:'1px 5px', borderRadius:4 }}>python server/main.py</code> from the backend folder
          </span>
          <button onClick={() => fetch(`${API_BASE}/api/status`).catch(() => {})}
            style={{ marginLeft:'auto', fontSize:11, color:'var(--c-red)', background:'none',
              border:'1px solid rgba(242,95,92,.4)', borderRadius:5, padding:'2px 8px', cursor:'pointer' }}>Retry</button>
        </div>
      )}

      <div style={{ padding:'20px 20px 0', flexShrink:0 }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:14 }}>
          <div>
            <h1 style={{ fontSize:18, fontWeight:700, color:'var(--c-text1)', letterSpacing:'-0.01em' }}>Downloader</h1>
            <p style={{ fontSize:12, color:'var(--c-text3)', marginTop:1 }}>YouTube \u00b7 TikTok \u00b7 Instagram \u00b7 Facebook \u00b7 Twitter \u00b7 Reddit \u00b7 1000+ sites</p>
          </div>
          <div style={{ display:'flex', alignItems:'center', gap:8 }}>
            <ConnBadge state={connState}/>
            <div style={{ display:'flex', gap:4, background:'var(--c-surface)', border:'1px solid var(--c-line)', borderRadius:8, padding:3 }}>
              {[{k:false,l:'Single'},{k:true,l:'Batch'}].map(m => (
                <button key={String(m.k)} onClick={() => setBatch(m.k)}
                  style={{ padding:'4px 12px', borderRadius:6, border:'none', cursor:'pointer', fontSize:12, fontWeight:500, transition:'all .15s',
                    background:batchMode===m.k?'var(--c-surface3)':'transparent', color:batchMode===m.k?'var(--c-text1)':'var(--c-text3)' }}>
                  {m.l}
                </button>
              ))}
            </div>
          </div>
        </div>

        {!batchMode ? (
          <div style={{ display:'flex', alignItems:'center', background:'var(--c-surface)', marginBottom:12,
            border:`1px solid ${focused?'var(--c-accent)':'var(--c-line2)'}`, borderRadius:10, transition:'border-color .15s, box-shadow .15s',
            boxShadow:focused?'0 0 0 3px var(--c-accent-bg)':'none' }}>
            <button onClick={handlePaste} title="Paste from clipboard"
              style={{ padding:'0 10px', height:44, display:'flex', alignItems:'center', background:'transparent', border:'none', cursor:'pointer',
                color:'var(--c-text4)', borderRight:'1px solid var(--c-line)', borderRadius:'10px 0 0 10px', transition:'color .1s' }}
              onMouseEnter={e => (e.currentTarget as HTMLElement).style.color='var(--c-text1)'}
              onMouseLeave={e => (e.currentTarget as HTMLElement).style.color='var(--c-text4)'}>
              {fetchingQ ? <Loader size={14} style={{ animation:'spin .8s linear infinite' }}/> : <Clipboard size={14}/>}
            </button>
            <input value={url} onChange={e => setUrl(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
              onKeyDown={e => e.key==='Enter' && handleDownload()}
              placeholder="Paste URL \u2014 YouTube, TikTok, Instagram, Facebook\u2026"
              style={{ flex:1, height:44, background:'transparent', border:'none', color:'var(--c-text1)', outline:'none', fontSize:13, padding:'0 10px' }}/>
            {url && (
              <div style={{ display:'flex', alignItems:'center', gap:5, padding:'0 8px', flexShrink:0 }}>
                <button onClick={() => { setUrl(''); clearInfo() }} style={{ width:22, height:22, display:'flex', alignItems:'center', justifyContent:'center', borderRadius:4, border:'none', background:'transparent', cursor:'pointer', color:'var(--c-text4)' }}><X size={12}/></button>
                <button onClick={() => doFetch(url).then(res => { if (res?.bestQuality) setSelQ(res.bestQuality) })}
                  style={{ padding:'5px 10px', borderRadius:7, border:'1px solid var(--c-line2)', background:'transparent', color:'var(--c-text2)', cursor:'pointer', fontSize:11, display:'flex', alignItems:'center', gap:4 }}>Preview</button>
                <button onClick={handleDownload}
                  style={{ padding:'5px 14px', borderRadius:7, border:'none', background:'var(--c-accent)', color:'#fff', cursor:'pointer', fontSize:12, fontWeight:600, display:'flex', alignItems:'center', gap:5 }}>
                  <Download size={13}/> Download
                </button>
              </div>
            )}
            {!url && (
              <button onClick={handlePaste}
                style={{ padding:'0 12px', height:44, display:'flex', alignItems:'center', gap:5, background:'transparent', border:'none', cursor:'pointer', color:'var(--c-text4)', fontSize:11, flexShrink:0, borderRadius:'0 10px 10px 0' }}>
                <Clipboard size={11}/> Paste
              </button>
            )}
          </div>
        ) : (
          <div style={{ marginBottom:12 }}>
            <textarea value={batchText} onChange={e => setBText(e.target.value)} rows={4}
              placeholder={"Paste URLs, one per line:\nhttps://youtube.com/watch?v=...\nhttps://tiktok.com/@user/video/..."}
              style={{ width:'100%', background:'var(--c-surface)', border:'1px solid var(--c-line2)', borderRadius:10, padding:'10px 14px',
                color:'var(--c-text1)', outline:'none', fontSize:12, fontFamily:'var(--font)', resize:'none', transition:'border-color .15s' }}
              onFocus={e => e.target.style.borderColor='var(--c-accent)'} onBlur={e => e.target.style.borderColor='var(--c-line2)'}/>
            <div style={{ display:'flex', alignItems:'center', gap:6, marginTop:6 }}>
              <span style={{ fontSize:11, color:'var(--c-text4)', marginRight:'auto' }}>
                {batchText.split('\n').filter(u=>u.trim().startsWith('http')).length} valid URLs
              </span>
              <button onClick={handlePaste} style={{ padding:'4px 10px', borderRadius:6, border:'1px solid var(--c-line2)', background:'transparent', color:'var(--c-text3)', cursor:'pointer', fontSize:11, display:'flex', alignItems:'center', gap:4 }}><Clipboard size={11}/> Paste</button>
              <button onClick={() => setBText('')} style={{ padding:'4px 10px', borderRadius:6, border:'1px solid var(--c-line2)', background:'transparent', color:'var(--c-text3)', cursor:'pointer', fontSize:11 }}>Clear</button>
              <button onClick={handleBatch} style={{ padding:'5px 14px', borderRadius:7, border:'none', background:'var(--c-accent)', color:'#fff', cursor:'pointer', fontSize:12, fontWeight:600, display:'flex', alignItems:'center', gap:5 }}><Download size={13}/> Download All</button>
            </div>
          </div>
        )}

        {fetchErr && (
          <div style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 12px', background:'var(--c-red-bg)', border:'1px solid rgba(242,95,92,.2)', borderRadius:8, marginBottom:10 }}>
            <AlertCircle size={13} color="var(--c-red)" style={{ flexShrink:0 }}/>
            <span style={{ fontSize:12, color:'var(--c-red)', flex:1 }}>{fetchErr}</span>
            <button onClick={() => setFetchErr(null)} style={{ background:'none', border:'none', cursor:'pointer', color:'var(--c-red)' }}><X size={12}/></button>
          </div>
        )}

        {videoInfo && (
          <InfoCard
            info={videoInfo} selQ={selQ} onQ={setSelQ}
            aspect={aspect} platform={platform}
            noWm={noWM} onNoWm={setNoWM}
            showQualities={tasks.includes('video')}
            onDismiss={() => { setVI(null); setFetchErr(null) }}
          />
        )}

        <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap', paddingBottom:12, borderBottom:'1px solid var(--c-line)' }}>
          <div style={{ display:'flex', gap:4 }}>
            {TASKS.map(t => (
              <button key={t.key}
                onClick={() => setTasks(p => p.includes(t.key) ? (p.length>1 ? p.filter(x=>x!==t.key) : p) : [...p,t.key])}
                style={{ display:'flex', alignItems:'center', gap:5, padding:'4px 10px', borderRadius:6, cursor:'pointer', fontSize:11, fontWeight:500, transition:'all .12s',
                  border:`1px solid ${tasks.includes(t.key)?'var(--c-accent)':'var(--c-line2)'}`,
                  background:tasks.includes(t.key)?'var(--c-accent-bg)':'transparent',
                  color:tasks.includes(t.key)?'var(--c-accent2)':'var(--c-text3)' }}>
                {t.icon}{t.label}
              </button>
            ))}
          </div>
          <div style={{ width:1, height:14, background:'var(--c-line)' }}/>
          <button onClick={() => setTurbo(v=>!v)}
            style={{ display:'flex', alignItems:'center', gap:5, padding:'4px 10px', borderRadius:6, cursor:'pointer', fontSize:11, fontWeight:500, transition:'all .12s',
              border:`1px solid ${turbo?'var(--c-amber)':'var(--c-line2)'}`,
              background:turbo?'var(--c-amber-bg)':'transparent', color:turbo?'var(--c-amber)':'var(--c-text3)' }}>
            <Zap size={11}/>{turbo?'Turbo \u00d716':'Standard'}
          </button>
          {tasks.includes('video') && (
            <button onClick={() => setTrimOpen(v=>!v)}
              style={{ display:'flex', alignItems:'center', gap:5, padding:'4px 10px', borderRadius:6, cursor:'pointer', fontSize:11, fontWeight:500, transition:'all .12s',
                border:`1px solid ${trimOpen?'var(--c-accent)':'var(--c-line2)'}`,
                background:trimOpen?'var(--c-accent-bg)':'transparent', color:trimOpen?'var(--c-accent2)':'var(--c-text3)' }}>
              <Scissors size={11}/>Trim
              {trimOpen && trimEnd>0 && <span style={{ fontSize:10, opacity:.7 }}>{hms(trimEnd-trimStart)}</span>}
            </button>
          )}
          <div style={{ flex:1 }}/>
          <button onClick={() => toast.info('Change save folder','Go to Settings \u2192 Download \u2192 Save Directory')}
            style={{ display:'flex', alignItems:'center', gap:5, padding:'4px 10px', borderRadius:6, cursor:'pointer', fontSize:11,
              border:'1px solid var(--c-line)', background:'transparent', color:'var(--c-text4)', transition:'all .12s' }}>
            <Folder size={11}/>~/Downloads
          </button>
        </div>

        {trimOpen && (
          <div style={{ padding:'10px 0', borderBottom:'1px solid var(--c-line)' }}>
            {videoInfo?.duration ? (
              <div style={{ display:'flex', alignItems:'center', gap:12 }}>
                <Scissors size={11} color="var(--c-text4)"/>
                <span style={{ fontSize:11, color:'var(--c-text3)', flexShrink:0 }}>
                  {hms(trimStart)} \u2192 {hms(trimEnd>0?trimEnd:videoInfo.duration)} ({hms((trimEnd>0?trimEnd:videoInfo.duration)-trimStart)} clip)
                </span>
                <input type="range" min={0} max={videoInfo.duration} value={trimStart} onChange={e=>setTrimStart(Number(e.target.value))} style={{ flex:1, accentColor:'var(--c-accent)' } as any}/>
                <input type="range" min={0} max={videoInfo.duration} value={trimEnd>0?trimEnd:videoInfo.duration} onChange={e=>setTrimEnd(Number(e.target.value))} style={{ flex:1, accentColor:'var(--c-accent)' } as any}/>
                <button onClick={() => { setTrimStart(0); setTrimEnd(0) }} style={{ fontSize:11, color:'var(--c-text4)', background:'none', border:'none', cursor:'pointer', flexShrink:0 }}>Reset</button>
              </div>
            ) : (
              <p style={{ fontSize:11, color:'var(--c-text4)', display:'flex', alignItems:'center', gap:5 }}><Scissors size={11}/> Fetch video first to use trim</p>
            )}
          </div>
        )}
      </div>

      <div style={{ flex:1, overflowY:'auto', padding:'12px 20px' }}>
        {jobs.length > 0 && (
          <div style={{ display:'flex', alignItems:'center', gap:5, marginBottom:10, flexWrap:'wrap' }}>
            <span style={{ fontSize:11, color:'var(--c-text4)', marginRight:2 }}>
              {activeCount>0&&`${activeCount} active`}{pausedCount>0&&` \u00b7 ${pausedCount} paused`}{doneCount>0&&` \u00b7 ${doneCount} done`}
            </span>
            <div style={{ flex:1 }}/>
            {activeCount>0 && <button onClick={handlePauseAll}  style={qBtn()}><PauseCircle size={11}/> Pause All</button>}
            {pausedCount>0 && <button onClick={handleResumeAll} style={qBtn()}><PlayCircle  size={11}/> Resume All</button>}
            {(activeCount>0||pausedCount>0) && <button onClick={handleStopAll}  style={qBtn('var(--c-red-bg)','rgba(242,95,92,.3)','var(--c-red)')}><StopCircle size={11}/> Stop All</button>}
            {doneCount>0 && <button onClick={handleClearDone} style={qBtn()}><Trash2 size={11}/> Clear Done</button>}
          </div>
        )}
        {jobs.length === 0 ? (
          <div style={{ display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', height:200, gap:10 }}>
            <div style={{ width:48, height:48, borderRadius:12, background:'var(--c-surface2)', display:'flex', alignItems:'center', justifyContent:'center' }}>
              <Download size={22} color="var(--c-text4)"/>
            </div>
            <p style={{ fontSize:13, color:'var(--c-text3)', fontWeight:500 }}>No active downloads</p>
            <p style={{ fontSize:11, color:'var(--c-text4)' }}>{serverOk?'Paste a URL above and press Download or Enter':'Start the Python server first'}</p>
          </div>
        ) : (
          jobs.map(job => <JobRow key={job.id} job={job} onOpenProps={() => setPropJob(job)} onRetry={handleRetry}/>)
        )}
      </div>
    </div>
    <PropertiesModal job={propJob} onClose={() => setPropJob(null)}/>
    </>
  )
}
