import { useState, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'

interface TooltipProps {
  content:    string
  children:   React.ReactNode
  side?:      'top' | 'bottom' | 'left' | 'right'
  delay?:     number
}

const SIDE_STYLES = {
  top:    { bottom: 'calc(100% + 6px)', left: '50%', transform: 'translateX(-50%)',
            origin: 'bottom center' as const },
  bottom: { top: 'calc(100% + 6px)', left: '50%', transform: 'translateX(-50%)',
            origin: 'top center' as const },
  left:   { right: 'calc(100% + 6px)', top: '50%', transform: 'translateY(-50%)',
            origin: 'right center' as const },
  right:  { left: 'calc(100% + 6px)', top: '50%', transform: 'translateY(-50%)',
            origin: 'left center' as const },
}

export function Tooltip({ content, children, side = 'top', delay = 400 }: TooltipProps) {
  const [visible, setVisible] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const pos = SIDE_STYLES[side]

  const show = () => { timer.current = setTimeout(() => setVisible(true), delay) }
  const hide = () => { clearTimeout(timer.current); setVisible(false) }

  return (
    <div className="relative inline-flex" onMouseEnter={show} onMouseLeave={hide}>
      {children}
      <AnimatePresence>
        {visible && (
          <motion.div
            initial={{ opacity: 0, scale: 0.88 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{    opacity: 0, scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 500, damping: 28 }}
            style={{ ...pos, transformOrigin: pos.origin, position: 'absolute', zIndex: 60 }}
            className="px-2.5 py-1.5 bg-[#0D0F1A] border border-border rounded-md
                       text-xs text-text-primary font-medium whitespace-nowrap
                       shadow-card pointer-events-none"
          >
            {content}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
