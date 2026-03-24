import { useState, useEffect, useCallback, useMemo } from 'react'
import { api, stream } from '../lib/api'

export type JobStatus = 'pending' | 'downloading' | 'complete' | 'error' | 'paused' | 'cancelled'

export interface Job {
  id: string; url: string; title: string; thumbnail: string
  status: JobStatus
  progress: number; speed: string; eta: string; quality: string
  audio_only: boolean; task: string; error?: string | null; file_path?: string | null
}

export type ConnState = 'connecting' | 'connected' | 'disconnected'

/**
 * useJobManager
 *
 * Owns all job state and the WebSocket connection lifecycle.
 * Uses the shared `stream` singleton from api.ts so the connection
 * survives route changes and is never duplicated.
 *
 * Fixes from original Download.tsx:
 * - Raw `new WebSocket()` replaced with `stream` singleton (has auto-reconnect)
 * - Connection state is now surfaced to the UI (`connState`)
 * - Jobs fetched on connect so list is never stale after a reconnect
 * - All setJobs updaters use functional form to avoid stale-closure bugs
 */
export function useJobManager() {
  const [jobs,      setJobs]      = useState<Job[]>([])
  const [connState, setConnState] = useState<ConnState>('connecting')

  // ── Wire up stream events ──────────────────────────────────────────────────
  useEffect(() => {
    // stream.connect() is called at App level — no-op here if already open
    stream.connect()  // safe no-op if already connected

    // Poll connection status every 1.5 s so the badge updates promptly
    const poll = setInterval(() => {
      const ws = (stream as any).ws as WebSocket | null
      if (!ws) { setConnState('disconnected'); return }
      if (ws.readyState === WebSocket.OPEN)       setConnState('connected')
      else if (ws.readyState === WebSocket.CONNECTING) setConnState('connecting')
      else setConnState('disconnected')
    }, 1500)

    // Subscribe to incoming messages
    const unsub = stream.on((d) => {
      const type = d.type as string
      if (type === 'job_state') {
        const job = d.job as Job | undefined
        if (!job) return
        setJobs(p => {
          const exists = p.find(j => j.id === job.id)
          return exists ? p.map(j => j.id === job.id ? { ...j, ...job } : j) : [job, ...p]
        })
      } else if (type === 'progress') {
        setJobs(p => p.map(j => j.id === d.job_id ? {
          ...j,
          progress: typeof d.progress === 'number' ? (d.progress as number) : j.progress,
          speed:    (d.speed  as string) || j.speed,
          eta:      (d.eta    as string) || j.eta,
          status:   (d.status as JobStatus) || j.status,
        } : j))
      } else if (type === 'status') {
        setJobs(p => p.map(j => j.id === d.job_id
          ? { ...j, status: (d.status as JobStatus) || j.status } : j))
      } else if (type === 'complete') {
        setJobs(p => p.map(j => j.id === d.job_id
          ? { ...j, status: 'complete', progress: 100, file_path: (d.file_path as string) || j.file_path }
          : j))
      } else if (type === 'error') {
        setJobs(p => p.map(j => j.id === d.job_id
          ? { ...j, status: 'error', error: d.error as string } : j))
      } else if (type === 'job_cleared') {
        setJobs(p => p.filter(j => j.id !== d.job_id))
      } else if (type === 'queue_stopped') {
        setJobs(p => p.map(j =>
          ['downloading', 'paused', 'pending'].includes(j.status)
            ? { ...j, status: 'cancelled' } : j))
      }
    })

    // Fetch current jobs immediately, and again after each reconnect
    const fetchJobs = () =>
      api.getJobs()
        .then((d: any) => { if (d?.jobs) setJobs(d.jobs) })
        .catch(() => {})

    fetchJobs()

    // Re-fetch on reconnect (stream fires 'open' on the ws)
    // We detect reconnects via the poll above — if we go disconnected→connected, refetch
    let wasConnected = false
    const reconnectPoll = setInterval(() => {
      const ws = (stream as any).ws as WebSocket | null
      const isNow = ws?.readyState === WebSocket.OPEN
      if (isNow && !wasConnected) fetchJobs()
      wasConnected = isNow ?? false
    }, 1500)

    return () => {
      unsub()
      clearInterval(poll)
      clearInterval(reconnectPoll)
      // Do NOT call stream.disconnect() here — the stream is a singleton
      // that should survive route changes.
    }
  }, [])

  // ── Job actions ────────────────────────────────────────────────────────────
  const addJob = useCallback((job: Job) => {
    setJobs(p => [job, ...p])
  }, [])

  const replaceJob = useCallback((oldId: string, job: Job) => {
    setJobs(p => [job, ...p.filter(j => j.id !== oldId)])
  }, [])

  const removeJob = useCallback((id: string) => {
    setJobs(p => p.filter(j => j.id !== id))
  }, [])

  // ── Derived counts (stable references via direct computation — no useMemo needed) 
  // Memoize counts — avoids 3 extra array scans on every render
  const activeCount = useMemo(() => jobs.filter(j => j.status === 'downloading').length, [jobs])
  const pausedCount = useMemo(() => jobs.filter(j => j.status === 'paused').length, [jobs])
  const doneCount   = useMemo(() =>
    jobs.filter(j => ['complete','error','cancelled'].includes(j.status)).length, [jobs])

  return {
    jobs, connState,
    addJob, replaceJob, removeJob,
    activeCount, pausedCount, doneCount,
  }
}
