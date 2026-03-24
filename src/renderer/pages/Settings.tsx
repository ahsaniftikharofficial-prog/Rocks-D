import { useState, useEffect, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Save, FolderOpen, RotateCcw, CheckCircle,
  Zap, Shield, Moon, Gauge, FileText,
  HardDrive, Wifi, Clock, Layers, AlertTriangle,
  ChevronRight, Info, Monitor, Keyboard, Command
} from 'lucide-react'
import { api } from '../lib/api'
import { Button, Badge, Card, useToast, Tooltip } from '../components/ui'
import { useTheme, useDensity } from '../App'
import { API_BASE } from '../lib/constants'

// ── Types ─────────────────────────────────────────────────────────────────────
type Settings = Record<string, any>

// ── Section wrapper ───────────────────────────────────────────────────────────
function Section({ title, icon, children }: {
  title: string; icon: React.ReactNode; children: React.ReactNode
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 pb-2 border-b border-border">
        <span className="text-accent">{icon}</span>
        <h3 className="text-sm font-bold text-text-primary uppercase tracking-wider">{title}</h3>
      </div>
      <div className="space-y-3">{children}</div>
    </div>
  )
}

// ── Setting row components ────────────────────────────────────────────────────
function Toggle({ label, hint, value, onChange }: {
  label: string; hint?: string; value: boolean; onChange: (v: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between py-2">
      <div className="flex-1 min-w-0 pr-4">
        <p className="text-sm font-medium text-text-primary">{label}</p>
        {hint && <p className="text-xs text-text-muted mt-0.5">{hint}</p>}
      </div>
      <button
        onClick={() => onChange(!value)}
        className={`relative w-11 h-6 rounded-full transition-colors duration-200 flex-shrink-0 ${
          value ? 'bg-accent' : 'bg-surface3'
        }`}
      >
        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform duration-200 ${
          value ? 'translate-x-6' : 'translate-x-1'
        }`} />
      </button>
    </div>
  )
}

function Select({ label, hint, value, options, onChange }: {
  label: string; hint?: string
  value: string; options: Array<{ value: string; label: string }>
  onChange: (v: string) => void
}) {
  return (
    <div className="flex items-center justify-between py-2">
      <div className="flex-1 min-w-0 pr-4">
        <p className="text-sm font-medium text-text-primary">{label}</p>
        {hint && <p className="text-xs text-text-muted mt-0.5">{hint}</p>}
      </div>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className="bg-surface border border-border rounded-md px-3 py-1.5 text-sm
                   text-text-primary outline-none focus:border-accent transition-colors
                   flex-shrink-0 min-w-32"
      >
        {options.map(o => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  )
}

function NumberInput({ label, hint, value, min, max, step = 1, onChange }: {
  label: string; hint?: string
  value: number; min: number; max: number; step?: number
  onChange: (v: number) => void
}) {
  return (
    <div className="flex items-center justify-between py-2">
      <div className="flex-1 min-w-0 pr-4">
        <p className="text-sm font-medium text-text-primary">{label}</p>
        {hint && <p className="text-xs text-text-muted mt-0.5">{hint}</p>}
      </div>
      <input
        type="number"
        value={value}
        min={min} max={max} step={step}
        onChange={e => onChange(Number(e.target.value))}
        className="w-24 bg-surface border border-border rounded-md px-3 py-1.5 text-sm
                   text-text-primary font-mono outline-none focus:border-accent
                   transition-colors text-right flex-shrink-0"
        style={{ userSelect: 'text' }}
      />
    </div>
  )
}

function TextInput({ label, hint, value, placeholder, onChange }: {
  label: string; hint?: string
  value: string; placeholder?: string
  onChange: (v: string) => void
}) {
  return (
    <div className="flex items-center justify-between py-2">
      <div className="flex-1 min-w-0 pr-4">
        <p className="text-sm font-medium text-text-primary">{label}</p>
        {hint && <p className="text-xs text-text-muted mt-0.5">{hint}</p>}
      </div>
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={e => onChange(e.target.value)}
        className="w-48 bg-surface border border-border rounded-md px-3 py-1.5 text-sm
                   text-text-primary outline-none focus:border-accent transition-colors
                   flex-shrink-0"
        style={{ userSelect: 'text' }}
      />
    </div>
  )
}

function SliderInput({ label, hint, value, min, max, step = 1, unit, onChange }: {
  label: string; hint?: string
  value: number; min: number; max: number; step?: number; unit?: string
  onChange: (v: number) => void
}) {
  return (
    <div className="py-2">
      <div className="flex items-center justify-between mb-2">
        <div>
          <p className="text-sm font-medium text-text-primary">{label}</p>
          {hint && <p className="text-xs text-text-muted mt-0.5">{hint}</p>}
        </div>
        <span className="text-sm font-mono font-bold text-accent">
          {value}{unit}
        </span>
      </div>
      <input
        type="range"
        value={value} min={min} max={max} step={step}
        onChange={e => onChange(Number(e.target.value))}
        className="w-full h-1.5 bg-surface3 rounded-full appearance-none cursor-pointer
                   [&::-webkit-slider-thumb]:appearance-none
                   [&::-webkit-slider-thumb]:w-4
                   [&::-webkit-slider-thumb]:h-4
                   [&::-webkit-slider-thumb]:rounded-full
                   [&::-webkit-slider-thumb]:bg-accent
                   [&::-webkit-slider-thumb]:shadow-glow"
      />
      <div className="flex justify-between mt-1">
        <span className="text-[10px] text-text-muted">{min}{unit}</span>
        <span className="text-[10px] text-text-muted">{max}{unit}</span>
      </div>
    </div>
  )
}

// ── Theme & Density inline helpers ───────────────────────────────────────────
function ThemeButtons({ onChange }: { onChange?: (v: string) => void }) {
  const { theme, setTheme } = useTheme()
  const toggle = (t: string) => {
    if (theme !== t) { setTheme(t); onChange?.(t) }
  }
  return (
    <div className="flex gap-2">
      {(['dark','light'] as const).map(t => (
        <button key={t} onClick={() => toggle(t)}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition-all capitalize
            ${theme===t ? 'bg-accent text-white border-accent' : 'bg-surface text-text-secondary border-border hover:border-border-bright'}`}>
          {t}
        </button>
      ))}
    </div>
  )
}

