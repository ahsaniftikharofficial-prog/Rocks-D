import { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'

export interface MenuItem {
  label:     string
  icon?:     React.ReactNode
  action?:   () => void
  danger?:   boolean
  disabled?: boolean
  divider?:  boolean
}

interface ContextMenuProps {
  items:    MenuItem[]
  children: React.ReactNode
}

interface Position { x: number; y: number }

export function ContextMenu({ items, children }: ContextMenuProps) {
  const [pos, setPos] = useState<Position | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const open = (e: React.MouseEvent) => {
    e.preventDefault()
    setPos({ x: e.clientX, y: e.clientY })
  }

  // Close on outside click
  useEffect(() => {
    if (!pos) return
    const handler = () => setPos(null)
    window.addEventListener('click', handler)
    window.addEventListener('contextmenu', handler)
    return () => {
      window.removeEventListener('click', handler)
      window.removeEventListener('contextmenu', handler)
    }
  }, [pos])

  return (
    <>
      <div onContextMenu={open}>{children}</div>

      <AnimatePresence>
        {pos && (
          <motion.div
            ref={menuRef}
            initial={{ opacity: 0, scale: 0.9, y: -4 }}
            animate={{ opacity: 1, scale: 1,   y: 0  }}
            exit={{    opacity: 0, scale: 0.92         }}
            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
            style={{ position: 'fixed', left: pos.x, top: pos.y, zIndex: 999 }}
            className="w-52 py-1 bg-surface border border-border rounded-lg shadow-card overflow-hidden"
          >
            {items.map((item, i) => (
              item.divider
                ? <div key={i} className="my-1 h-px bg-border" />
                : (
                  <button
                    key={i}
                    disabled={item.disabled}
                    onClick={() => { item.action?.(); setPos(null) }}
                    className={`
                      w-full flex items-center gap-2.5 px-3 py-2 text-sm text-left
                      transition-colors duration-100
                      disabled:opacity-40 disabled:cursor-not-allowed
                      ${item.danger
                        ? 'text-danger hover:bg-[#FF475722]'
                        : 'text-text-secondary hover:bg-surface2 hover:text-text-primary'
                      }
                    `}
                  >
                    {item.icon && (
                      <span className="flex-shrink-0 w-4 h-4 flex items-center justify-center">
                        {item.icon}
                      </span>
                    )}
                    {item.label}
                  </button>
                )
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
