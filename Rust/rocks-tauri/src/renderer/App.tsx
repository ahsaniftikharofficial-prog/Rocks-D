import { Routes, Route } from 'react-router-dom'
import { useLocation } from 'react-router-dom'
import TitleBar    from './components/TitleBar'
import Sidebar     from './components/Sidebar'
import DownloadPage from './pages/Download'
import MoviesPage   from './pages/Movies'
import HistoryPage  from './pages/History'
import SettingsPage from './pages/Settings'
import ErrorsPage   from './pages/Errors'
import { TvPage, AnimePage, MangaPage } from './pages/Placeholders'


// Theme and density hooks — exported so Settings can use them
import { createContext, useContext, useState } from 'react'

const ThemeCtx   = createContext({ theme:'dark',   setTheme:(_:string)=>{} })
const DensityCtx = createContext({ density:'normal',setDensity:(_:string)=>{} })

export function useTheme()   { return useContext(ThemeCtx) }
export function useDensity() { return useContext(DensityCtx) }

export default function App() {
  const { pathname } = useLocation()
  return (
    <div style={{display:'flex',flexDirection:'column',width:'100%',height:'100%',
      background:'var(--c-base)',overflow:'hidden'}}>
      <TitleBar/>
      <div style={{display:'flex',flex:1,overflow:'hidden'}}>
        <Sidebar/>
        <main style={{flex:1,display:'flex',flexDirection:'column',overflow:'hidden'}}>
          <Routes location={pathname}>
            <Route path="/"         element={<DownloadPage/>}/>
            <Route path="/movies"   element={<MoviesPage/>}/>
            <Route path="/tv"       element={<TvPage/>}/>
            <Route path="/anime"    element={<AnimePage/>}/>
            <Route path="/manga"    element={<MangaPage/>}/>
            <Route path="/history"  element={<HistoryPage/>}/>
            <Route path="/errors"   element={<ErrorsPage/>}/>
            <Route path="/settings" element={<SettingsPage/>}/>
          </Routes>
        </main>
      </div>
    </div>
  )
}
