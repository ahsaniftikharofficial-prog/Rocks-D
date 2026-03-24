import { memo } from 'react'
import { Image, Clock, X } from 'lucide-react'
import type { VideoInfo } from '../../hooks/useVideoFetch'

function fmtViews(n?: number | null) {
  if (!n) return ''
  return n >= 1e6
    ? `${(n / 1e6).toFixed(1)}M views`
    : n >= 1e3
    ? `${Math.round(n / 1e3)}K views`
    : `${n} views`
}

interface Props {
  info: VideoInfo
  selQ: string
  onQ: (q: string) => void
  aspect: string
  platform: string
  noWm: boolean
  onNoWm: (v: boolean) => void
  onDismiss: () => void
  /** Only show quality pills when video task is selected */
  showQualities: boolean
}

// memo: only re-renders when actual props change, not on parent state updates
export default memo(function InfoCard({
  info, selQ, onQ, aspect, platform, noWm, onNoWm, onDismiss, showQualities
}: Props) {
  const selQobj = info.qualities.find(q => q.label === selQ)

  return (
    <div style={{ background: 'var(--c-surface)', border: '1px solid var(--c-line2)',
      borderRadius: 12, overflow: 'hidden', marginBottom: 12 }}>
      <div style={{ display: 'flex', gap: 12, padding: '10px 12px' }}>
        {/* Thumbnail */}
        <div style={{
          width: aspect === '9:16' ? 42 : aspect === '1:1' ? 54 : 96,
          height: 54, borderRadius: 6, overflow: 'hidden', flexShrink: 0,
          background: 'var(--c-surface3)',
        }}>
          {info.thumbnail
            ? <img src={info.thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }}/>
            : <div style={{ width: '100%', height: '100%', display: 'flex',
                alignItems: 'center', justifyContent: 'center' }}>
                <Image size={18} color="var(--c-text4)"/>
              </div>
          }
        </div>

        {/* Meta */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
            {platform && (
              <span style={{ fontSize: 9, fontWeight: 700, padding: '1px 6px', borderRadius: 10,
                background: 'var(--c-accent-bg)', color: 'var(--c-accent2)',
                textTransform: 'uppercase', letterSpacing: '0.06em', flexShrink: 0 }}>
                {platform}
              </span>
            )}
          </div>
          <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-text1)', marginBottom: 3,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {info.title || 'Fetching title…'}
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--c-text3)', flexWrap: 'wrap' }}>
            {info.uploader && <span>{info.uploader}</span>}
            {info.view_count && <><span>·</span><span>{fmtViews(info.view_count)}</span></>}
            {info.duration_str && <><span>·</span><Clock size={10}/><span>{info.duration_str}</span></>}
            {info.upload_date && <><span>·</span><span style={{ color: 'var(--c-text4)' }}>{info.upload_date}</span></>}
          </div>
          {(info as any).description && (
            <p style={{ fontSize: 11, color: 'var(--c-text4)', marginTop: 4,
              overflow: 'hidden', display: '-webkit-box',
              WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
              {(info as any).description}
            </p>
          )}
        </div>

        {/* Dismiss */}
        <button onClick={onDismiss}
          style={{ background: 'none', border: 'none', cursor: 'pointer',
            color: 'var(--c-text4)', flexShrink: 0, padding: '0 2px', alignSelf: 'flex-start' }}
          title="Dismiss preview">
          <X size={13}/>
        </button>
      </div>

      {/* Quality pills — only shown when downloading video */}
      {showQualities && <div style={{ padding: '0 12px 10px', display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
        {/* Empty = still fetching real qualities. Show skeletons, never fake pills. */}
        {info.qualities.length === 0 ? (
          <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
            {[38, 52, 44, 44, 44].map((w, i) => (
              <div key={i} style={{ width: w, height: 26, borderRadius: 6,
                background: 'var(--c-surface3)', animation: 'shimmer 1.5s infinite',
                animationDelay: `${i * 0.1}s` }}/>
            ))}
            <span style={{ fontSize: 11, color: 'var(--c-text4)', marginLeft: 2 }}>
              Fetching…
            </span>
          </div>
        ) : (
          info.qualities.map(q => (
            <button key={q.label} onClick={() => onQ(q.label)}
              title={q.label}
              style={{
                padding: '3px 10px', borderRadius: 6, fontSize: 11, fontWeight: 500,
                cursor: 'pointer', border: '1px solid', transition: 'all .12s',
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1,
                borderColor: selQ === q.label ? 'var(--c-accent)' : 'var(--c-line2)',
                background: selQ === q.label ? 'var(--c-accent-bg)' : 'transparent',
                color: selQ === q.label ? 'var(--c-accent2)' : 'var(--c-text2)',
              }}>
              <span>{q.label}{q.fps && q.fps >= 60 ? ` ${q.fps}fps` : ''}</span>
              {q.size_str && selQ === q.label && (
                <span style={{ fontSize: 9, opacity: .7 }}>{q.size_str}</span>
              )}
            </button>
          ))
        )}

        {selQobj?.size_str && (
          <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--c-text3)',
            background: 'var(--c-surface3)', padding: '2px 8px', borderRadius: 6 }}>
            ~{selQobj.size_str}
          </span>
        )}

        {(info as any).tiktok_nowm && (
          <button onClick={() => onNoWm(!noWm)}
            style={{
              marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 5,
              padding: '3px 9px', borderRadius: 6, border: '1px solid', cursor: 'pointer',
              fontSize: 11, fontWeight: 500, transition: 'all .12s',
              borderColor: noWm ? 'var(--c-green)' : 'var(--c-line2)',
              background: noWm ? 'var(--c-green-bg)' : 'transparent',
              color: noWm ? 'var(--c-green)' : 'var(--c-text3)',
            }}>
            {noWm ? '✓' : '○'} No Watermark
          </button>
        )}
      </div>}
    </div>
  )
}
)
