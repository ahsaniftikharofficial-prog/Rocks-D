import { useState, useRef, useCallback } from 'react'
import { API_BASE } from '../lib/constants'
import { settingsStore } from '../lib/settingsStore'

export interface Quality {
  label: string; height: number; fps?: number | null
  size?: number; size_str?: string
}

export interface VideoInfo {
  url: string; title: string; thumbnail: string; uploader: string
  view_count?: number | null; upload_date?: string | null
  duration?: number | null; duration_str?: string
  qualities: Quality[]; is_quick?: boolean; qualities_confirmed?: boolean
  platform?: string; platform_name?: string; aspect_ratio?: string; tiktok_nowm?: boolean
  description?: string
}

const MEDIA_RE = /youtube\.com|youtu\.be|vimeo|twitter\.com|x\.com|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|twitch\.tv|reddit\.com|v\.redd\.it|dailymotion\.com|bilibili\.com|soundcloud\.com/

const BEST_FALLBACK: Quality[] = [{ label: 'Best', height: 0, fps: null, size: 0, size_str: '' }]

async function safeFetch(url: string, signal: AbortSignal) {
  try {
    const r = await fetch(url, { signal })
    if (!r.ok) return null
    return await r.json()
  } catch { return null }
}

export function useVideoFetch() {
  const [videoInfo,  setVI]       = useState<VideoInfo | null>(null)
  const [fetchingQ,  setFQ]       = useState(false)
  const [fetchingD,  setFD]       = useState(false)
  const [fetchErr,   setFetchErr] = useState<string | null>(null)
  const [aspect,     setAspect]   = useState('16:9')
  const [platform,   setPlatform] = useState('')
  const [trimEnd,    setTrimEnd]  = useState(0)

  const debounceRef = useRef<ReturnType<typeof setTimeout>>()
  const abortRef    = useRef<AbortController>()

  const isMediaUrl = useCallback((u: string) => MEDIA_RE.test(u), [])

  const cancel = useCallback(() => {
    clearTimeout(debounceRef.current)
    abortRef.current?.abort()
  }, [])

  const clearInfo = useCallback(() => {
    cancel()
    setVI(null); setFetchErr(null); setFQ(false); setFD(false)
  }, [cancel])

  const doFetch = useCallback(async (u: string) => {
    cancel()
    setVI(null); setFetchErr(null); setFQ(true); setFD(false); setTrimEnd(0)

    const ctrl = new AbortController()
    abortRef.current = ctrl

    const autoFetch = settingsStore.get<boolean>('auto_fetch') !== false
    if (!autoFetch) { setFQ(false); return null }

    const mode = settingsStore.get<string>('fetch_mode') || 'default'

    // ─────────────────────────────────────────────────────────────────────────
    // DETAILED mode: one yt-dlp call returns everything at once
    // title + thumbnail + uploader + views + date + duration + real qualities
    // ─────────────────────────────────────────────────────────────────────────
    if (mode === 'detailed') {
      setFD(true)
      const data = await safeFetch(
        `${API_BASE}/api/info/detailed?url=${encodeURIComponent(u)}`, ctrl.signal)

      if (ctrl.signal.aborted) return null
      setFQ(false); setFD(false)

      if (!data || data.error) {
        setFetchErr(data?.error?.includes('Timed out')
          ? 'Detailed fetch timed out. Try Default mode.'
          : 'Cannot reach server — is the Python backend running?')
        return null
      }

      // Ensure qualities are valid, fallback to Best
      const qs: Quality[] = data.qualities?.length ? data.qualities : BEST_FALLBACK
      const merged: VideoInfo = { ...data, qualities: qs, qualities_confirmed: true }
      setVI(merged)
      if (data.duration) setTrimEnd(data.duration)
      if (data.aspect_ratio) setAspect(data.aspect_ratio)
      if (data.platform_name) setPlatform(data.platform_name)

      const PREF = ['1080p','720p','1440p','4K','480p','360p','HD','Best']
      const best = PREF.find(p => qs.some(q => q.label === p)) ?? qs[0]?.label ?? null
      return { info: merged, bestQuality: best }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // FAST mode: title + thumbnail in parallel with real qualities
    // Shows card as soon as title arrives, qualities fill in ~300-500ms
    // ─────────────────────────────────────────────────────────────────────────
    // DEFAULT mode: same as fast but also tries to get file sizes
    // ─────────────────────────────────────────────────────────────────────────
    // Both fire quick + qualities in parallel. Default additionally upgrades
    // qualities with file sizes once the initial pills are showing.
    // ─────────────────────────────────────────────────────────────────────────

    try {
      setFD(true)

      const [quickData, qualData] = await Promise.all([
        safeFetch(`${API_BASE}/api/info/quick?url=${encodeURIComponent(u)}`, ctrl.signal),
        safeFetch(`${API_BASE}/api/info/qualities?url=${encodeURIComponent(u)}`, ctrl.signal),
      ])

      if (ctrl.signal.aborted) return null
      setFQ(false); setFD(false)

      if (!quickData) {
        setFetchErr('Cannot reach server — is the Python backend running?')
        return null
      }

      // Real qualities from parallel fetch, or Best if that failed too
      const qs: Quality[] = qualData?.qualities?.length
        ? qualData.qualities
        : BEST_FALLBACK

      const merged: VideoInfo = {
        ...quickData,
        qualities: qs,
        qualities_confirmed: true,
      }

      setVI(merged)
      if (merged.aspect_ratio) setAspect(merged.aspect_ratio)
      if (merged.platform_name) setPlatform(merged.platform_name)

      const PREF = ['1080p','720p','1440p','4K','480p','360p','HD','Best']
      const best = PREF.find(p => qs.some(q => q.label === p)) ?? qs[0]?.label ?? null

      // In DEFAULT mode, upgrade with file sizes in background (non-blocking)
      if (mode === 'default' && !ctrl.signal.aborted) {
        safeFetch(`${API_BASE}/api/info/medium?url=${encodeURIComponent(u)}`, ctrl.signal)
          .then(med => {
            if (!med?.qualities?.length || ctrl.signal.aborted) return
            setVI(prev => prev ? {
              ...prev,
              qualities: med.qualities,
              qualities_confirmed: true,
              duration: med.duration ?? prev.duration,
              duration_str: med.duration_str || prev.duration_str,
              view_count: med.view_count ?? prev.view_count,
              uploader: med.uploader || prev.uploader,
            } : prev)
          })
          .catch(() => {})
      }

      return { info: merged, bestQuality: best }

    } catch (e: any) {
      if (ctrl.signal.aborted) return null
      setFQ(false); setFD(false)
      setFetchErr(e?.message?.includes('Failed to fetch')
        ? 'Cannot reach server — is the Python backend running?'
        : 'Could not fetch video info. Check the URL and try again.')
      return null
    }
  }, [cancel])

  const scheduleFetch = useCallback((u: string, batchMode: boolean) => {
    clearTimeout(debounceRef.current)
    if (!u.trim() || u.length < 15 || batchMode || !isMediaUrl(u)) {
      clearInfo(); return
    }
    debounceRef.current = setTimeout(() => doFetch(u), 700)
  }, [doFetch, clearInfo, isMediaUrl])

  return {
    videoInfo, fetchingQ, fetchingD, fetchErr,
    aspect, platform, trimEnd,
    setTrimEnd, setVI, setFetchErr, setAspect, setPlatform,
    doFetch, scheduleFetch, clearInfo, isMediaUrl,
  }
}
