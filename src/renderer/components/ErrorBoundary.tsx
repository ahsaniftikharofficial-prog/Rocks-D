import { Component, ErrorInfo, ReactNode } from 'react'

interface Props  { children: ReactNode; fallback?: ReactNode }
interface State  { error: Error | null; info: ErrorInfo | null }

/**
 * ErrorBoundary — catches any unhandled throw during React rendering and
 * shows a recovery UI instead of a blank white screen.
 *
 * Wrap the entire app (and optionally individual page routes) with this.
 * Once an error is caught, the user can click "Reload page" to reset the
 * component tree without restarting Electron.
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, info: null }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ error, info })
    // Write to Electron log if available
    try {
      console.error('[ErrorBoundary] Caught unhandled error:', error, info)
    } catch {}
  }

  private reset = () => this.setState({ error: null, info: null })

  render() {
    const { error, info } = this.state
    if (!error) return this.props.fallback ? null : this.props.children

    const stack = info?.componentStack ?? ''

    return (
      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', height: '100%', padding: 40,
        background: 'var(--c-base, #0c0c0f)', color: 'var(--c-text1, #e8e8ed)',
        fontFamily: 'var(--font, system-ui)',
      }}>
        {/* Icon */}
        <div style={{
          width: 56, height: 56, borderRadius: 16,
          background: 'rgba(242,95,92,.15)', border: '1px solid rgba(242,95,92,.3)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          marginBottom: 20, fontSize: 28,
        }}>
          ⚠
        </div>

        <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 8, textAlign: 'center' }}>
          Something went wrong
        </h2>
        <p style={{ fontSize: 13, color: 'var(--c-text3, #8a8a9a)', marginBottom: 24,
          textAlign: 'center', maxWidth: 400, lineHeight: 1.5 }}>
          An unexpected error crashed this part of the UI. Your downloads are unaffected — 
          the Python backend is still running.
        </p>

        {/* Error detail */}
        <div style={{
          background: 'var(--c-surface, #18181f)', border: '1px solid var(--c-line, #2a2a35)',
          borderRadius: 10, padding: '12px 16px', maxWidth: 560, width: '100%',
          marginBottom: 24, overflow: 'auto', maxHeight: 200,
        }}>
          <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-red, #f25f5c)',
            marginBottom: 6, fontFamily: 'monospace' }}>
            {error.name}: {error.message}
          </p>
          {stack && (
            <pre style={{ fontSize: 10, color: 'var(--c-text4, #5a5a6a)',
              whiteSpace: 'pre-wrap', margin: 0, fontFamily: 'monospace', lineHeight: 1.6 }}>
              {stack.trim().slice(0, 800)}
            </pre>
          )}
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            onClick={this.reset}
            style={{
              padding: '8px 20px', borderRadius: 8, border: 'none',
              background: 'var(--c-accent, #6c63ff)', color: '#fff',
              cursor: 'pointer', fontSize: 13, fontWeight: 600,
            }}
          >
            Try again
          </button>
          <button
            onClick={() => window.location.reload()}
            style={{
              padding: '8px 20px', borderRadius: 8,
              border: '1px solid var(--c-line2, #35353f)',
              background: 'transparent', color: 'var(--c-text2, #b0b0c0)',
              cursor: 'pointer', fontSize: 13,
            }}
          >
            Reload page
          </button>
        </div>
      </div>
    )
  }
}
