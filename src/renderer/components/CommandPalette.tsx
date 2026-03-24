import { useState, useEffect, useRef, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import {
  Search, Download, Film, Tv, Zap, BookOpen, History,
  Settings, AlertCircle, X, ArrowRight, Command, Trash2,
  PauseCircle, PlayCircle, StopCircle
} from 'lucide-react'
import { api } from '../lib/api'
import { useToast } from './ui'

interface PaletteAction {
  id: string
  label: string
  description?: string
  icon: React.ReactNode
  category: string
  keywords: string[]
  action: () => void
}

interface Props {
  open: boolean
  onClose: () => void
}

export default function CommandPalette({ open, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const toast = useToast()

  const go = useCallback((path: string, label: string) => {
    navigate(path); toast.info(`Navigated to ${label}`); onClose()
  }, [navigate, toast, onClose])

  const ACTIONS: PaletteAction[] = [
    // Navigation
    { id:'nav-dl',       label:'Go to Downloader',   icon:<Download size={14}/>,    category:'Navigation', keywords:['download','home','url'],       action:()=>go('/','Downloader') },
    { id:'nav-movies',   label:'Go to Movies',        icon:<Film size={14}/>,        category:'Navigation', keywords:['movies','film','cinema'],       action:()=>go('/movies','Movies') },
    { id:'nav-tv',       label:'Go to TV Shows',      icon:<Tv size={14}/>,          category:'Navigation', keywords:['tv','shows','series','episode'], action:()=>go('/tv','TV Shows') },
    { id:'nav-anime',    label:'Go to Anime',         icon:<Zap size={14}/>,         category:'Navigation', keywords:['anime','cartoon','manga'],      action:()=>go('/anime','Anime') },
    { id:'nav-manga',    label:'Go to Manga',         icon:<BookOpen size={14}/>,    category:'Navigation', keywords:['manga','comics','book'],        action:()=>go('/manga','Manga') },
    { id:'nav-history',  label:'Go to History',       icon:<History size={14}/>,     category:'Navigation', keywords:['history','past','downloads'],   action:()=>go('/history','History') },
    { id:'nav-errors',   label:'Go to Error Center',  icon:<AlertCircle size={14}/>, category:'Navigation', keywords:['errors','failed','problems'],   action:()=>go('/errors','Error Center') },
    { id:'nav-settings', label:'Go to Settings',      icon:<Settings size={14}/>,    category:'Navigation', keywords:['settings','preferences','config'],action:()=>go('/settings','Settings') },
    // Queue Actions
    { id:'q-pause-all',  label:'Pause All Downloads', icon:<PauseCircle size={14}/>, category:'Queue', keywords:['pause','stop','all'],
      action:async()=>{ try { await api.pauseAll(); toast.info('All downloads paused'); onClose() } catch { toast.error('Server offline') } }},
    { id:'q-resume-all', label:'Resume All Downloads',icon:<PlayCircle size={14}/>,  category:'Queue', keywords:['resume','start','continue'],
      action:async()=>{ try { await api.resumeAll(); toast.success('All downloads resumed'); onClose() } catch { toast.error('Server offline') } }},
    { id:'q-stop-all',   label:'Stop All Downloads',  icon:<StopCircle size={14}/>,  category:'Queue', keywords:['stop','cancel','kill'],
      action:async()=>{ try { await api.stopAll(); toast.warning('All downloads stopped'); onClose() } catch { toast.error('Server offline') } }},
    { id:'q-clear-done', label:'Clear Completed',     icon:<Trash2 size={14}/>,      category:'Queue', keywords:['clear','clean','done','completed'],
      action:async()=>{ try { await api.removeCompleted(); toast.success('Completed jobs cleared'); onClose() } catch { toast.error('Server offline') } }},
    { id:'q-clear-all',  label:'Clear Entire Queue',  icon:<Trash2 size={14}/>,      category:'Queue', keywords:['clear','all','queue','remove'],
      action:async()=>{ try { await api.removeAll(); toast.warning('Queue cleared'); onClose() } catch { toast.error('Server offline') } }},
  ]

  const filtered = query.trim() === ''
    ? ACTIONS
    : ACTIONS.filter(a => {
        const q = query.toLowerCase()
        return a.label.toLowerCase().includes(q) ||
          a.description?.toLowerCase().includes(q) ||
          a.keywords.some(k => k.includes(q))
      })

  useEffect(() => { setSelected(0) }, [query])
  useEffect(() => { if (open) { setQuery(''); setSelected(0); setTimeout(()=>inputRef.current?.focus(), 50) } }, [open])

  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return }
      if (e.key === 'ArrowDown') { e.preventDefault(); setSelected(s => Math.min(s+1, filtered.length-1)) }
      if (e.key === 'ArrowUp')   { e.preventDefault(); setSelected(s => Math.max(s-1, 0)) }
      if (e.key === 'Enter' && filtered[selected]) { filtered[selected].action() }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, filtered, selected, onClose])

  // Group by category
  const groups = filtered.reduce((acc, a) => {
    if (!acc[a.category]) acc[a.category] = []
    acc[a.category].push(a)
    return acc
  }, {} as Record<string, PaletteAction[]>)

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
            onClick={onClose}
          />
          {/* Palette */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -16 }}
            animate={{ opacity: 1, scale: 1,    y: 0     }}
            exit={{    opacity: 0, scale: 0.96, y: -8     }}
            transition={{ type: 'spring', stiffness: 500, damping: 35 }}
            className="fixed top-[20%] left-1/2 -translate-x-1/2 z-50 w-[560px] max-w-[90vw]
                       bg-surface border border-border-bright rounded-xl shadow-card-hover overflow-hidden"
            style={{ boxShadow: '0 0 0 1px #3D4165, 0 24px 80px rgba(0,0,0,0.7), 0 0 60px rgba(108,99,255,0.1)' }}
          >
            {/* Search input */}
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-border">
              <Search size={15} className="text-text-muted flex-shrink-0" />
              <input
                ref={inputRef}
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search commands, navigate pages..."
                className="flex-1 bg-transparent text-sm text-text-primary placeholder:text-text-muted outline-none"
                style={{ userSelect: 'text' }}
              />
              <div className="flex items-center gap-1">
                <kbd className="text-[10px] text-text-muted bg-surface3 border border-border px-1.5 py-0.5 rounded">ESC</kbd>
              </div>
            </div>

            {/* Results */}
            <div className="max-h-80 overflow-y-auto py-2">
              {filtered.length === 0 ? (
                <div className="px-4 py-8 text-center text-text-muted text-sm">
                  No commands match "{query}"
                </div>
              ) : (
                Object.entries(groups).map(([cat, actions]) => {
                  let globalIdx = filtered.indexOf(actions[0])
                  return (
                    <div key={cat}>
                      <p className="px-4 py-1.5 text-[10px] font-semibold text-text-muted tracking-widest uppercase">
                        {cat}
                      </p>
                      {actions.map((a) => {
                        const idx = filtered.indexOf(a)
                        const isSelected = idx === selected
                        return (
                          <button
                            key={a.id}
                            onClick={() => { try { (a.action as any)() } catch(e) { toast.error('Action failed') } }}
                            onMouseEnter={() => setSelected(idx)}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-sm transition-colors duration-100
                              ${isSelected ? 'bg-accent-muted text-accent' : 'text-text-secondary hover:text-text-primary'}`}
                          >
                            <span className={isSelected ? 'text-accent' : 'text-text-muted'}>{a.icon}</span>
                            <span className="flex-1 text-left font-medium">{a.label}</span>
                            {isSelected && <ArrowRight size={13} className="text-accent opacity-60" />}
                          </button>
                        )
                      })}
                    </div>
                  )
                })
              )}
            </div>

            {/* Footer hint */}
            <div className="px-4 py-2 border-t border-border flex items-center gap-3 text-[11px] text-text-muted">
              <span className="flex items-center gap-1"><kbd className="bg-surface3 border border-border px-1 rounded text-[10px]">↑↓</kbd> navigate</span>
              <span className="flex items-center gap-1"><kbd className="bg-surface3 border border-border px-1 rounded text-[10px]">↵</kbd> select</span>
              <span className="flex items-center gap-1"><kbd className="bg-surface3 border border-border px-1 rounded text-[10px]">Esc</kbd> close</span>
              <span className="ml-auto flex items-center gap-1">
                <Command size={10}/> + K to open
              </span>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}
