import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'

export default function SplashScreen({ onDone }: { onDone: () => void }) {
  const [phase, setPhase] = useState<'enter' | 'hold' | 'exit'>('enter')

  useEffect(() => {
    const t1 = setTimeout(() => setPhase('hold'), 600)
    const t2 = setTimeout(() => setPhase('exit'), 1800)
    const t3 = setTimeout(() => onDone(), 2200)
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3) }
  }, [onDone])

  return (
    <AnimatePresence>
      {phase !== 'exit' ? (
        <motion.div
          key="splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4, ease: 'easeInOut' }}
          className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-bg"
          style={{ background: 'var(--color-bg)' }}
        >
          {/* Glow ring */}
          <motion.div
            initial={{ scale: 0.7, opacity: 0 }}
            animate={{ scale: 1.15, opacity: 0 }}
            transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
            className="absolute w-32 h-32 rounded-full border border-accent"
            style={{ opacity: 0.15 }}
          />

          {/* Logo */}
          <motion.div
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 400, damping: 24, delay: 0.1 }}
            className="w-20 h-20 rounded-2xl bg-accent flex items-center justify-center mb-6 shadow-glow-strong"
            style={{ boxShadow: '0 0 60px rgba(108,99,255,0.5), 0 0 120px rgba(108,99,255,0.15)' }}
          >
            <span className="text-white font-black text-4xl select-none">R</span>
          </motion.div>

          {/* App name */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3, duration: 0.4 }}
            className="text-center"
          >
            <h1 className="text-xl font-bold text-text-primary tracking-wide">Rocks D. Downloader</h1>
            <p className="text-xs text-text-muted mt-1 tracking-widest uppercase">v2.0 — By Ahsan K. Mughal</p>
          </motion.div>

          {/* Loading bar */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5 }}
            className="mt-10 w-40 h-0.5 bg-surface3 rounded-full overflow-hidden"
          >
            <motion.div
              initial={{ width: '0%' }}
              animate={{ width: '100%' }}
              transition={{ duration: 1.2, delay: 0.5, ease: 'easeInOut' }}
              className="h-full bg-accent rounded-full"
            />
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
