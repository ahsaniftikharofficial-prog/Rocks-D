import { API_BASE, WS_URL } from "./constants"
const BASE = API_BASE + "/api"
const WS   = WS_URL
export { API_BASE }

// ── Types ─────────────────────────────────────────────────────────────────────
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

// ── HTTP helpers ──────────────────────────────────────────────────────────────
async function _post(path: string, body?: unknown) {
  const r = await fetch(BASE + path, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}
async function _put(path: string, body?: unknown) {
  const r = await fetch(BASE + path, {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}
async function _get(path: string) {
  const r = await fetch(BASE + path)
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}
async function _del(path: string) {
  const r = await fetch(BASE + path, { method: "DELETE" })
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}

// ── API surface ───────────────────────────────────────────────────────────────
export const api = {
  status:          ()                          => _get("/status"),
  getInfo:         (url: string)               => _get(`/info?url=${encodeURIComponent(url)}`),
  getInfoQuick:    (url: string)               => _get(`/info/quick?url=${encodeURIComponent(url)}`),
  getInfoFull:     (url: string)               => _get(`/info/full?url=${encodeURIComponent(url)}`),
  expandPlaylist:  (url: string)               => _get(`/playlist/expand?url=${encodeURIComponent(url)}`),
  startDownload:   (req: StartRequest)         => _post("/download", req),
  startBatch:      (req: BatchRequest)         => _post("/download/batch", req),
  getJobs:         ()                          => _get("/jobs"),
  pauseJob:        (id: string)                => _post(`/jobs/${id}/pause`),
  resumeJob:       (id: string)                => _post(`/jobs/${id}/resume`),
  cancelJob:       (id: string)                => _del(`/jobs/${id}`),
  clearJob:        (id: string)                => _del(`/jobs/${id}/clear`),
  revealJob:       (id: string)                => _post(`/jobs/${id}/reveal`),
  pauseAll:        ()                          => _post("/queue/pause-all"),
  resumeAll:       ()                          => _post("/queue/resume-all"),
  stopAll:         ()                          => _post("/queue/stop-all"),
  removeCompleted: ()                          => _del("/queue/completed"),
  removeAll:       ()                          => _del("/queue/all"),
  getHistory:      ()                          => _get("/history"),
  clearHistory:    ()                          => _del("/history"),
  getErrors:       ()                          => _get("/errors"),
  clearErrors:     ()                          => _del("/errors"),
  getSettings:     ()                          => _get("/settings"),
  saveSettings:    (s: Record<string,unknown>) => _put("/settings", s),
  getDiagnostics:  ()                          => _get("/diagnostics"),
  getDiagBundle:   ()                          => _get("/diagnostics/bundle"),
  getSpeedProfile: ()                          => _get("/speed-profile"),
  getResumeMap:    ()                          => _get("/resume-map"),
  searchMovies:    (q: string)                 => _get(`/movies/search?q=${encodeURIComponent(q)}`),
  getMovieSources: (url: string)               => _get(`/movies/sources?url=${encodeURIComponent(url)}`),
}

// ── WebSocket stream singleton ────────────────────────────────────────────────
// One shared connection across the whole app. Route changes do NOT disconnect it.
// Reconnects with exponential back-off (1s → 2s → 4s → … cap 30s).
// Subscribers get every message regardless of when they attached.

type EvHandler = (e: Record<string, unknown>) => void

export class DownloadStream {
  private ws:       WebSocket | null = null
  private handlers: EvHandler[]      = []
  private timer:    ReturnType<typeof setTimeout> | null = null
  private attempt   = 0
  private stopped   = false

  connect() {
    if (this.stopped) return
    if (this.ws?.readyState === WebSocket.OPEN) return
    if (this.ws?.readyState === WebSocket.CONNECTING) return

    try {
      this.ws = new WebSocket(WS)

      this.ws.onopen = () => {
        this.attempt = 0   // reset back-off on successful connect
      }

      this.ws.onmessage = (e) => {
        try {
          const d = JSON.parse(e.data)
          this.handlers.forEach(h => h(d))
        } catch {}
      }

      this.ws.onclose = () => {
        if (this.stopped) return
        // Exponential back-off: 1s, 2s, 4s, 8s, 16s, 30s (cap)
        const delay = Math.min(1000 * Math.pow(2, this.attempt), 30_000)
        this.attempt++
        this.timer = setTimeout(() => this.connect(), delay)
      }

      this.ws.onerror = () => {
        // onerror always fires before onclose — just close to trigger reconnect
        this.ws?.close()
      }
    } catch {
      // new WebSocket() itself can throw in some environments
      const delay = Math.min(1000 * Math.pow(2, this.attempt), 30_000)
      this.attempt++
      this.timer = setTimeout(() => this.connect(), delay)
    }
  }

  /** Subscribe to all incoming messages. Returns an unsubscribe function. */
  on(h: EvHandler): () => void {
    this.handlers.push(h)
    return () => { this.handlers = this.handlers.filter(x => x !== h) }
  }

  /** Send a ping to keep the connection alive (call periodically if needed). */
  ping() {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send("ping")
  }

  /** Permanently disconnect. Call only on app teardown. */
  disconnect() {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.ws?.close()
    this.ws = null
  }
}

// The one instance shared by the whole app
export const stream = new DownloadStream()