function DensityButtons({ onChange }: { onChange?: (v: string) => void }) {
  const { density, setDensity } = useDensity()
  const set = (d: string) => {
    setDensity(d)
    localStorage.setItem('rocks_density', d)
    onChange?.(d)
  }
  return (
    <div className="flex gap-2">
      {(['normal','compact'] as const).map(d => (
        <button key={d} onClick={() => set(d)}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition-all capitalize
            ${density===d ? 'bg-accent text-white border-accent' : 'bg-surface text-text-secondary border-border hover:border-border-bright'}`}>
          {d}
        </button>
      ))}
    </div>
  )
}

// ── Main Settings Page ────────────────────────────────────────────────────────
export default function SettingsPage() {
  const toast = useToast()
  const [settings, setSettings] = useState<Settings>({})
  const [original, setOriginal] = useState<Settings>({})
  const [loading, setLoading]   = useState(true)
  const [saving, setSaving]     = useState(false)
  const [diag, setDiag]         = useState<any>(null)
  const [diagLoading, setDiagLoading] = useState(false)
  const [activeSection, setSection] = useState('download')

  useEffect(() => {
    api.getSettings().then((s: Settings) => {
      setSettings(s); setOriginal(s); setLoading(false)
    }).catch(() => { toast.error('Failed to load settings'); setLoading(false) })
  }, [])

  const set = useCallback((key: string, value: any) => {
    setSettings(prev => ({ ...prev, [key]: value }))
  }, [])

  const hasChanges = JSON.stringify(settings) !== JSON.stringify(original)

  const handleSave = async () => {
    setSaving(true)
    try {
      await api.saveSettings(settings)
      setOriginal({ ...settings })
      toast.success('Settings saved')
    } catch {
      toast.error('Failed to save settings')
    } finally {
      setSaving(false)
    }
  }

  const handleReset = () => {
    setSettings({ ...original })
    toast.info('Changes discarded')
  }

  const loadDiagnostics = async () => {
    setDiagLoading(true)
    try {
      const d = await fetch(`${API_BASE}/api/diagnostics`).then(r => r.json())
      setDiag(d)
    } catch { toast.error('Failed to load diagnostics') }
    finally { setDiagLoading(false) }
  }

  const SECTIONS = [
    { id:'download',    label:'Download',     icon:<HardDrive size={14}/> },
    { id:'quality',     label:'Quality',      icon:<Gauge size={14}/> },
    { id:'network',     label:'Network',      icon:<Wifi size={14}/> },
    { id:'files',       label:'Files',        icon:<FileText size={14}/> },
    { id:'advanced',    label:'Advanced',     icon:<Zap size={14}/> },
    { id:'appearance',  label:'Appearance',   icon:<Monitor size={14}/> },
    { id:'keyboard',    label:'Keyboard',     icon:<Keyboard size={14}/> },
    { id:'night',       label:'Night Window', icon:<Moon size={14}/> },
    { id:'guard',       label:'Quality Guard',icon:<Shield size={14}/> },
    { id:'diagnostics', label:'Diagnostics',  icon:<AlertTriangle size={14}/> },
  ]

  if (loading) return (
    <div className="flex-1 flex items-center justify-center">
      <div className="text-text-muted text-sm">Loading settings...</div>
    </div>
  )

  return (
    <div className="flex-1 flex overflow-hidden">
      {/* Left nav */}
      <div className="w-48 flex-shrink-0 bg-bg border-r border-border py-4 overflow-y-auto">
        <p className="text-xs text-text-muted font-semibold uppercase tracking-wider px-4 mb-3">
          Settings
        </p>
        {SECTIONS.map(s => (
          <button key={s.id} onClick={() => setSection(s.id)}
            className={`w-full flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium
                       transition-colors duration-150 ${
              activeSection === s.id
                ? 'text-accent bg-accent-muted border-r-2 border-accent'
                : 'text-text-secondary hover:text-text-primary hover:bg-surface2'
            }`}>
            <span className={activeSection === s.id ? 'text-accent' : 'text-text-muted'}>
              {s.icon}
            </span>
            {s.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        <div className="p-8 max-w-2xl space-y-8">

          {/* Save bar */}
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-text-primary mb-1">Settings</h1>
              <p className="text-text-secondary text-sm">Configure Rocks D. Downloader</p>
            </div>
            <div className="flex items-center gap-2">
              {hasChanges && (
                <Badge variant="warning" dot>Unsaved changes</Badge>
              )}
              {hasChanges && (
                <Button variant="ghost" size="sm" icon={<RotateCcw size={13}/>} onClick={handleReset}>
                  Discard
                </Button>
              )}
              <Button variant="ghost" size="sm"
                icon={<RotateCcw size={12}/>}
                onClick={()=>{
                  if(confirm('Reset ALL settings to factory defaults?')) {
                    fetch(`${API_BASE}/api/settings/reset`,{method:'POST'})
                      .then(r=>r.json())
                      .then(d=>{ if(d.settings){ setSettings(d.settings); setOriginal(d.settings); toast.success('Settings reset to defaults') } })
                      .catch(()=>toast.error('Reset failed'))
                  }
                }}>
                Reset
              </Button>
              <Button onClick={handleSave} loading={saving}
                icon={<Save size={13}/>}
                variant={hasChanges ? 'primary' : 'ghost'}>
                Save
              </Button>
            </div>
          </div>

          {/* ── Download section ──────────────────────────────────── */}
          <AnimatePresence mode="wait">
            {activeSection === 'download' && (
              <motion.div key="download" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}
                className="space-y-6">
                <Section title="Download" icon={<HardDrive size={15}/>}>
                  <div style={{display:'flex',alignItems:'flex-end',gap:8,padding:'8px 0',borderBottom:'1px solid var(--border-color)'}}>
                    <div style={{flex:1}}>
                      <p style={{fontSize:'13px',fontWeight:500,color:'var(--text-primary)'}}>Save Directory</p>
                      <p style={{fontSize:'11px',color:'var(--text-muted)',marginTop:2}}>Where downloads are saved</p>
                    </div>
                    <div style={{display:'flex',gap:6,alignItems:'center'}}>
                      <input
                        value={settings.save_dir||''}
                        onChange={e=>set('save_dir',e.target.value)}
                        placeholder="~/Downloads"
                        style={{width:200,background:'var(--bg-input)',border:'0.5px solid var(--border-color)',
                          borderRadius:6,padding:'6px 10px',fontSize:12,color:'var(--text-primary)',outline:'none'}}
                      />
                      <button
                                                onClick={async()=>{
                          try {
                            const el=(window as any).electron
                            const folder = await el?.pickFolder?.()
                            if (folder) set('save_path', folder)
                            else if (!el?.pickFolder) toast.info('Browse','Type your folder path directly in the input above')
                          } catch { toast.error('Could not open folder picker') }
                        }}
                        style={{height:30,padding:'0 10px',display:'flex',alignItems:'center',gap:5,
                          background:'var(--bg-secondary)',border:'0.5px solid var(--border-color)',
                          borderRadius:6,cursor:'pointer',fontSize:11,color:'var(--text-secondary)'}}>
                        Browse
                      </button>
                    </div>
                  </div>
                  <TextInput label="Temp Directory" hint="Temporary partial files location"
                    value={settings.temp_dir || ''} placeholder=".rocks_dl_temp"
                    onChange={v => set('temp_dir', v)} />
                  <NumberInput label="Parallel Downloads"
                    hint="Max simultaneous downloads (1–10)"
                    value={settings.max_parallel_downloads || 2}
                    min={1} max={10}
                    onChange={v => set('max_parallel_downloads', v)} />
                  <Select label="Default Engine"
                    hint="Download engine used by default"
                    value={settings.dl_engine || 'standard'}
                    options={[
                      { value:'standard', label:'Standard (yt-dlp)' },
                      { value:'turbo',    label:'Turbo ×16 (aria2c)' },
                    ]}
                    onChange={v => set('dl_engine', v)} />
                  <Select label="Duplicate Job Policy"
                    hint="What to do when the same URL is queued again"
                    value={settings.duplicate_job_policy || 'rename'}
                    options={[
                      { value:'rename',    label:'Rename (add number)' },
                      { value:'skip',      label:'Skip (ignore duplicate)' },
                      { value:'overwrite', label:'Overwrite existing file' },
                      { value:'force',     label:'Force re-download' },
                    ]}
                    onChange={v => set('duplicate_job_policy', v)} />
                  <Select label="File Exists Behavior"
                    value={settings.file_exists_behavior || 'rename'}
                    options={[
                      { value:'rename',    label:'Rename' },
                      { value:'skip',      label:'Skip' },
                      { value:'overwrite', label:'Overwrite' },
                    ]}
                    onChange={v => set('file_exists_behavior', v)} />
                  <NumberInput label="Retry Count"
                    hint="Times to retry on failure (0–8)"
                    value={settings.retry_count ?? 2}
                    min={0} max={8}
                    onChange={v => set('retry_count', v)} />
                  <NumberInput label="Stall Timeout (seconds)"
                    hint="Kill download if no progress for this many seconds"
                    value={settings.stall_timeout ?? 45}
                    min={10} max={300}
                    onChange={v => set('stall_timeout', v)} />
                  <Toggle label="Auto-resume Incomplete Downloads"
                    hint="Resume partially downloaded files on next launch"
                    value={!!settings.auto_resume_incomplete}
                    onChange={v => set('auto_resume_incomplete', v)} />
                  <Toggle label="Delete Temp Files on Success"
                    value={!!settings.delete_temp_on_success}
                    onChange={v => set('delete_temp_on_success', v)} />
                  <Toggle label="Auto Clean Temp on Startup"
                    hint="Remove temp files older than 3 days on launch"
                    value={!!settings.auto_clean_temp_startup}
                    onChange={v => set('auto_clean_temp_startup', v)} />
                  <Toggle label="Low CPU Mode"
                    hint="Forces 1 concurrent fragment — reduces CPU usage"
                    value={!!settings.low_cpu_mode}
                    onChange={v => set('low_cpu_mode', v)} />
                </Section>
              </motion.div>
            )}

            {/* ── Quality section ──────────────────────────────────── */}
            {activeSection === 'quality' && (
              <motion.div key="quality" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}
                className="space-y-6">
                <Section title="Quality & Format" icon={<Gauge size={15}/>}>
                  <Select label="Default Quality"
                    value={settings.default_quality || '1080p'}
                    options={['4K','1440p','1080p','720p','480p','360p','240p','144p','Best']
                      .map(q => ({ value:q, label:q }))}
                    onChange={v => set('default_quality', v)} />
                  <Select label="Container Format"
                    value={settings.container || 'mp4'}
                    options={[
                      { value:'mp4',  label:'MP4' },
                      { value:'mkv',  label:'MKV' },
                      { value:'webm', label:'WebM' },
                    ]}
                    onChange={v => set('container', v)} />
                  <TextInput label="Filename Template"
                    hint="yt-dlp template — e.g. %(title)s or %(id)s"
                    value={settings.filename_template || '%(title)s'}
                    placeholder="%(title)s"
                    onChange={v => set('filename_template', v)} />
                  <NumberInput label="Concurrent Fragments"
                    hint="Parallel fragments per download (1–16)"
                    value={settings.concurrent_frags ?? 4}
                    min={1} max={16}
                    onChange={v => set('concurrent_frags', v)} />
                  <Select label="Encode Mode"
                    hint="For clip/trim operations"
                    value={settings.encode_mode || 'stream'}
                    options={[
                      { value:'stream', label:'Stream Copy (fastest, no re-encode)' },
                      { value:'cpu',    label:'CPU Encode (precise cut points)' },
                    ]}
                    onChange={v => set('encode_mode', v)} />
                  <Select label="Fetch Mode"
                    hint="Controls what info is loaded when you paste a URL"
                    value={settings.fetch_mode || 'default'}
                    options={[
                      { value:'fast',     label:'Fast — title + qualities only (fastest, ~1-2s)' },
                      { value:'default',  label:'Default — title + thumbnail + qualities (recommended, ~2-4s)' },
                      { value:'detailed', label:'Detailed — title + thumbnail + qualities + channel + views + date (~10-20s)' },
                    ]}
                    onChange={v => set('fetch_mode', v)} />
                  <TextInput label="Subtitle Language"
                    hint="Language code — e.g. en, hi, ar, auto"
                    value={settings.sub_lang || 'en'}
                    placeholder="en"
                    onChange={v => set('sub_lang', v)} />
                  <Toggle label="Embed Metadata"
                    hint="Write title, uploader, date into the file"
                    value={!!settings.embed_metadata}
                    onChange={v => set('embed_metadata', v)} />
                  <Toggle label="Embed Chapters"
                    value={!!settings.embed_chapters}
                    onChange={v => set('embed_chapters', v)} />
                </Section>
              </motion.div>
            )}

            {/* ── Network section ──────────────────────────────────── */}
            {activeSection === 'network' && (
              <motion.div key="network" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}
                className="space-y-6">
                <Section title="Network" icon={<Wifi size={15}/>}>
                  <Select label="Network Mode"
                    value={settings.network_mode || 'normal'}
                    options={[
                      { value:'normal',    label:'Normal — full speed' },
                      { value:'throttled', label:'Throttled — 2 MB/s cap' },
                      { value:'night',     label:'Night — 1 MB/s cap' },
                    ]}
                    onChange={v => set('network_mode', v)} />
                  <TextInput label="Speed Limit"
                    hint="e.g. 2M, 500K — leave empty for unlimited"
                    value={settings.speed_limit || ''}
                    placeholder="e.g. 2M"
                    onChange={v => set('speed_limit', v)} />
                  <Toggle label="Intent-aware Routing"
                    hint="Auto-detect if a URL is video, audio, file, or image"
                    value={!!settings.intent_download}
                    onChange={v => set('intent_download', v)} />
                  <Toggle label="Resume DNA"
                    hint="Re-link moved or renamed partial files on resume"
                    value={!!settings.resume_dna}
                    onChange={v => set('resume_dna', v)} />
                </Section>
              </motion.div>
            )}

            {/* ── Files section ─────────────────────────────────────── */}
            {activeSection === 'files' && (
              <motion.div key="files" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}
                className="space-y-6">
                <Section title="Files & Output" icon={<FileText size={15}/>}>
                  <Toggle label="Verify Media After Download"
                    hint="Run ffprobe to confirm duration > 0"
                    value={!!settings.verify_media_probe}
                    onChange={v => set('verify_media_probe', v)} />
                  <Toggle label="Hash Small Files"
                    hint="Compute SHA-256 for files under 50MB"
                    value={!!settings.verify_hash_small}
                    onChange={v => set('verify_hash_small', v)} />
                  <Toggle label="Auto Open Folder on Completion"
                    value={!!settings.auto_open_folder}
                    onChange={v => set('auto_open_folder', v)} />
                  <Select label="Notification Style"
                    value={settings.notification_style || 'both'}
                    options={[
                      { value:'both',   label:'Toast + Sound' },
                      { value:'toast',  label:'Toast only' },
                      { value:'sound',  label:'Sound only' },
                      { value:'silent', label:'Silent' },
                    ]}
                    onChange={v => set('notification_style', v)} />
                  <Toggle label="Notification Sound"
                    value={!!settings.notify_sound}
                    onChange={v => set('notify_sound', v)} />
                </Section>
              </motion.div>
            )}

            {/* ── Advanced section ──────────────────────────────────── */}
            {activeSection === 'advanced' && (
              <motion.div key="advanced" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}
                className="space-y-6">
                <Section title="Advanced" icon={<Zap size={15}/>}>
                  <Toggle label="Preflight Failure Simulation"
                    hint="Warn before starting if tools or disk space are missing"
                    value={!!settings.failure_simulator}
                    onChange={v => set('failure_simulator', v)} />
                  <Toggle label="Capture Diagnostics on Failure"
                    hint="Auto-save diagnostics bundle when a download fails"
                    value={!!settings.diagnostics_include_resume}
                    onChange={v => set('diagnostics_include_resume', v)} />
                  <Select label="UI Density"
                    value={settings.ui_density || 'advanced'}
                    options={[
                      { value:'advanced', label:'Advanced — show all controls' },
                      { value:'compact',  label:'Compact — minimal UI' },
                    ]}
                    onChange={v => set('ui_density', v)} />
                  <Toggle label="Auto-fetch on Paste"
                    hint="Automatically fetch video info when a URL is pasted"
                    value={!!settings.auto_fetch}
                    onChange={v => set('auto_fetch', v)} />
                </Section>
              </motion.div>
            )}

            {/* ── Night Window section ──────────────────────────────── */}
            {activeSection === 'night' && (
              <motion.div key="night" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}
                className="space-y-6">
                <Section title="Smart Night Window" icon={<Moon size={15}/>}>
                  <div className="bg-[#1A1D2E] border border-border rounded-lg p-4 mb-2">
                    <p className="text-xs text-text-secondary leading-relaxed">
                      Defers large downloads to off-peak hours. Downloads above the size threshold
                      will wait until the night window start hour.
                    </p>
                  </div>
                  <Toggle label="Enable Smart Night Window"
                    value={!!settings.smart_night_window}
                    onChange={v => set('smart_night_window', v)} />
                  <SliderInput label="Night Window Start Hour"
                    hint="Hour when night window begins (24h format)"
                    value={settings.night_window_start ?? 1}
                    min={0} max={23} unit="h"
                    onChange={v => set('night_window_start', v)} />
                  <SliderInput label="Night Window End Hour"
                    hint="Hour when night window ends"
                    value={settings.night_window_end ?? 6}
                    min={0} max={23} unit="h"
                    onChange={v => set('night_window_end', v)} />
                  <SliderInput label="Heavy Download Threshold"
                    hint="Downloads larger than this wait for the night window"
                    value={settings.night_heavy_mb ?? 1024}
                    min={128} max={10240} step={128} unit=" MB"
                    onChange={v => set('night_heavy_mb', v)} />
                </Section>
              </motion.div>
            )}

            {/* ── Quality Guard section ─────────────────────────────── */}
            {activeSection === 'guard' && (
              <motion.div key="guard" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}
                className="space-y-6">
                <Section title="Auto-Quality Guard" icon={<Shield size={15}/>}>
                  <div className="bg-[#1A1D2E] border border-border rounded-lg p-4 mb-2">
                    <p className="text-xs text-text-secondary leading-relaxed">
                      Automatically limits download quality based on your data budget and
                      network speed to prevent unexpectedly large files.
                    </p>
                  </div>
                  <Toggle label="Enable Auto-Quality Guard"
                    value={!!settings.auto_quality_guard}
                    onChange={v => set('auto_quality_guard', v)} />
                  <SliderInput label="Data Budget"
                    hint="Maximum MB per download session"
                    value={settings.quality_guard_data_budget_mb ?? 1200}
                    min={50} max={10240} step={50} unit=" MB"
                    onChange={v => set('quality_guard_data_budget_mb', v)} />
                  <SliderInput label="Target Duration Limit"
                    hint="Quality guard targets videos up to this length"
                    value={settings.quality_guard_target_minutes ?? 30}
                    min={2} max={600} step={5} unit=" min"
                    onChange={v => set('quality_guard_target_minutes', v)} />
                  <NumberInput label="Network Speed (Mbps)"
                    hint="Your estimated connection speed — 0 = auto-detect"
                    value={settings.quality_guard_net_mbps ?? 0}
                    min={0} max={10000} step={1}
                    onChange={v => set('quality_guard_net_mbps', v)} />
                </Section>
              </motion.div>
            )}

            {/* ── Diagnostics section ───────────────────────────────── */}
            {activeSection === 'diagnostics' && (
              <motion.div key="diagnostics" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}
                className="space-y-6">
                <Section title="Diagnostics" icon={<AlertTriangle size={15}/>}>
                  <div className="flex gap-2 mb-4 flex-wrap">
                    <Button onClick={loadDiagnostics} loading={diagLoading}
                      icon={<Gauge size={13}/>} variant="ghost">
                      Run Self-Check
                    </Button>
                    <Button
                      icon={<CheckCircle size={13}/>}
                      variant="ghost"
                      onClick={async () => {
                        try {
                          const d = await fetch(`${API_BASE}/api/diagnostics/bundle`).then(r=>r.json())
                          if (d.bundle) {
                            const blob = new Blob([d.bundle], {type:'application/zip'})
                            const a = document.createElement('a')
                            a.href = URL.createObjectURL(blob)
                            a.download = 'rocks_diagnostics.zip'
                            a.click()
                            toast.success('Diagnostics bundle downloaded')
                          }
                        } catch { toast.error('Failed to export diagnostics') }
                      }}>
                      Export Bundle
                    </Button>
                  </div>

                  {diag && (
                    <motion.div initial={{opacity:0,y:6}} animate={{opacity:1,y:0}}
                      className="space-y-3">

                      {/* Tool status */}
                      <div className="grid grid-cols-3 gap-3">
                        {[
                          { label:'yt-dlp',   ok:diag.ytdlp_ok },
                          { label:'ffmpeg',   ok:diag.ffmpeg_ok },
                          { label:'aria2c',   ok:diag.aria2c_ok },
                        ].map(t => (
                          <div key={t.label} className={`p-3 rounded-lg border text-center ${
                            t.ok
                              ? 'bg-[#0F1F1C] border-[#4ECDC444]'
                              : 'bg-[#1F0F0F] border-[#FF475744]'
                          }`}>
                            <p className="text-xs font-mono font-bold mb-1">{t.label}</p>
                            <Badge variant={t.ok ? 'success' : 'danger'}>
                              {t.ok ? 'Found' : 'Missing'}
                            </Badge>
                          </div>
                        ))}
                      </div>

                      {/* Disk space */}
                      <div className="p-3 bg-surface rounded-lg border border-border">
                        <div className="flex justify-between items-center">
                          <span className="text-sm text-text-secondary">Free disk space</span>
                          <span className={`text-sm font-mono font-bold ${
                            diag.disk_free_gb > 5 ? 'text-success'
                            : diag.disk_free_gb > 1 ? 'text-warning'
                            : 'text-danger'
                          }`}>
                            {diag.disk_free_gb} GB
                          </span>
                        </div>
                        <p className="text-xs text-text-muted mt-1">{diag.save_dir}</p>
                      </div>

                      {/* Issues */}
                      {diag.issues?.length > 0 ? (
                        <div className="space-y-2">
                          <p className="text-xs text-text-muted font-semibold uppercase tracking-wide">
                            Issues Found
                          </p>
                          {diag.issues.map((issue: string, i: number) => (
                            <div key={i} className="flex items-start gap-2 p-3
                                                    bg-[#1F1A0F] border border-[#FFE66D44]
                                                    rounded-lg">
                              <AlertTriangle size={13} className="text-warning flex-shrink-0 mt-0.5"/>
                              <p className="text-xs text-warning">{issue}</p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 p-3 bg-[#0F1F1C]
                                       border border-[#4ECDC444] rounded-lg">
                          <CheckCircle size={13} className="text-success"/>
                          <p className="text-xs text-success">All systems operational</p>
                        </div>
                      )}

                      {/* Runtime report */}
                      {diag.report && (
                        <div>
                          <p className="text-xs text-text-muted font-semibold uppercase tracking-wide mb-2">
                            Runtime Report
                          </p>
                          <pre className="text-xs text-text-secondary bg-surface border border-border
                                         rounded-lg p-3 overflow-x-auto font-mono whitespace-pre-wrap">
                            {diag.report}
                          </pre>
                        </div>
                      )}
                    </motion.div>
                  )}
                </Section>
              </motion.div>
            )}
            {/* ── Appearance section ────────────────────────────────── */}
            {activeSection === 'appearance' && (
              <motion.div key="appearance" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}
                className="space-y-6">
                <Section title="Appearance" icon={<Monitor size={15}/>}>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between py-2 border-b border-border">
                      <div>
                        <p className="text-sm font-medium text-text-primary">Theme</p>
                        <p className="text-xs text-text-muted mt-0.5">App color scheme</p>
                      </div>
                      <ThemeButtons onChange={v => set("theme", v)} />
                    </div>

                    <div className="flex items-center justify-between py-2 border-b border-border">
                      <div>
                        <p className="text-sm font-medium text-text-primary">Density</p>
                        <p className="text-xs text-text-muted mt-0.5">Compact mode reduces padding for more content</p>
                      </div>
                      <DensityButtons onChange={v => set("ui_density", v)} />
                    </div>

                    <div className="flex items-center justify-between py-2 border-b border-border">
                      <div>
                        <p className="text-sm font-medium text-text-primary">Always on Top</p>
                        <p className="text-xs text-text-muted mt-0.5">Keep window above all other windows</p>
                      </div>
                      <button
                        onClick={() => {
                          const aot = !(settings.always_on_top ?? false)
                          set('always_on_top', aot)
                          ;(window as any).electronAPI?.alwaysOnTop?.(aot)
                          toast.info(aot ? 'Always on top enabled' : 'Always on top disabled')
                        }}
                        className={`relative w-10 h-5 rounded-full transition-all duration-200 ${
                          settings.always_on_top ? 'bg-accent' : 'bg-surface3'}`}>
                        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all duration-200 ${
                          settings.always_on_top ? 'left-5' : 'left-0.5'}`}/>
                      </button>
                    </div>

                    <div className="flex items-center justify-between py-2">
                      <div>
                        <p className="text-sm font-medium text-text-primary">Sound Notifications</p>
                        <p className="text-xs text-text-muted mt-0.5">Play a chime when a download completes</p>
                      </div>
                      <button
                        onClick={() => set('sound_notifications', !(settings.sound_notifications ?? true))}
                        className={`relative w-10 h-5 rounded-full transition-all duration-200 ${
                          settings.sound_notifications !== false ? 'bg-accent' : 'bg-surface3'}`}>
                        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all duration-200 ${
                          settings.sound_notifications !== false ? 'left-5' : 'left-0.5'}`}/>
                      </button>
                    </div>
                  </div>
                </Section>
              </motion.div>
            )}

            {/* ── Keyboard Shortcuts section ────────────────────────── */}
            {activeSection === 'keyboard' && (
              <motion.div key="keyboard" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}
                className="space-y-6">
                <Section title="Keyboard Shortcuts" icon={<Keyboard size={15}/>}>
                  <div className="space-y-1">
                    {[
                      { keys:['Ctrl','K'],    label:'Open command palette' },
                      { keys:['Ctrl','1'],    label:'Go to Downloader' },
                      { keys:['Ctrl','2'],    label:'Go to Movies' },
                      { keys:['Ctrl','3'],    label:'Go to TV Shows' },
                      { keys:['Ctrl','4'],    label:'Go to Anime' },
                      { keys:['Ctrl','5'],    label:'Go to Manga' },
                      { keys:['Ctrl','H'],    label:'Go to History' },
                      { keys:['Ctrl',','],    label:'Open Settings' },
                      { keys:['Enter'],       label:'Start download (in URL field)' },
                      { keys:['Esc'],         label:'Close dialogs / palette' },
                      { keys:['Double-click'], label:'Show job properties' },
                    ].map(({ keys, label }) => (
                      <div key={label} className="flex items-center justify-between py-2.5 border-b border-border last:border-0">
                        <span className="text-sm text-text-secondary">{label}</span>
                        <div className="flex items-center gap-1">
                          {keys.map((k, i) => (
                            <span key={i} className="flex items-center gap-1">
                              <kbd className="text-[11px] font-mono text-text-primary bg-surface3 border border-border px-2 py-0.5 rounded-md">
                                {k}
                              </kbd>
                              {i < keys.length - 1 && <span className="text-text-muted text-xs">+</span>}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 p-3 bg-accent-muted border border-accent/20 rounded-lg">
                    <div className="flex items-center gap-2 text-accent text-xs font-medium">
                      <Command size={12}/>
                      Tip: Press Ctrl+K from anywhere to open the command palette and search all actions
                    </div>
                  </div>
                </Section>
              </motion.div>
            )}


          </AnimatePresence>

          {/* Bottom save bar */}
          {hasChanges && (
            <motion.div initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}
              className="sticky bottom-0 flex items-center justify-between
                         p-4 bg-surface border border-border rounded-xl shadow-card">
              <p className="text-sm text-text-secondary">You have unsaved changes</p>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={handleReset}>Discard</Button>
                <Button size="sm" loading={saving} icon={<Save size={13}/>} onClick={handleSave}>
                  Save Changes
                </Button>
              </div>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  )
}
