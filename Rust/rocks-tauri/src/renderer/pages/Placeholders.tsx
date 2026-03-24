import { motion } from 'framer-motion'
import { Tv, Wrench, Command } from 'lucide-react'

export function TvPage() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-8 gap-6">
      <motion.div
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 300, damping: 22 }}
        className="w-20 h-20 rounded-2xl flex items-center justify-center"
        style={{ background: '#6C63FF22', border: '1px solid #6C63FF44' }}
      >
        <Tv size={32} className="text-accent" />
      </motion.div>
      <motion.div initial={{ opacity:0, y:12 }} animate={{ opacity:1, y:0 }} transition={{ delay:0.1 }} className="text-center">
        <h1 className="text-2xl font-bold text-text-primary mb-2">TV Shows</h1>
        <p className="text-text-secondary text-sm max-w-xs leading-relaxed">
          Full TV season/episode browser coming in the next update. For now, search via Movies & TV tab.
        </p>
      </motion.div>
      <motion.div initial={{ opacity:0 }} animate={{ opacity:1 }} transition={{ delay:0.2 }} className="flex flex-col items-center gap-3">
        <div className="flex items-center gap-2 px-4 py-2 bg-surface border border-border rounded-lg">
          <Wrench size={13} className="text-text-muted" />
          <span className="text-xs text-text-muted">Coming in next update</span>
        </div>
        <div className="flex items-center gap-2 px-4 py-2 bg-accent-muted border border-accent/20 rounded-lg">
          <Command size={12} className="text-accent" />
          <span className="text-xs text-accent">Press Ctrl+K → "Go to Movies" to search TV shows</span>
        </div>
      </motion.div>
    </div>
  )
}

export function AnimePage() {
  return (
    <div style={{flex:1,display:'flex',flexDirection:'column',alignItems:'center',
      justifyContent:'center',gap:16,padding:40}}>
      <div style={{width:64,height:64,borderRadius:16,background:'var(--c-accent-bg)',
        display:'flex',alignItems:'center',justifyContent:'center',
        fontSize:32}}>⚡</div>
      <h1 style={{fontSize:20,fontWeight:700,color:'var(--c-text1)'}}>Anime</h1>
      <p style={{fontSize:13,color:'var(--c-text3)',textAlign:'center',maxWidth:300}}>
        Anime browser with Crunchyroll, HiDive and auto-source detection — coming soon.
      </p>
    </div>
  )
}

export function MangaPage() {
  return (
    <div style={{flex:1,display:'flex',flexDirection:'column',alignItems:'center',
      justifyContent:'center',gap:16,padding:40}}>
      <div style={{width:64,height:64,borderRadius:16,background:'var(--c-accent-bg)',
        display:'flex',alignItems:'center',justifyContent:'center',
        fontSize:32}}>📖</div>
      <h1 style={{fontSize:20,fontWeight:700,color:'var(--c-text1)'}}>Manga</h1>
      <p style={{fontSize:13,color:'var(--c-text3)',textAlign:'center',maxWidth:300}}>
        Manga reader and downloader — coming soon.
      </p>
    </div>
  )
}
