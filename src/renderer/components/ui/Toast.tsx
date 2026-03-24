import { createContext, useContext, useState, useCallback, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { CheckCircle, AlertCircle, AlertTriangle, Info, X } from 'lucide-react'

type ToastVariant = 'success' | 'error' | 'warning' | 'info'

interface ToastItem {
  id:       string
  variant:  ToastVariant
  title:    string
  message?: string
}

interface ToastContextType {
  success: (title: string, message?: string) => void
  error:   (title: string, message?: string) => void
  warning: (title: string, message?: string) => void
  info:    (title: string, message?: string) => void
}

const ToastContext = createContext<ToastContextType | null>(null)

const TOAST_STYLES: Record<ToastVariant, { bg: string; border: string; icon: string; Icon: React.FC<any> }> = {
  success: { bg: 'bg-[#0F1F1C]', border: 'border-[#4ECDC444]', icon: 'text-success', Icon: CheckCircle  },
  error:   { bg: 'bg-[#1F0F0F]', border: 'border-[#FF475744]', icon: 'text-danger',  Icon: AlertCircle  },
  warning: { bg: 'bg-[#1F1A0F]', border: 'border-[#FFE66D44]', icon: 'text-warning', Icon: AlertTriangle },
  info:    { bg: 'bg-surface',   border: 'border-border',       icon: 'text-accent',  Icon: Info          },
}

function ToastItem({ toast, onDismiss }: { toast: ToastItem; onDismiss: (id: string) => void }) {
  const s = TOAST_STYLES[toast.variant]
  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 60, scale: 0.95 }}
      animate={{ opacity: 1, x: 0,  scale: 1     }}
      exit={{    opacity: 0, x: 60, scale: 0.92   }}
      transition={{ type: 'spring', stiffness: 400, damping: 28 }}
      className={`
        flex items-start gap-3 w-80 px-4 py-3.5 rounded-lg
        border shadow-card ${s.bg} ${s.border}
      `}
    >
      <s.Icon size={16} className={`flex-shrink-0 mt-0.5 ${s.icon}`} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-text-primary">{toast.title}</p>
        {toast.message && (
          <p className="text-xs text-text-secondary mt-0.5 leading-relaxed">{toast.message}</p>
        )}
      </div>
      <button
        onClick={() => onDismiss(toast.id)}
        className="flex-shrink-0 text-text-muted hover:text-text-primary transition-colors"
      >
        <X size={14} />
      </button>
    </motion.div>
  )
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})

  const dismiss = useCallback((id: string) => {
    clearTimeout(timers.current[id])
    setToasts(prev => prev.filter(t => t.id !== id))
  }, [])

  const push = useCallback((variant: ToastVariant, title: string, message?: string) => {
    const id = Math.random().toString(36).slice(2)
    setToasts(prev => [...prev.slice(-4), { id, variant, title, message }])
    timers.current[id] = setTimeout(() => dismiss(id), 4500)
  }, [dismiss])

  const ctx: ToastContextType = {
    success: (t, m) => push('success', t, m),
    error:   (t, m) => push('error',   t, m),
    warning: (t, m) => push('warning', t, m),
    info:    (t, m) => push('info',    t, m),
  }

  return (
    <ToastContext.Provider value={ctx}>
      {children}
      {/* Portal-style fixed container */}
      <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2.5 items-end pointer-events-none">
        <AnimatePresence mode="popLayout">
          {toasts.map(toast => (
            <div key={toast.id} className="pointer-events-auto">
              <ToastItem toast={toast} onDismiss={dismiss} />
            </div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastContextType {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be inside ToastProvider')
  return ctx
}
