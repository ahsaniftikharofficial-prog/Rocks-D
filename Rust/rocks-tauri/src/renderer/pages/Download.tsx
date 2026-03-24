import { useState, useEffect, useRef, useCallback } from 'react'
import {
  Download, Link, Zap, Music, Image, FileText,
  Scissors, Folder, X, Pause, Play, StopCircle,
  PauseCircle, PlayCircle, Layers, List, Loader,
  Clock, Eye, ChevronDown, CheckCircle
} from 'lucide-react'
import { api } from '../lib/api'

// ── Types ──────────────────────────────────────────────────────────────────────
interface Quality { label:string; height:number; fps?:number|null; size?:number; size_str?:string }
interface VideoInfo {
  url:string; title:string; thumbnail:string; uploader:string
  view_count?:number|null; upload_date?:string|null
  duration?:number|null; duration_str?:string
  qualities:Quality[]; is_quick?:boolean
}
interface Job {
  id:string; url:string; title:string; thumbnail:string
  status:'pending'|'downloading'|'complete'|'error'|'paused'|'cancelled'
  progress:number; speed:string; eta:string; quality:string
  audio_only:boolean; task:string; error?:string|null; file_path?:string|null
}
const API = 'http://localhost:7433'
const HEIGHTS = [2160,1440,1080,720,480,360,240,144]
const H_LABEL: Record<number,string> = {2160:'4K',1440:'1440p',1080:'1080p',720:'720p',480:'480p',360:'360p',240:'240p',144:'144p'}

// ── Helpers ────────────────────────────────────────────────────────────────────
const hms = (s:number) => {
  s = Math.round(s)
  const h=Math.floor(s/3600),m=Math.floor((s%3600)/60),ss=s%60
  return h>0?`${h}:${String(m).padStart(2,'0')}:${String(ss).padStart(2,'0')}`:`${m}:${String(ss).padStart(2,'0')}`
}
const fmtViews = (n?:number|null) => {
  if(!n)return''
  if(n>=1e6)return`${(n/1e6).toFixed(1)}M views`
  if(n>=1e3)return`${Math.round(n/1e3)}K views`
  return`${n} views`
}

// ── Toast ──────────────────────────────────────────────────────────────────────
interface Toast { id:number; type:'ok'|'err'|'info'; title:string; msg:string }
function useToast() {
  const [list,set]=useState<Toast[]>([])
  const add=useCallback((type:Toast['type'],title:string,msg='')=>{
    const id=Date.now(); set(p=>[...p,{id,type,title,msg}])
    setTimeout(()=>set(p=>p.filter(t=>t.id!==id)),4200)
  },[])
  return { list, ok:(t:string,m?:string)=>add('ok',t,m||''), err:(t:string,m?:string)=>add('err',t,m||''), info:(t:string,m?:string)=>add('info',t,m||'') }
}

// ── Toast Renderer ─────────────────────────────────────────────────────────────
function Toasts({list}:{list:Toast[]}) {
  const col = {ok:'var(--c-green)',err:'var(--c-red)',info:'var(--c-accent)'}
  return (
    <div style={{position:'fixed',bottom:20,right:20,zIndex:9999,display:'flex',flexDirection:'column',gap:8}}>
      {list.map(t=>(
        <div key={t.id} className="toast animate-down">
          <div style={{width:3,height:36,borderRadius:2,background:col[t.type],flexShrink:0}}/>
          <div>
            <p style={{fontSize:13,fontWeight:600,color:'var(--c-text1)'}}>{t.title}</p>
            {t.msg&&<p style={{fontSize:12,color:'var(--c-text2)',marginTop:2}}>{t.msg}</p>}
          </div>
        </div>
      ))}
    </div>
  )
}

