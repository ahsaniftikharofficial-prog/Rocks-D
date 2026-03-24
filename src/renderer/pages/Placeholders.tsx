export function TvPage() {
  return <PlaceholderPage icon="📺" title="TV Shows"
    desc="Full TV season and episode browser with TMDB integration — coming in the next update."/>
}
export function AnimePage() {
  return <PlaceholderPage icon="⚡" title="Anime"
    desc="Anime browser with Crunchyroll, HiDive and auto-source detection — coming soon."/>
}
export function MangaPage() {
  return <PlaceholderPage icon="📖" title="Manga"
    desc="Manga reader and chapter downloader — coming soon."/>
}

function PlaceholderPage({ icon, title, desc }: { icon:string; title:string; desc:string }) {
  return (
    <div style={{flex:1,display:'flex',flexDirection:'column',alignItems:'center',
      justifyContent:'center',gap:16,padding:40,background:'var(--c-base)'}}>
      <div style={{width:64,height:64,borderRadius:16,background:'var(--c-accent-bg)',
        display:'flex',alignItems:'center',justifyContent:'center',fontSize:30}}>
        {icon}
      </div>
      <div style={{textAlign:'center'}}>
        <h1 style={{fontSize:20,fontWeight:700,color:'var(--c-text1)',marginBottom:8}}>{title}</h1>
        <p style={{fontSize:13,color:'var(--c-text3)',maxWidth:320,lineHeight:1.6}}>{desc}</p>
      </div>
      <div style={{display:'flex',alignItems:'center',gap:6,padding:'8px 16px',
        background:'var(--c-surface)',border:'1px solid var(--c-line)',borderRadius:8}}>
        <span style={{fontSize:11,color:'var(--c-text4)'}}>⌛ Coming in a future update</span>
      </div>
    </div>
  )
}
