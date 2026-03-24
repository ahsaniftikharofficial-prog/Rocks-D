import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'

interface ShortcutOptions {
  onCommandPalette: () => void
}

export function useKeyboardShortcuts({ onCommandPalette }: ShortcutOptions) {
  const navigate = useNavigate()

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey
      const target = e.target as HTMLElement
      const inInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable

      // Ctrl+K — Command palette (works everywhere)
      if (ctrl && e.key === 'k') {
        e.preventDefault()
        onCommandPalette()
        return
      }

      // Skip nav shortcuts when typing in inputs
      if (inInput) return

      // Navigation shortcuts
      if (ctrl && e.key === '1') { e.preventDefault(); navigate('/') }
      if (ctrl && e.key === '2') { e.preventDefault(); navigate('/movies') }
      if (ctrl && e.key === '3') { e.preventDefault(); navigate('/tv') }
      if (ctrl && e.key === '4') { e.preventDefault(); navigate('/anime') }
      if (ctrl && e.key === '5') { e.preventDefault(); navigate('/manga') }
      if (ctrl && e.key === 'h') { e.preventDefault(); navigate('/history') }
      if (ctrl && e.key === ',') { e.preventDefault(); navigate('/settings') }
    }

    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [navigate, onCommandPalette])
}