// ── Video Info Card ────────────────────────────────────────────────────────────
function InfoCard({info,selQ,onQ,loading}:{info:VideoInfo;selQ:string;onQ:(q:string)=>void;loading:boolean}) {
  const selQobj = info.qualities.find(q=>q.label===selQ)
  return (
    <div style={{
      background:'var(--c-surface)',border:'1px solid var(--c-line2)',
      borderRadius:12,overflow:'hidden',marginBottom:12,
    }} className="animate-in">
      <div style={{display:'flex',gap:12,padding:'12px 14px'}}>
        {/* Thumbnail */}
        <div style={{width:96,height:54,borderRadius:6,overflow:'hidden',flexShrink:0,background:'var(--c-surface3)'}}>
          {info.thumbnail
            ? <img src={info.thumbnail} alt="" style={{width:'100%',height:'100%',objectFit:'cover'}}/>
            : <div style={{width:'100%',height:'100%',display:'flex',alignItems:'center',justifyContent:'center'}}>
                <Image size={18} color="var(--c-text4)"/>
              </div>
          }
        </div>
        {/* Info */}
        <div style={{flex:1,minWidth:0}}>
          <p style={{fontSize:13,fontWeight:600,color:'var(--c-text1)',marginBottom:3,
            overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
            {info.title||'Fetching title…'}
          </p>
          <div style={{display:'flex',alignItems:'center',gap:8,fontSize:11,color:'var(--c-text3)'}}>
            {info.uploader&&<span>{info.uploader}</span>}
            {info.view_count&&<><span>·</span><span>{fmtViews(info.view_count)}</span></>}
            {info.duration_str&&<><span>·</span><Clock size={11}/><span>{info.duration_str}</span></>}
          </div>
        </div>
      </div>

      {/* Quality pills */}
      <div style={{padding:'0 14px 12px',display:'flex',gap:5,flexWrap:'wrap',alignItems:'center'}}>
        {loading ? (
          <>
            <div className="skel" style={{width:38,height:28}}/>
            <div className="skel" style={{width:46,height:28}}/>
            <div className="skel" style={{width:42,height:28}}/>
            <span style={{fontSize:11,color:'var(--c-text4)',marginLeft:4}}>Loading qualities…</span>
          </>
        ) : info.qualities.length > 0 ? (
          info.qualities.map(q=>(
            <button key={q.label} onClick={()=>onQ(q.label)}
              className={`q-pill ${selQ===q.label?'active':''}`}>
              <span>{q.label}{q.fps&&q.fps>=60?` ${q.fps}`:''}</span>
              {q.size_str&&selQ===q.label&&(
                <span style={{fontSize:9,opacity:.65}}>{q.size_str}</span>
              )}
            </button>
          ))
        ) : (
          <span style={{fontSize:11,color:'var(--c-text4)'}}>No qualities found</span>
        )}

        {selQobj?.size_str&&(
          <span style={{marginLeft:'auto',fontSize:11,color:'var(--c-text3)',
            background:'var(--c-surface3)',padding:'3px 8px',borderRadius:6}}>
            ~{selQobj.size_str}
          </span>
        )}
      </div>
    </div>
  )
}

// ── Job Row ────────────────────────────────────────────────────────────────────
function JobRow({job}:{job:Job}) {
  const isPending  = job.status==='pending'
  const isActive   = job.status==='downloading'
  const isPaused   = job.status==='paused'
  const isDone     = job.status==='complete'
  const isError    = job.status==='error'
  const isCancelled= job.status==='cancelled'

  const pct = isDone ? 100 : Math.round(job.progress||0)

  const statusBadge = () => {
    if(isPending)  return <span className="badge badge-muted">Starting…</span>
    if(isActive)   return <span className="badge badge-accent">Downloading</span>
    if(isPaused)   return <span className="badge badge-amber">Paused</span>
    if(isDone)     return <span className="badge badge-green">Done</span>
    if(isError)    return <span className="badge badge-red">Error</span>
    if(isCancelled)return <span className="badge badge-muted">Cancelled</span>
    return null
  }

  return (
    <div className="job-card animate-in" style={{marginBottom:6}}>
      <div style={{display:'flex',alignItems:'center',gap:10}}>
        {/* Thumb */}
        <div style={{width:48,height:30,borderRadius:5,overflow:'hidden',
          flexShrink:0,background:'var(--c-surface3)',position:'relative'}}>
          {job.thumbnail
            ? <img src={job.thumbnail} alt="" style={{width:'100%',height:'100%',objectFit:'cover'}}/>
            : <div style={{width:'100%',height:'100%',display:'flex',alignItems:'center',justifyContent:'center'}}>
                <Download size={13} color="var(--c-text4)"/>
              </div>
          }
          {isPending&&(
            <div style={{position:'absolute',inset:0,background:'rgba(0,0,0,.6)',
              display:'flex',alignItems:'center',justifyContent:'center'}}>
              <Loader size={12} color="var(--c-accent2)"
                style={{animation:'spin .8s linear infinite'}}/>
            </div>
          )}
        </div>

        {/* Title + meta */}
        <div style={{flex:1,minWidth:0}}>
          <p style={{fontSize:12,fontWeight:500,color:'var(--c-text1)',
            overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',marginBottom:3}}>
            {job.title||job.url}
          </p>
          <div style={{display:'flex',alignItems:'center',gap:6}}>
            {statusBadge()}
            {job.quality&&<span style={{fontSize:10,color:'var(--c-text3)'}}>{job.quality}</span>}
            {isActive&&job.speed&&<span style={{fontSize:10,color:'var(--c-text3)'}}>{job.speed}</span>}
            {isActive&&job.eta&&<span style={{fontSize:10,color:'var(--c-text4)'}}>ETA {job.eta}</span>}
            {isError&&job.error&&(
              <span style={{fontSize:10,color:'var(--c-red)',overflow:'hidden',
                textOverflow:'ellipsis',whiteSpace:'nowrap',maxWidth:200}}>
                {job.error.slice(0,80)}
              </span>
            )}
          </div>
        </div>

        {/* Progress pct */}
        {(isActive||isPaused)&&(
          <span style={{fontSize:12,fontWeight:600,color:'var(--c-text2)',
            minWidth:36,textAlign:'right',flexShrink:0}}>
            {pct}%
          </span>
        )}

        {/* Controls */}
        <div style={{display:'flex',alignItems:'center',gap:2,flexShrink:0}}>
          {isActive&&(
            <button className="btn-icon btn" title="Pause"
              onClick={()=>api.pauseJob(job.id)}>
              <Pause size={13}/>
            </button>
          )}
          {isPaused&&(
            <button className="btn-icon btn" title="Resume"
              onClick={()=>api.resumeJob(job.id)}>
              <Play size={13}/>
            </button>
          )}
          {(isActive||isPaused)&&(
            <button className="btn-icon btn" title="Stop"
              style={{color:'var(--c-red)'}}
              onClick={()=>api.cancelJob(job.id)}>
              <StopCircle size={13}/>
            </button>
          )}
          {(isDone||isError||isCancelled)&&(
            <button className="btn-icon btn" title="Remove"
              onClick={()=>api.clearJob(job.id)}>
              <X size={13}/>
            </button>
          )}
          {isDone&&job.file_path&&(
            <button className="btn-icon btn" title="Reveal in Explorer"
              onClick={()=>(window as any).electron?.showItemInFolder?.(job.file_path!)}>
              <Folder size={13}/>
            </button>
          )}
        </div>
      </div>

      {/* Progress bar */}
      {!isCancelled&&(
        <div style={{marginTop:8}}>
          <div className="progress-track" style={{height:3}}>
            <div className={`progress-fill ${isDone?'done':isError?'error':isPaused?'paused':''}`}
              style={{width:`${pct}%`}}/>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Task Toggle ────────────────────────────────────────────────────────────────
const TASKS = [
  {key:'video', icon:<Download size={12}/>,  label:'Video'},
  {key:'audio', icon:<Music size={12}/>,     label:'Audio'},
  {key:'thumb', icon:<Image size={12}/>,     label:'Thumbnail'},
  {key:'subs',  icon:<FileText size={12}/>,  label:'Subtitles'},
]

// ── Main Page ──────────────────────────────────────────────────────────────────
export default function DownloadPage() {
  const toast = useToast()
  const [url,        setUrl]       = useState('')
  const [batchMode,  setBatch]     = useState(false)
  const [batchText,  setBText]     = useState('')
  const [tasks,      setTasks]     = useState<string[]>(['video'])
  const [selQ,       setSelQ]      = useState('1080p')
  const [turbo,      setTurbo]     = useState(false)
  const [trimOpen,   setTrimOpen]  = useState(false)
  const [trimStart,  setTrimStart] = useState(0)
  const [trimEnd,    setTrimEnd]   = useState(0)
  const [videoInfo,  setVI]        = useState<VideoInfo|null>(null)
  const [fetchingQ,  setFQ]        = useState(false)
  const [fetchingD,  setFD]        = useState(false)
  const [jobs,       setJobs]      = useState<Job[]>([])
  const [focused,    setFocused]   = useState(false)
  const fetchRef = useRef<ReturnType<typeof setTimeout>>()

  // WebSocket
  useEffect(() => {
    const ws = new WebSocket('ws://localhost:7433/ws')
    ws.onmessage = ev => {
      try {
        const d = JSON.parse(ev.data)
        if (d.type==='job_state') {
          setJobs(p=>{
            const ex=p.find(j=>j.id===d.job?.id)
            return ex ? p.map(j=>j.id===d.job.id?{...j,...d.job}:j) : (d.job?[d.job,...p]:p)
          })
        } else if (d.type==='progress') {
          setJobs(p=>p.map(j=>j.id===d.job_id?{...j,
            progress:typeof d.progress==='number'?d.progress:j.progress,
            speed:d.speed||j.speed, eta:d.eta||j.eta,
            status:d.status||j.status}:j))
        } else if (d.type==='status') {
          setJobs(p=>p.map(j=>j.id===d.job_id?{...j,status:d.status||j.status}:j))
        } else if (d.type==='complete') {
          setJobs(p=>p.map(j=>j.id===d.job_id?{...j,status:'complete',progress:100,file_path:d.file_path||j.file_path}:j))
          toast.ok('Download complete', d.title||'')
        } else if (d.type==='error') {
          setJobs(p=>p.map(j=>j.id===d.job_id?{...j,status:'error',error:d.error}:j))
          toast.err('Download failed', d.error||'')
        } else if (d.type==='job_cleared') {
          setJobs(p=>p.filter(j=>j.id!==d.job_id))
        } else if (d.type==='queue_stopped') {
          setJobs(p=>p.map(j=>['downloading','paused','pending'].includes(j.status)?{...j,status:'cancelled'}:j))
        }
      } catch {}
    }
    fetch(`${API}/api/jobs`).then(r=>r.json()).then(d=>setJobs(d.jobs||[])).catch(()=>{})
    return () => ws.close()
  }, [])

  // Auto-fetch on URL input
  useEffect(() => {
    clearTimeout(fetchRef.current)
    if (!url.trim() || url.length < 15 || batchMode) { setVI(null); return }
    const isMedia = /youtube\.com|youtu\.be|vimeo|twitter|tiktok|instagram|twitch/.test(url)
    if (!isMedia) return
    fetchRef.current = setTimeout(() => doFetch(url), 600)
  }, [url, batchMode])

  const doFetch = async (u: string) => {
    setVI(null); setFQ(true); setTrimStart(0); setTrimEnd(0)
    const mode = (window as any).__rocksFetchMode || 'fast'
    // #region agent log
    fetch('http://127.0.0.1:7448/ingest/c5f92115-4f33-416f-8358-f216738f79f2',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'c92805'},body:JSON.stringify({sessionId:'c92805',runId:'initial',hypothesisId:'H3',location:'Rust/src/renderer/pages/Download.tsx:doFetch:start',message:'preview fetch started',data:{mode,urlLength:u.length},timestamp:Date.now()})}).catch(()=>{});
    // #endregion
    try {
      const r = await fetch(`${API}/api/info/quick?url=${encodeURIComponent(u)}`)
      if (!r.ok) throw new Error()
      const quick = await r.json()
      // #region agent log
      fetch('http://127.0.0.1:7448/ingest/c5f92115-4f33-416f-8358-f216738f79f2',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'c92805'},body:JSON.stringify({sessionId:'c92805',runId:'initial',hypothesisId:'H4',location:'Rust/src/renderer/pages/Download.tsx:doFetch:quick',message:'quick response received',data:{qualitiesCount:Array.isArray(quick?.qualities)?quick.qualities.length:-1,hasTitle:!!quick?.title},timestamp:Date.now()})}).catch(()=>{});
      // #endregion
      setVI(quick); setFQ(false)
      // Fallback path: if quick response has no qualities, ask a richer endpoint.
      // This handles mixed backend variants where /api/info/quick returns metadata only.
      if (!quick?.qualities?.length) {
        try {
          const r3 = await fetch(`${API}/api/info/full?url=${encodeURIComponent(u)}`)
          if (r3.ok) {
            const full = await r3.json()
            // #region agent log
            fetch('http://127.0.0.1:7448/ingest/c5f92115-4f33-416f-8358-f216738f79f2',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'c92805'},body:JSON.stringify({sessionId:'c92805',runId:'post-fix',hypothesisId:'H6',location:'Rust/src/renderer/pages/Download.tsx:doFetch:fullFallback',message:'full fallback response received',data:{qualitiesCount:Array.isArray(full?.qualities)?full.qualities.length:-1},timestamp:Date.now()})}).catch(()=>{});
            // #endregion
            if (full?.qualities?.length) setVI((p:any)=>p?{...p, qualities: full.qualities, duration: full.duration ?? p.duration, duration_str: full.duration_str || p.duration_str}:p)
          }
        } catch {}
      }
      if (quick.qualities?.length) {
        const pref = ['1080p','720p','4K','480p']
        const best = pref.find(p => quick.qualities.find((q:Quality)=>q.label===p))
        if (best) setSelQ(best)
      }
      if (mode === 'medium') {
        setFD(true)
        const r2 = await fetch(`${API}/api/info/medium?url=${encodeURIComponent(u)}`)
        if (r2.ok) {
          const d2 = await r2.json()
          if (d2.qualities?.length) setVI((p:any)=>p?{...p,qualities:d2.qualities}:p)
        }
        setFD(false)
      } else if (mode === 'full') {
        setFD(true)
        const r2 = await fetch(`${API}/api/info/full?url=${encodeURIComponent(u)}`)
        if (r2.ok) {
          const d2 = await r2.json()
          setVI(d2)
          if (d2.duration) setTrimEnd(d2.duration)
        }
        setFD(false)
      }
    } catch (e: any) {
      // #region agent log
      fetch('http://127.0.0.1:7448/ingest/c5f92115-4f33-416f-8358-f216738f79f2',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'c92805'},body:JSON.stringify({sessionId:'c92805',runId:'initial',hypothesisId:'H5',location:'Rust/src/renderer/pages/Download.tsx:doFetch:catch',message:'preview fetch error',data:{error:e?.message||'unknown'},timestamp:Date.now()})}).catch(()=>{});
      // #endregion
      setFQ(false); setFD(false)
    }
  }

  const toggleTask = (k: string) =>
    setTasks(p => p.includes(k) ? (p.length>1?p.filter(x=>x!==k):p) : [...p,k])

  const handleDownload = async () => {
    const u = url.trim()
    if (!u) { toast.err('No URL','Paste a video URL first'); return }
    const trim = trimOpen && trimEnd>0 ? {start:String(Math.round(trimStart)),end:String(Math.round(trimEnd))} : null
    for (const task of tasks) {
      try {
        const r = await fetch(`${API}/api/download`,{
          method:'POST', headers:{'Content-Type':'application/json'},
          body: JSON.stringify({url:u,quality:selQ,
            audio_only:task==='audio',thumbnail_only:task==='thumb',
            subtitles:task==='subs',task,turbo,
            trim:task==='video'?trim:null})
        })
        const data = await r.json()
        if (data.job_id) {
          setJobs(p=>[{id:data.job_id,url:u,title:videoInfo?.title||u,
            thumbnail:videoInfo?.thumbnail||'',status:'pending',progress:0,
            speed:'',eta:'',quality:selQ,audio_only:task==='audio',task},...p])
        }
      } catch {}
    }
    toast.ok('Added to queue', videoInfo?.title||u)
    setUrl(''); setVI(null)
  }

  const handleBatch = async () => {
    const urls = batchText.split('\n').map(u=>u.trim()).filter(Boolean)
    if (!urls.length) { toast.err('No URLs','Paste URLs, one per line'); return }
    const r = await fetch(`${API}/api/download/batch`,{
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({urls,quality:selQ,audio_only:tasks.includes('audio'),
        subtitles:tasks.includes('subs'),turbo})
    }).catch(()=>null)
    if (r?.ok) {
      const d = await r.json()
      toast.ok(`${d.count||urls.length} downloads queued`)
      setBText('')
    }
  }

  const activeCount = jobs.filter(j=>j.status==='downloading').length
  const pausedCount = jobs.filter(j=>j.status==='paused').length
  const hasActive   = activeCount > 0
  const hasPaused   = pausedCount > 0

  return (
    <div style={{flex:1,display:'flex',flexDirection:'column',overflow:'hidden',background:'var(--c-base)'}}>
      <Toasts list={toast.list}/>

      {/* ── Top panel ── */}
      <div style={{padding:'20px 20px 0',flexShrink:0}}>

        {/* Header */}
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:16}}>
          <div>
            <h1 style={{fontSize:18,fontWeight:700,color:'var(--c-text1)',letterSpacing:'-0.01em'}}>
              Downloader
            </h1>
            <p style={{fontSize:12,color:'var(--c-text3)',marginTop:2}}>
              YouTube · Instagram · TikTok · X · Reddit · 1000+ sites
            </p>
          </div>
          {/* Mode toggle */}
          <div style={{display:'flex',gap:4,background:'var(--c-surface)',
            border:'1px solid var(--c-line)',borderRadius:8,padding:3}}>
            {[{k:false,icon:<Link size={12}/>,l:'Single'},{k:true,icon:<Layers size={12}/>,l:'Batch'}].map(m=>(
              <button key={String(m.k)}
                onClick={()=>setBatch(m.k)}
                style={{
                  display:'flex',alignItems:'center',gap:5,padding:'4px 10px',
                  borderRadius:6,border:'none',cursor:'pointer',fontSize:12,fontWeight:500,
                  background:batchMode===m.k?'var(--c-surface3)':'transparent',
                  color:batchMode===m.k?'var(--c-text1)':'var(--c-text3)',
                  transition:'all .15s',
                }}>
                {m.icon}{m.l}
              </button>
            ))}
          </div>
        </div>

        {/* URL input */}
        {!batchMode ? (
          <div style={{
            display:'flex',alignItems:'center',gap:8,
            background:'var(--c-surface)',
            border:`1px solid ${focused?'var(--c-accent)':'var(--c-line2)'}`,
            borderRadius:10,padding:'0 12px',marginBottom:12,
            transition:'border-color .15s, box-shadow .15s',
            boxShadow: focused ? '0 0 0 3px var(--c-accent-bg)' : 'none',
          }}>
            {fetchingQ
              ? <Loader size={15} color="var(--c-accent)"
                  style={{animation:'spin .8s linear infinite',flexShrink:0}}/>
              : <Link size={15} color="var(--c-text4)" style={{flexShrink:0}}/>
            }
            <input
              value={url} onChange={e=>setUrl(e.target.value)}
              onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}
              onKeyDown={e=>e.key==='Enter'&&handleDownload()}
              placeholder="Paste URL and press Enter…"
              style={{
                flex:1,height:44,background:'transparent',border:'none',
                color:'var(--c-text1)',outline:'none',fontSize:13,
              }}
            />
            {url && (
              <div style={{display:'flex',alignItems:'center',gap:6,flexShrink:0}}>
                <button onClick={()=>doFetch(url)}
                  className="btn btn-ghost"
                  style={{padding:'4px 10px',fontSize:11,gap:4}}>
                  <Eye size={11}/> Preview
                </button>
                <button onClick={handleDownload}
                  className="btn btn-primary"
                  style={{padding:'6px 14px',fontSize:12}}>
                  <Download size={13}/> Download
                </button>
              </div>
            )}
          </div>
        ) : (
          <div style={{marginBottom:12}}>
            <textarea value={batchText} onChange={e=>setBText(e.target.value)}
              rows={4}
              placeholder={"Paste URLs, one per line:\nhttps://youtube.com/watch?v=...\nhttps://youtube.com/watch?v=..."}
              style={{
                width:'100%',background:'var(--c-surface)',border:'1px solid var(--c-line2)',
                borderRadius:10,padding:'10px 14px',color:'var(--c-text1)',outline:'none',
                fontSize:12,fontFamily:'var(--font)',resize:'none',
                transition:'border-color .15s',
              }}
              onFocus={e=>e.target.style.borderColor='var(--c-accent)'}
              onBlur={e=>e.target.style.borderColor='var(--c-line2)'}
            />
            <div style={{display:'flex',alignItems:'center',justifyContent:'flex-end',gap:6,marginTop:6}}>
              <span style={{fontSize:11,color:'var(--c-text4)',marginRight:'auto'}}>
                {batchText.split('\n').filter(u=>u.trim().startsWith('http')).length} URLs
              </span>
              <button onClick={()=>setBText('')} className="btn btn-ghost"
                style={{padding:'4px 10px',fontSize:11}}>Clear</button>
              <button onClick={handleBatch} className="btn btn-primary"
                style={{padding:'6px 14px',fontSize:12}}>
                <Download size={13}/> Download All
              </button>
            </div>
          </div>
        )}

        {/* Video info card */}
        {videoInfo && (
          <InfoCard info={videoInfo} selQ={selQ} onQ={setSelQ} loading={fetchingD}/>
        )}

        {/* Options row */}
        <div style={{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap',paddingBottom:12,
          borderBottom:'1px solid var(--c-line)'}}>

          {/* Task chips */}
          <div style={{display:'flex',gap:4}}>
            {TASKS.map(t=>(
              <button key={t.key} onClick={()=>toggleTask(t.key)}
                style={{
                  display:'flex',alignItems:'center',gap:5,padding:'4px 10px',
                  borderRadius:6,border:`1px solid ${tasks.includes(t.key)?'var(--c-accent)':'var(--c-line2)'}`,
                  background:tasks.includes(t.key)?'var(--c-accent-bg)':'transparent',
                  color:tasks.includes(t.key)?'var(--c-accent2)':'var(--c-text3)',
                  cursor:'pointer',fontSize:11,fontWeight:500,transition:'all .12s',
                }}>
                {t.icon}{t.label}
              </button>
            ))}
          </div>

          <div style={{width:1,height:16,background:'var(--c-line)',flexShrink:0}}/>

          {/* Engine */}
          <button onClick={()=>setTurbo(v=>!v)}
            style={{
              display:'flex',alignItems:'center',gap:5,padding:'4px 10px',
              borderRadius:6,border:`1px solid ${turbo?'var(--c-amber)':'var(--c-line2)'}`,
              background:turbo?'var(--c-amber-bg)':'transparent',
              color:turbo?'var(--c-amber)':'var(--c-text3)',
              cursor:'pointer',fontSize:11,fontWeight:500,transition:'all .12s',
            }}>
            <Zap size={11}/>{turbo?'Turbo ×16':'Standard'}
          </button>

          {/* Trim */}
          {tasks.includes('video')&&(
            <button onClick={()=>setTrimOpen(v=>!v)}
              style={{
                display:'flex',alignItems:'center',gap:5,padding:'4px 10px',
                borderRadius:6,border:`1px solid ${trimOpen?'var(--c-accent)':'var(--c-line2)'}`,
                background:trimOpen?'var(--c-accent-bg)':'transparent',
                color:trimOpen?'var(--c-accent2)':'var(--c-text3)',
                cursor:'pointer',fontSize:11,fontWeight:500,transition:'all .12s',
              }}>
              <Scissors size={11}/>Trim
              {trimOpen&&trimEnd>0&&(
                <span style={{fontSize:10,opacity:.7}}>{hms(trimEnd-trimStart)}</span>
              )}
            </button>
          )}
        </div>

        {/* Trim panel */}
        {trimOpen&&(
          <div style={{padding:'10px 0',borderBottom:'1px solid var(--c-line)'}} className="animate-down">
            {videoInfo?.duration ? (
              <div style={{display:'flex',alignItems:'center',gap:12}}>
                <span style={{fontSize:11,color:'var(--c-text3)',flexShrink:0}}>
                  <Scissors size={11}/> {hms(trimStart)} → {hms(trimEnd>0?trimEnd:videoInfo.duration||0)}
                  {' '}({hms((trimEnd>0?trimEnd:videoInfo.duration||0)-trimStart)} clip)
                </span>
                <input type="range" min={0} max={videoInfo.duration||0}
                  value={trimStart} onChange={e=>setTrimStart(Number(e.target.value))}
                  style={{flex:1,accentColor:'var(--c-accent)'}}/>
                <input type="range" min={0} max={videoInfo.duration||0}
                  value={trimEnd>0?trimEnd:videoInfo.duration||0}
                  onChange={e=>setTrimEnd(Number(e.target.value))}
                  style={{flex:1,accentColor:'var(--c-accent)'}}/>
                <button onClick={()=>{setTrimStart(0);setTrimEnd(0)}}
                  style={{fontSize:11,color:'var(--c-text4)',background:'none',border:'none',
                    cursor:'pointer',flexShrink:0}}>Reset</button>
              </div>
            ) : (
              <p style={{fontSize:11,color:'var(--c-text4)'}}>
                <Scissors size={11}/> Fetch a video first to use trim
              </p>
            )}
          </div>
        )}
      </div>

      {/* ── Job queue ── */}
      <div style={{flex:1,overflowY:'auto',padding:'12px 20px'}}>
        {jobs.length > 0 && (
          <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:10}}>
            <span style={{fontSize:11,color:'var(--c-text3)',fontWeight:500}}>
              {activeCount>0?`${activeCount} downloading`:'Queue'}
              {pausedCount>0?` · ${pausedCount} paused`:''}
            </span>
            <div style={{display:'flex',gap:4}}>
              {hasActive&&(
                <button onClick={()=>api.pauseAll().then(()=>toast.info('Paused all'))}
                  className="btn btn-ghost" style={{padding:'3px 9px',fontSize:11,gap:4}}>
                  <PauseCircle size={11}/>Pause All
                </button>
              )}
              {hasPaused&&(
                <button onClick={()=>api.resumeAll().then(()=>toast.info('Resumed all'))}
                  className="btn btn-ghost" style={{padding:'3px 9px',fontSize:11,gap:4}}>
                  <PlayCircle size={11}/>Resume All
                </button>
              )}
              {(hasActive||hasPaused)&&(
                <button onClick={()=>api.stopAll().then(()=>toast.info('Stopped all'))}
                  className="btn btn-danger" style={{padding:'3px 9px',fontSize:11,gap:4}}>
                  <StopCircle size={11}/>Stop All
                </button>
              )}
              <button onClick={()=>api.removeCompleted().then(()=>setJobs(p=>p.filter(j=>!['complete','error','cancelled'].includes(j.status))))}
                className="btn btn-ghost" style={{padding:'3px 9px',fontSize:11}}>
                Clear Done
              </button>
            </div>
          </div>
        )}

        {jobs.length === 0 ? (
          <div style={{display:'flex',flexDirection:'column',alignItems:'center',
            justifyContent:'center',height:200,gap:10}}>
            <div style={{width:48,height:48,borderRadius:12,
              background:'var(--c-surface2)',display:'flex',
              alignItems:'center',justifyContent:'center'}}>
              <Download size={20} color="var(--c-text4)"/>
            </div>
            <p style={{fontSize:13,color:'var(--c-text3)',fontWeight:500}}>No active downloads</p>
            <p style={{fontSize:11,color:'var(--c-text4)'}}>Paste a URL above and press Enter</p>
          </div>
        ) : (
          jobs.map(job => <JobRow key={job.id} job={job}/>)
        )}
      </div>
    </div>
  )
}
