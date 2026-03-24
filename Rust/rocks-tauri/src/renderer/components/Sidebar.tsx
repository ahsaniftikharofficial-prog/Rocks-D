import { NavLink, useLocation } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { Download, Film, Tv, Zap, BookOpen, History, AlertCircle, Settings } from 'lucide-react'

const NAV = [
  { group: 'DOWNLOAD',
    items: [
      { to:'/',       icon:Download, label:'Downloader' },
      { to:'/movies', icon:Film,     label:'Movies'     },
      { to:'/tv',     icon:Tv,       label:'TV Shows'   },
      { to:'/anime',  icon:Zap,      label:'Anime'      },
      { to:'/manga',  icon:BookOpen, label:'Manga'      },
    ]
  },
  { group: 'LIBRARY',
    items: [
      { to:'/history',  icon:History,      label:'History'      },
      { to:'/errors',   icon:AlertCircle,  label:'Error Center' },
      { to:'/settings', icon:Settings,     label:'Settings'     },
    ]
  },
]

export default function Sidebar() {
  const { pathname } = useLocation()
  const [active, setActive]   = useState(0)
  const [running, setRunning] = useState(false)

  useEffect(() => {
    const ws = new WebSocket('ws://localhost:7433/ws')
    ws.onmessage = e => {
      try {
        const d = JSON.parse(e.data)
        if (d.type === 'progress' && d.status === 'downloading') {
          setActive(n => Math.max(n, 1)); setRunning(true)
        }
        if (d.type === 'complete' || d.type === 'error') {
          setActive(n => Math.max(0, n - 1))
        }
      } catch {}
    }
    fetch('http://localhost:7433/api/jobs')
      .then(r => r.json())
      .then(d => {
        const jobs = d.jobs || []
        setActive(jobs.filter((j: any) => ['downloading','pending','paused'].includes(j.status)).length)
        setRunning(jobs.some((j: any) => j.status === 'downloading'))
      }).catch(() => {})
    return () => ws.close()
  }, [])

  return (
    <aside style={{
      width: 'var(--sidebar-w)', flexShrink:0,
      background: 'var(--c-base)',
      borderRight: '1px solid var(--c-line)',
      display:'flex', flexDirection:'column',
      height:'100%', overflow:'hidden',
    }}>

      {/* Nav */}
      <nav style={{ flex:1, overflowY:'auto', padding:'12px 8px' }}>
        {NAV.map(({ group, items }) => (
          <div key={group} style={{ marginBottom:20 }}>
            <p style={{
              fontSize:10, fontWeight:600, color:'var(--c-text4)',
              letterSpacing:'0.1em', padding:'0 10px', marginBottom:4,
            }}>{group}</p>
            {items.map(({ to, icon:Icon, label }) => {
              const isActive = pathname === to
              return (
                <NavLink key={to} to={to} style={{ textDecoration:'none', display:'block' }}>
                  <div className={`nav-item ${isActive ? 'active' : ''}`}>
                    <Icon size={14} style={{ flexShrink:0 }}/>
                    <span style={{ flex:1 }}>{label}</span>
                    {to === '/' && active > 0 && (
                      <span style={{
                        fontSize:10, fontWeight:700,
                        background: running ? 'var(--c-accent)' : 'var(--c-surface3)',
                        color: running ? '#fff' : 'var(--c-text3)',
                        padding:'1px 6px', borderRadius:10,
                        transition:'all .2s',
                      }}>{active}</span>
                    )}
                  </div>
                </NavLink>
              )
            })}
          </div>
        ))}
      </nav>

      {/* Bottom indicator */}
      <div style={{
        margin:'8px', padding:'10px 12px', borderRadius:8,
        background:'var(--c-surface)',
        border:'1px solid var(--c-line)',
      }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:6 }}>
          <span style={{ fontSize:11, color:'var(--c-text3)' }}>Downloads</span>
          <span style={{ fontSize:11, fontWeight:600, color: active > 0 ? 'var(--c-accent2)' : 'var(--c-text4)' }}>
            {active > 0 ? `${active} active` : 'idle'}
          </span>
        </div>
        <div className="progress-track" style={{ height:2 }}>
          <div className={`progress-fill ${running ? '' : 'done'}`}
            style={{ width: running ? '100%' : '0%', transition:'width .6s ease' }}
          />
        </div>
      </div>
    </aside>
  )
}
