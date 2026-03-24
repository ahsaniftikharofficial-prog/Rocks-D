const BASE = "http://localhost:7433/api"
const WS   = "ws://localhost:7433/ws"

export interface Job {
  id: string; url: string; title: string; task: string
  status: "pending"|"downloading"|"paused"|"cancelled"|"complete"|"error"
  progress: number; speed: string; eta: string; quality: string
  audio_only: boolean; file_path: string|null; error: string|null
}

export interface VideoInfo {
  url: string; title: string; thumbnail: string; uploader: string
  view_count: number|null; upload_date: string|null; duration: number|null
  duration_str: string; description: string; qualities: Quality[]; formats: string[]
}

export interface Quality { label: string; height: number; fps: number|null; ext: string }

export interface StartRequest {
  url: string; quality?: string; audio_only?: boolean; subtitles?: boolean
  thumbnail_only?: boolean; turbo?: boolean; trim?: { start: string; end?: string }
  task?: string
}

export interface BatchRequest {
  urls: string[]; quality?: string; audio_only?: boolean
  subtitles?: boolean; turbo?: boolean; task?: string
}

async function _post(path: string, body?: unknown) {
  const r = await fetch(BASE+path, {
    method:"POST", headers:{"Content-Type":"application/json"},
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}
async function _put(path: string, body?: unknown) {
  const r = await fetch(BASE+path, {
    method:"PUT", headers:{"Content-Type":"application/json"},
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}
async function _get(path: string) {
  const r = await fetch(BASE+path)
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}
async function _del(path: string) {
  const r = await fetch(BASE+path, {method:"DELETE"})
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}

export const api = {
  // Status
  status:            ()                         => _get("/status"),
  // Info
  getInfo:           (url: string)              => _get(`/info?url=${encodeURIComponent(url)}`),
  getInfoQuick:      (url: string)              => _get(`/info/quick?url=${encodeURIComponent(url)}`),
  getInfoFull:       (url: string)              => _get(`/info/full?url=${encodeURIComponent(url)}`),
  expandPlaylist:    (url: string)              => _get(`/playlist/expand?url=${encodeURIComponent(url)}`),
  // Downloads
  startDownload:     (req: StartRequest)        => _post("/download", req),
  startBatch:        (req: BatchRequest)        => _post("/download/batch", req),
  // Jobs
  getJobs:           ()                         => _get("/jobs"),
  pauseJob:          (id: string)               => _post(`/jobs/${id}/pause`),
  resumeJob:         (id: string)               => _post(`/jobs/${id}/resume`),
  cancelJob:         (id: string)               => _del(`/jobs/${id}`),
  clearJob:          (id: string)               => _del(`/jobs/${id}/clear`),
  revealJob:         (id: string)               => _post(`/jobs/${id}/reveal`),
  // Queue controls
  pauseAll:          ()                         => _post("/queue/pause-all"),
  resumeAll:         ()                         => _post("/queue/resume-all"),
  stopAll:           ()                         => _post("/queue/stop-all"),
  removeCompleted:   ()                         => _del("/queue/completed"),
  removeAll:         ()                         => _del("/queue/all"),
  // History
  getHistory:        ()                         => _get("/history"),
  clearHistory:      ()                         => _del("/history"),
  // Error center
  getErrors:         ()                         => _get("/errors"),
  clearErrors:       ()                         => _del("/errors"),
  // Settings
  getSettings:       ()                         => _get("/settings"),
  saveSettings:      (s: Record<string,unknown>) => _put("/settings", s),
  // Diagnostics
  getDiagnostics:    ()                         => _get("/diagnostics"),
  getDiagBundle:     ()                         => _get("/diagnostics/bundle"),
  // Speed / Resume
  getSpeedProfile:   ()                         => _get("/speed-profile"),
  getResumeMap:      ()                         => _get("/resume-map"),
  // Movies
  searchMovies:      (q: string)                => _get(`/movies/search?q=${encodeURIComponent(q)}`),
  getMovieSources:   (url: string)              => _get(`/movies/sources?url=${encodeURIComponent(url)}`),
}

type EvHandler = (e: Record<string,unknown>) => void
export class DownloadStream {
  private ws: WebSocket|null = null
  private handlers: EvHandler[] = []
  private timer: ReturnType<typeof setTimeout>|null = null

  connect() {
    if (this.ws?.readyState === WebSocket.OPEN) return
    try {
      this.ws = new WebSocket(WS)
      this.ws.onmessage = (e) => {
        try { const d=JSON.parse(e.data); this.handlers.forEach(h=>h(d)) } catch {}
      }
      this.ws.onclose = () => { this.timer=setTimeout(()=>this.connect(),2000) }
      this.ws.onerror = () => { this.ws?.close() }
    } catch { this.timer=setTimeout(()=>this.connect(),2000) }
  }
  on(h: EvHandler) { this.handlers.push(h); return ()=>{this.handlers=this.handlers.filter(x=>x!==h)} }
  ping() { if(this.ws?.readyState===WebSocket.OPEN) this.ws.send("ping") }
  disconnect() { if(this.timer) clearTimeout(this.timer); this.ws?.close(); this.ws=null }
}
export const stream = new DownloadStream()
