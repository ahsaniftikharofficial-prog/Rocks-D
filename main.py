import asyncio, json, logging, os, re, shutil, subprocess, sys, time, uuid
from pathlib import Path
from typing import Any, Dict, List, Optional
import httpx
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("rocks")

app = FastAPI(title="Rocks D. Downloader", version="2.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

# Compress JSON responses over 1KB — reduces payload size by ~70%
from fastapi.middleware.gzip import GZipMiddleware
app.add_middleware(GZipMiddleware, minimum_size=1000)

# Explicit thread pool — default Python sizing can starve on low-core machines
# 8 threads: enough for concurrent yt-dlp info fetches + active downloads
import concurrent.futures as _cf
_executor = _cf.ThreadPoolExecutor(max_workers=8, thread_name_prefix="rocks-worker")

jobs: Dict[str, Dict] = {}
history: List[Dict] = []
errors: List[Dict] = []
ws_clients: List[WebSocket] = []
_start_time = time.time()

# ── Settings persistence ───────────────────────────────────────────────────────
# Settings are written to disk on every save so they survive backend restarts.
_SETTINGS_FILE = Path(os.environ.get("APPDATA", Path.home())) / "rocks-d-downloader" / "settings.json"

_SETTINGS_DEFAULTS: Dict = {
    "save_path": str(Path.home() / "Downloads"),
    "max_concurrent": 3, "default_quality": "1080p",
    "theme": "dark", "always_on_top": False, "sound_notifications": True, "turbo_connections": 16,
    "smart_night_window": False, "night_window_start": 1, "night_window_end": 6, "night_heavy_mb": 1024,
    "auto_quality_guard": False, "quality_guard_data_budget_mb": 1200,
    "quality_guard_target_minutes": 30, "quality_guard_net_mbps": 0,
    "auto_open_folder": False, "notification_style": "both", "notify_sound": True,
    "verify_media_probe": False, "verify_hash_small": False,
    "duplicate_job_policy": "rename", "file_exists_behavior": "rename",
    "retry_count": 2, "stall_timeout": 45, "auto_resume_incomplete": True,
    "delete_temp_on_success": True, "auto_clean_temp_startup": False, "low_cpu_mode": False,
    "concurrent_frags": 4, "speed_limit": "", "dl_engine": "standard",
    "container": "mp4", "filename_template": "%(title)s", "sub_lang": "en",
    "encode_mode": "stream", "embed_metadata": False, "embed_chapters": False,
    "network_mode": "normal", "intent_download": True, "resume_dna": True,
    "failure_simulator": False, "diagnostics_include_resume": True,
    "ui_density": "advanced", "auto_fetch": True, "fetch_mode": "default",
}

def _load_settings() -> Dict:
    """Load settings from disk, merging with defaults so new keys always exist."""
    merged = dict(_SETTINGS_DEFAULTS)
    try:
        if _SETTINGS_FILE.exists():
            with open(_SETTINGS_FILE, "r", encoding="utf-8") as f:
                saved = json.load(f)
            merged.update({k: v for k, v in saved.items() if k in _SETTINGS_DEFAULTS})
            log.info(f"Settings loaded from {_SETTINGS_FILE}")
    except Exception as e:
        log.warning(f"Could not load settings ({e}) — using defaults")
    return merged

def _persist_settings(s: Dict) -> None:
    """Write settings to disk. Silently swallows errors so a disk issue never crashes a download."""
    try:
        _SETTINGS_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = _SETTINGS_FILE.with_suffix(".tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(s, f, indent=2)
        tmp.replace(_SETTINGS_FILE)   # atomic replace
    except Exception as e:
        log.warning(f"Could not persist settings: {e}")

# Initialise settings from disk (or defaults if first run)
settings: Dict = _load_settings()

# ── Tool cache — checked once at startup, not on every request ───────────────
_tool_cache: dict = {}

def _tool(name: str) -> bool:
    if name in _tool_cache:
        return _tool_cache[name]
    found = bool(shutil.which(name))
    if not found:
        try:
            r = subprocess.run([name, "--version"], capture_output=True, timeout=5,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            found = r.returncode == 0
        except Exception:
            found = False
    _tool_cache[name] = found
    return found

def _invalidate_tool_cache():
    """Call if PATH changes at runtime (e.g. after installing yt-dlp)."""
    _tool_cache.clear()

async def _broadcast(data):
    dead = []
    for ws in ws_clients:
        try: await ws.send_json(data)
        except Exception: dead.append(ws)
    for ws in dead:
        if ws in ws_clients: ws_clients.remove(ws)

def _fmt_duration(secs):
    if not secs: return ""
    secs = int(secs); h,m,s = secs//3600,(secs%3600)//60,secs%60
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"

def _get_version(tool):
    try:
        r = subprocess.run([tool,"--version"], capture_output=True, text=True, timeout=5,
                           creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
        return r.stdout.strip().split("\n")[0]
    except Exception: return "unknown"

def _is_night_window():
    if not settings.get("smart_night_window",False): return False
    now_h = time.localtime().tm_hour
    start,end = int(settings.get("night_window_start",1)), int(settings.get("night_window_end",6))
    return (start<=now_h<end) if start<=end else (now_h>=start or now_h<end)

def _apply_quality_guard(quality):
    if not settings.get("auto_quality_guard",False): return quality
    budget_mb = float(settings.get("quality_guard_data_budget_mb",1200))
    target_min = float(settings.get("quality_guard_target_minutes",30))
    if target_min<=0: return quality
    budget_kbps = (budget_mb*8*1000)/(target_min*60)
    kbps = {"4K":25000,"1440p":12000,"1080p":5000,"720p":2500,"480p":1200,"360p":600,"240p":300,"144p":150}
    order = ["4K","1440p","1080p","720p","480p","360p","240p","144p"]
    if kbps.get(quality,5000)<=budget_kbps: return quality
    idx = order.index(quality) if quality in order else 2
    for i in range(idx, len(order)):
        if kbps[order[i]]<=budget_kbps: return order[i]
    return order[-1]

def _log_error(job, error_msg, error_code="UNKNOWN"):
    errors.append({"key":job.get("id",""),"url":job.get("url",""),"title":job.get("title",""),
                   "task":job.get("task","video"),"error":error_msg,"error_code":error_code,"ts":time.time()})
    if len(errors)>500: errors.pop(0)

def _reveal_in_explorer(path):
    try:
        if sys.platform=="win32": subprocess.Popen(["explorer","/select,",os.path.normpath(path)])
        elif sys.platform=="darwin": subprocess.Popen(["open","-R",path])
        else: subprocess.Popen(["xdg-open",os.path.dirname(path)])
    except Exception as e: log.warning(f"reveal failed: {e}")

def _open_folder(path):
    try:
        if sys.platform=="win32": os.startfile(os.path.normpath(path))
        elif sys.platform=="darwin": subprocess.Popen(["open",path])
        else: subprocess.Popen(["xdg-open",path])
    except Exception: pass

def _classify_error(msg):
    m=(msg or "").lower()
    if "429" in m or "rate limit" in m: return "RATE_LIMIT"
    if "403" in m: return "HTTP_403"
    if "geo" in m: return "GEO_BLOCK"
    if "sign in" in m or "login" in m: return "LOGIN_REQUIRED"
    if "captcha" in m or "bot" in m: return "BOT_CHALLENGE"
    if "ssl" in m or "tls" in m: return "SSL_TLS"
    if "dns" in m or "name resolv" in m: return "DNS_RESOLVE"
    if "no space" in m: return "DISK_IO"
    if "permission" in m: return "PERMISSION"
    if "unsupported url" in m: return "UNSUPPORTED"
    if "timeout" in m or "stall" in m: return "STALL_TIMEOUT"
    return "UNKNOWN"

# ── Status ──────────────────────────────────────────────────────────────────────

@app.get("/api/status")
async def get_status():
    return {"ok":True,"version":"2.0.0","uptime_sec":round(time.time()-_start_time),
            "active_jobs":len([j for j in jobs.values() if j.get("status")=="downloading"]),
            "total_jobs":len(jobs),"ytdlp_ok":_tool("yt-dlp"),"ffmpeg_ok":_tool("ffmpeg")}

# ── Info ────────────────────────────────────────────────────────────────────────

# Shared HTTP client — reuse TCP connections across requests
_http = httpx.AsyncClient(
    timeout=httpx.Timeout(connect=3.0, read=5.0, write=3.0, pool=None),
    http2=False,
    limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
)


# ── Platform quality defaults (instant, no yt-dlp) ────────────────────────────
_PLATFORM_QUALITIES = {
    "youtube":     [{"label":"4K","height":2160},{"label":"1440p","height":1440},
                    {"label":"1080p","height":1080},{"label":"720p","height":720},
                    {"label":"480p","height":480},{"label":"360p","height":360}],
    "tiktok":      [{"label":"HD","height":1080},{"label":"SD","height":540}],
    "instagram":   [{"label":"1080p","height":1080},{"label":"720p","height":720}],
    "twitter":     [{"label":"1080p","height":1080},{"label":"720p","height":720}],
    "facebook":    [{"label":"1080p","height":1080},{"label":"720p","height":720},{"label":"480p","height":480}],
    "reddit":      [{"label":"1080p","height":1080},{"label":"720p","height":720}],
    "vimeo":       [{"label":"1080p","height":1080},{"label":"720p","height":720},{"label":"360p","height":360}],
    "dailymotion": [{"label":"1080p","height":1080},{"label":"720p","height":720},{"label":"480p","height":480}],
    "twitch":      [{"label":"1080p","height":1080},{"label":"720p","height":720}],
    "bilibili":    [{"label":"1080p","height":1080},{"label":"720p","height":720},{"label":"480p","height":480}],
    "soundcloud":  [{"label":"MP3 HQ","height":0}],
    "generic":     [{"label":"Best","height":0},{"label":"1080p","height":1080},{"label":"720p","height":720}],
}

def _yt_vid_id(url):
    import re as _r
    for p in [r"[?&]v=([A-Za-z0-9_-]{11})",r"youtu\.be/([A-Za-z0-9_-]{11})",
               r"youtube\.com/shorts/([A-Za-z0-9_-]{11})"]:
        m = _r.search(p, url)
        if m: return m.group(1)
    return None

@app.get("/api/info/quick")
async def get_info_quick(url: str):
    """Instant preview: title + thumbnail + quality defaults in < 1s. Zero yt-dlp."""
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(connect=2.0, read=3.0, write=2.0, pool=None)) as hc:
            platform = "youtube" if ("youtube.com" in url or "youtu.be" in url) else "generic"
            qs = [dict(q, fps=None, size=0, size_str="")
                  for q in _PLATFORM_QUALITIES.get(platform, _PLATFORM_QUALITIES["generic"])]

            title, thumbnail, uploader = "", "", ""
            vid = _yt_vid_id(url)
            if vid:
                thumbnail = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
                try:
                    r = await hc.get(f"https://www.youtube.com/oembed?url={url}&format=json")
                    if r.status_code == 200:
                        d = r.json()
                        title    = d.get("title","")
                        uploader = d.get("author_name","")
                except Exception: pass
            else:
                try:
                    r = await hc.get(f"https://www.youtube.com/oembed?url={url}&format=json")
                    if r.status_code == 200:
                        d = r.json()
                        title     = d.get("title","")
                        thumbnail = d.get("thumbnail_url","")
                        uploader  = d.get("author_name","")
                except Exception: pass

            if not title:
                import re as _r
                m = _r.search(r"://(?:www\.)?([^/]+)", url)
                title = m.group(1) if m else url

            return {"url":url,"title":title,"thumbnail":thumbnail,"uploader":uploader,
                    "view_count":None,"upload_date":None,"duration":None,"duration_str":"",
                    "description":"","qualities":[],"formats":[],"is_quick":True,
                    "qualities_confirmed":False}
    except Exception:
        return {"url":url,"title":url,"thumbnail":"","uploader":"","view_count":None,
                "upload_date":None,"duration":None,"duration_str":"","description":"",
                "qualities":[],"formats":[],"is_quick":True,
                "qualities_confirmed":False}

@app.get("/api/info/qualities")
async def get_info_qualities(url: str):
    """Real quality list. Innertube fast path (~300ms) then yt-dlp fallback."""
    loop = asyncio.get_event_loop()
    try:
        return await asyncio.wait_for(
            loop.run_in_executor(_executor, _ytdlp_qualities_only, url), timeout=15.0)
    except asyncio.TimeoutError:
        # Timeout — return Best so frontend never gets stuck on skeleton
        return {"qualities": [{"label":"Best","height":0,"fps":None,"size":0,"size_str":""}],
                "qualities_confirmed": True, "error": "Timed out — showing Best"}
    except Exception as e:
        return {"qualities": [{"label":"Best","height":0,"fps":None,"size":0,"size_str":""}],
                "qualities_confirmed": True, "error": str(e)}

# ── YouTube video ID extraction ───────────────────────────────────────────────
import re as _re_mod

def _yt_video_id(url: str):
    for pat in [r"[?&]v=([A-Za-z0-9_-]{11})",
                r"youtu\.be/([A-Za-z0-9_-]{11})",
                r"youtube\.com/shorts/([A-Za-z0-9_-]{11})",
                r"youtube\.com/embed/([A-Za-z0-9_-]{11})"]:
        m = _re_mod.search(pat, url)
        if m: return m.group(1)
    return None

def _innertube_qualities(video_id: str) -> list:
    """
    Fetch real format list from YouTube Innertube API (~300ms, no subprocess).
    Uses the Android client which returns clean itag-based format list.
    Returns list of {"label","height","fps","size","size_str"} or [] on failure.
    """
    import urllib.request, urllib.error

    # Android client payload — same client yt-dlp uses internally
    payload = json.dumps({
        "context": {
            "client": {
                "clientName": "ANDROID",
                "clientVersion": "19.09.37",
                "androidSdkVersion": 30,
                "hl": "en",
                "gl": "US",
            }
        },
        "videoId": video_id,
        "contentCheckOk": True,
        "racyCheckOk": True,
    }).encode()

    req = urllib.request.Request(
        "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
        data=payload,
        headers={
            "Content-Type":    "application/json",
            "User-Agent":      "com.google.android.youtube/19.09.37 (Linux; U; Android 11)",
            "X-YouTube-Client-Name":    "3",
            "X-YouTube-Client-Version": "19.09.37",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=6) as resp:
            data = json.loads(resp.read())
    except Exception:
        return []

    streaming = data.get("streamingData", {})
    formats   = streaming.get("formats", []) + streaming.get("adaptiveFormats", [])
    if not formats:
        return []

    HL = {2160:"4K", 1440:"1440p", 1080:"1080p", 720:"720p",
          480:"480p",  360:"360p",   240:"240p",   144:"144p"}

    seen: set = set()
    qs: list = []
    for f in sorted(formats, key=lambda x: x.get("height", 0) or 0, reverse=True):
        h   = int(f.get("height") or 0)
        mime = str(f.get("mimeType") or "")
        if not h: continue
        if "audio/mp4" in mime or "audio/webm" in mime: continue  # audio-only
        if h in seen: continue
        seen.add(h)
        fps       = f.get("fps")
        cl        = f.get("contentLength")
        sz        = int(cl) if cl else 0
        label     = HL.get(h, f"{h}p")
        size_str  = _fmt_bytes(float(sz)) if sz else ""
        qs.append({"label": label, "height": h, "fps": fps,
                   "size": sz, "size_str": size_str})
    return qs


def _ytdlp_qualities_only(url: str) -> dict:
    """
    Real quality list for ANY URL.
    YouTube: Innertube API first (~300ms) → yt-dlp fallback.
    Everything else: yt-dlp with --no-check-formats.
    """
    hl = {2160:"4K",1440:"1440p",1080:"1080p",720:"720p",
          480:"480p",360:"360p",240:"240p",144:"144p"}

    # ── Fast path: YouTube Innertube ─────────────────────────────────────────
    vid = _yt_video_id(url)
    if vid:
        qs = _innertube_qualities(vid)
        if qs:
            return {"qualities": qs, "qualities_confirmed": True}
        # Innertube failed (age-restricted, private, etc.) → fall through to yt-dlp

    # ── Universal fallback: yt-dlp ────────────────────────────────────────────
    # Use --dump-single-json — more reliable than --print for format extraction
    cmd = ["yt-dlp","--no-playlist","--no-warnings","--no-check-formats",
           "--no-check-certificates","--skip-download",
           "--socket-timeout","15",
           "--extractor-args","youtube:player_client=android",
           "--dump-single-json", url]
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=20,
                           creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
        if r.returncode == 0 and r.stdout.strip():
            try:
                info = json.loads(r.stdout.strip())
                fmts = info.get("formats") or []
                seen: set = set()
                qs = []
                audio_sz = max((f.get("filesize") or f.get("filesize_approx") or 0
                                for f in fmts if not f.get("height")), default=0)
                for f in sorted(fmts, key=lambda x: int(x.get("height") or 0), reverse=True):
                    h  = int(f.get("height") or 0)
                    vc = str(f.get("vcodec") or "").lower()
                    if not h or vc in ("none","null"): continue
                    if h in seen: continue
                    seen.add(h)
                    sz = (f.get("filesize") or f.get("filesize_approx") or 0) + audio_sz
                    qs.append({"label":hl.get(h,f"{h}p"),"height":h,"fps":f.get("fps"),
                               "size":sz,"size_str":_fmt_bytes(float(sz)) if sz else ""})
                if qs:
                    return {"qualities":qs,"qualities_confirmed":True}
            except Exception:
                pass
    except Exception:
        pass
    # Ultimate fallback — at least give the user something to click
    return {"qualities":[{"label":"Best","height":0,"fps":None,"size":0,"size_str":""}],
            "qualities_confirmed":True}


@app.get("/api/info/full")
async def get_info_full(url: str):
    loop = asyncio.get_event_loop()
    try: return await loop.run_in_executor(_executor, _ytdlp_info, url)
    except Exception as e: log.error(f"info error: {e}"); raise

@app.get("/api/info")
async def get_info(url: str): return await get_info_full(url)

def _ytdlp_info(url):
    cmd=["yt-dlp","--dump-json","--no-playlist","--skip-download","--no-warnings",url]
    try:
        r=subprocess.run(cmd,capture_output=True,text=True,timeout=60,
                         creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
        if r.returncode!=0: raise RuntimeError(r.stderr.strip() or "yt-dlp failed")
        info=json.loads(r.stdout)
    except subprocess.TimeoutExpired: raise RuntimeError("yt-dlp timed out")
    formats=info.get("formats",[])
    seen=set(); qualities=[]
    hl={2160:"4K",1440:"1440p",1080:"1080p",720:"720p",480:"480p",360:"360p",240:"240p",144:"144p"}
    for fmt in sorted(formats,key=lambda f:f.get("height") or 0,reverse=True):
        h=fmt.get("height")
        if not h or h in seen: continue
        if fmt.get("vcodec") in ("none",None) and not fmt.get("video_ext"): continue
        seen.add(h)
        qualities.append({"label":hl.get(h,f"{h}p"),"height":h,"fps":fmt.get("fps"),
                          "vcodec":fmt.get("vcodec",""),"ext":fmt.get("ext","mp4")})
    qualities.append({"label":"Best","height":9999,"fps":None,"vcodec":"","ext":"mp4"})
    ud=info.get("upload_date","")
    if ud and len(ud)==8: ud=f"{ud[:4]}-{ud[4:6]}-{ud[6:]}"
    return {"url":url,"title":info.get("title",""),"thumbnail":info.get("thumbnail",""),
            "uploader":info.get("uploader",info.get("channel","")),"view_count":info.get("view_count"),
            "upload_date":ud,"duration":info.get("duration"),
            "duration_str":_fmt_duration(info.get("duration")),
            "description":(info.get("description","") or "")[:300],
            "qualities":qualities,"formats":[f.get("ext") for f in formats if f.get("ext")][:20],"is_quick":False}


@app.get("/api/info/detailed")
async def get_info_detailed(url: str):
    """
    All metadata in one call: title, thumbnail, uploader, views, date,
    duration, description, AND real confirmed qualities.
    Uses yt-dlp --dump-single-json. Slower (~5-15s) but complete.
    """
    loop = asyncio.get_event_loop()
    try:
        return await asyncio.wait_for(
            loop.run_in_executor(_executor, _ytdlp_info, url), timeout=30.0)
    except asyncio.TimeoutError:
        return {"error": "Timed out", "qualities": [], "qualities_confirmed": False}
    except Exception as e:
        return {"error": str(e), "qualities": [], "qualities_confirmed": False}

# ── Playlist ────────────────────────────────────────────────────────────────────

@app.get("/api/playlist/expand")
async def expand_playlist(url: str):
    loop=asyncio.get_event_loop()
    try:
        items=await asyncio.wait_for(loop.run_in_executor(None,_ytdlp_playlist,url),timeout=30.0)
        return {"items":items,"count":len(items)}
    except asyncio.TimeoutError: return JSONResponse({"error":"Timed out"},status_code=408)
    except Exception as e: return JSONResponse({"error":str(e)},status_code=500)

def _ytdlp_playlist(url):
    cmd=["yt-dlp","--flat-playlist","--dump-json","--no-warnings",url]
    r=subprocess.run(cmd,capture_output=True,text=True,timeout=30,
                     creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    items=[]
    for line in r.stdout.strip().split("\n"):
        if not line.strip(): continue
        try:
            info=json.loads(line)
            items.append({"url":info.get("url") or f"https://www.youtube.com/watch?v={info.get('id','')}",
                          "title":info.get("title",""),"thumbnail":info.get("thumbnail",""),
                          "duration_str":_fmt_duration(info.get("duration"))})
        except Exception: continue
    return items

# ── Download ────────────────────────────────────────────────────────────────────

class DownloadRequest(BaseModel):
    url: str; quality: str="1080p"; audio_only: bool=False; subtitles: bool=False
    thumbnail_only: bool=False; turbo: bool=False; trim: Optional[Dict]=None; task: Optional[str]=None

class BatchRequest(BaseModel):
    urls: List[str]; quality: str="1080p"; audio_only: bool=False
    subtitles: bool=False; turbo: bool=False; task: Optional[str]=None

def _make_job(url, req):
    jid=str(uuid.uuid4())
    task=req.task or ("audio" if req.audio_only else "thumb" if req.thumbnail_only else "subs" if req.subtitles else "video")
    return {"id":jid,"url":url,"title":url,"thumbnail":"","status":"pending","progress":0.0,
            "speed":"","eta":"","quality":req.quality,"audio_only":req.audio_only,"task":task,
            "error":None,"file_path":None,"created_at":time.time()}

@app.post("/api/download")
async def start_download(req: DownloadRequest):
    policy=settings.get("duplicate_job_policy","rename")
    if policy=="skip":
        existing=next((j for j in jobs.values() if j["url"]==req.url and j["status"] not in ("complete","error","cancelled")),None)
        if existing: return {"job_id":existing["id"],"status":"skipped","reason":"duplicate"}
    save_path=settings.get("save_path",str(Path.home()/"Downloads"))
    job=_make_job(req.url,req); jobs[job["id"]]=job
    asyncio.create_task(_run_download(job["id"],req,save_path))
    return {"job_id":job["id"],"status":"queued"}

@app.post("/api/download/start")
async def start_download_compat(req: DownloadRequest): return await start_download(req)

@app.post("/api/download/batch")
async def start_batch(req: BatchRequest):
    save_path=settings.get("save_path",str(Path.home()/"Downloads"))
    job_ids=[]
    for url in req.urls:
        url=url.strip()
        if not url: continue
        single=DownloadRequest(url=url,quality=req.quality,audio_only=req.audio_only,
                               subtitles=req.subtitles,turbo=req.turbo,task=req.task)
        job=_make_job(url,single); jobs[job["id"]]=job
        asyncio.create_task(_run_download(job["id"],single,save_path))
        job_ids.append(job["id"])
    return {"job_ids":job_ids,"count":len(job_ids),"status":"queued"}

async def _run_download(job_id, req, save_path):
    loop=asyncio.get_event_loop()
    # Night window
    if settings.get("smart_night_window",False) and not _is_night_window():
        qmb={"4K":4000,"1440p":2000,"1080p":800,"720p":400,"480p":200,"360p":100,"240p":50,"144p":20,"Best":800}
        if qmb.get(req.quality,500)>=float(settings.get("night_heavy_mb",1024)):
            jobs[job_id]["status"]="pending"; jobs[job_id]["eta"]="Waiting for night window…"
            await _broadcast({"type":"status","job_id":job_id,"status":"pending","eta":"Waiting for night window…"})
            while not _is_night_window():
                await asyncio.sleep(60)
                if jobs.get(job_id,{}).get("status")=="cancelled": return
    # Quality guard
    guarded=_apply_quality_guard(req.quality)
    if guarded!=req.quality:
        jobs[job_id]["quality"]=guarded
        await _broadcast({"type":"status","job_id":job_id,"quality_guarded":True,"quality":guarded})
    jobs[job_id]["status"]="downloading"
    await _broadcast({"type":"status","job_id":job_id,"status":"downloading"})
    try:
        await loop.run_in_executor(_executor,_ytdlp_download,job_id,
            DownloadRequest(url=req.url,quality=guarded,audio_only=req.audio_only,
                            subtitles=req.subtitles,thumbnail_only=req.thumbnail_only,
                            turbo=req.turbo,trim=req.trim,task=req.task),save_path)
        jobs[job_id]["status"]="complete"; jobs[job_id]["progress"]=100.0
        await _broadcast({"type":"complete","job_id":job_id,"title":jobs[job_id].get("title",""),
                          "file_path":jobs[job_id].get("file_path","")})
        completed_at = time.time()
        hist_entry = {
            **jobs[job_id],
            "key": f"{jobs[job_id].get('id', job_id)}_{int(completed_at)}",
            "completed_at": completed_at,
            "ts": completed_at,
        }
        history.append(hist_entry)
        if settings.get("auto_open_folder",False):
            fp=jobs[job_id].get("file_path","")
            if fp: _open_folder(os.path.dirname(fp))
    except Exception as e:
        err=str(e); code=_classify_error(err)
        jobs[job_id]["status"]="error"; jobs[job_id]["error"]=err
        await _broadcast({"type":"error","job_id":job_id,"error":err,"error_code":code})
        _log_error(jobs[job_id],err,code)

def _parse_progress(job_id, line, re_mod):
    if "[download]" not in line: return
    pm=re_mod.search(r"(\d+\.?\d*)%",line)
    sm=re_mod.search(r"at\s+([\d.]+\w+/s)",line)
    em=re_mod.search(r"ETA\s+(\S+)",line)
    changed = False
    if pm:
        new_pct = float(pm.group(1))
        # Only broadcast on meaningful change (≥1%) to avoid flooding the WS
        old_pct = jobs[job_id].get("progress", 0)
        if abs(new_pct - old_pct) >= 1.0 or new_pct >= 99.9:
            jobs[job_id]["progress"] = new_pct
            changed = True
    if sm: jobs[job_id]["speed"]=sm.group(1)
    if em: jobs[job_id]["eta"]=em.group(1)
    if changed:
        # Schedule broadcast on the asyncio event loop from this sync thread
        try:
            loop = asyncio.get_event_loop()
            asyncio.run_coroutine_threadsafe(
                _broadcast({
                    "type": "progress",
                    "job_id": job_id,
                    "progress": jobs[job_id]["progress"],
                    "speed": jobs[job_id].get("speed", ""),
                    "eta": jobs[job_id].get("eta", ""),
                    "status": "downloading",
                }),
                loop,
            )
        except Exception:
            pass  # loop not running yet — progress will be polled via /api/jobs

def _parse_dest(job_id, line):
    import re as r
    # Destination line → file path
    m=r.search(r"\[download\] Destination:\s+(.+)",line)
    if m:
        p=m.group(1).strip()
        if p and not p.endswith((".part",".ytdl")):
            jobs[job_id]["file_path"]=p
            # Derive title from filename if still showing raw URL
            if jobs[job_id].get("title","").startswith(("http://","https://")):
                stem = os.path.splitext(os.path.basename(p))[0]
                if stem: jobs[job_id]["title"] = stem
    # Merger line → final merged path
    m2=r.search(r'\[Merger\] Merging formats into "(.+)"',line)
    if m2: jobs[job_id]["file_path"]=m2.group(1).strip()
    # yt-dlp info line: [youtube] ID: title
    m3=r.search(r'\[\w+\] [\w-]+: (.+)',line)
    if m3 and "Downloading" not in line and "webpage" not in line:
        title_candidate = m3.group(1).strip()
        if (len(title_candidate) > 4 and
            jobs[job_id].get("title","").startswith(("http://","https://"))):
            jobs[job_id]["title"] = title_candidate[:200]

def _ytdlp_download(job_id, req, save_path):
    task=req.task or ("audio" if req.audio_only else "thumb" if req.thumbnail_only else "subs" if req.subtitles else "video")
    os.makedirs(save_path,exist_ok=True)
    tmpl=settings.get("filename_template","%(title)s")
    base_out=os.path.join(save_path,tmpl+".%(ext)s")

    if task=="thumb":
        cmd=["yt-dlp","--skip-download","--write-thumbnail","--convert-thumbnails","jpg",
             "-o",os.path.join(save_path,"%(title)s_thumb.%(ext)s"),"--no-warnings",req.url]
    elif task=="subs":
        lang=str(settings.get("sub_lang","en") or "en").strip()
        cmd=["yt-dlp","--skip-download","--write-subs","--write-auto-subs",
             "--convert-subs","srt","--sub-lang",lang,"-o",base_out,"--no-warnings",req.url]
    elif task=="audio" or req.audio_only:
        cmd=["yt-dlp","-f","bestaudio/best","-x","--audio-format","mp3","--audio-quality","0",
             "-o",os.path.join(save_path,tmpl+"_audio.%(ext)s"),
             "--progress","--newline","--no-warnings"]
        if req.trim and req.trim.get("start"):
            cmd+=["--download-sections",f"*{req.trim['start']}-{req.trim.get('end','inf')}"]
        cmd.append(req.url)
    else:
        hm={"4K":2160,"1440p":1440,"1080p":1080,"720p":720,"480p":480,"360p":360,"240p":240,"144p":144}
        h=hm.get(req.quality)
        fmt=f"bestvideo[height<={h}]+bestaudio/best[height<={h}]/best" if h else "bestvideo+bestaudio/best"
        container=str(settings.get("container","mp4"))
        cmd=["yt-dlp","--format",fmt,"-o",base_out,"--merge-output-format",container,
             "--progress","--newline","--no-warnings","--continue",
             "--socket-timeout","30",      # fail fast on stalled connections
             "--retries","3",              # auto-retry transient errors
             "--fragment-retries","3",     # retry individual fragments
             "--no-check-certificates",   # skip slow TLS chain verification
             "--extractor-args","youtube:player_client=android",  # faster YT extraction
             ]
        cf=int(settings.get("concurrent_frags",4))
        if settings.get("low_cpu_mode",False): cf=1
        if cf>1: cmd+=["--concurrent-fragments",str(cf)]
        if req.turbo and _tool("aria2c"):
            cmd+=["--downloader","aria2c","--downloader-args","aria2c:-x 16 -s 16 -k 1M --continue=true"]
        sl=str(settings.get("speed_limit","")).strip()
        if sl: cmd+=["--rate-limit",sl]
        if req.subtitles:
            lang=str(settings.get("sub_lang","en") or "en")
            cmd+=["--write-subs","--write-auto-subs","--sub-lang",lang]
        if settings.get("embed_metadata",False): cmd+=["--embed-metadata"]
        if settings.get("embed_chapters",False): cmd+=["--embed-chapters"]
        if req.trim and req.trim.get("start"):
            cmd+=["--download-sections",f"*{req.trim['start']}-{req.trim.get('end','inf')}"]
        cmd.append(req.url)

    proc=subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,
                          creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    jobs[job_id]["_pid"]=proc.pid
    for line in proc.stdout:
        line=line.strip(); _parse_progress(job_id,line,r_); _parse_dest(job_id,line)
    proc.wait()
    if proc.returncode not in (0,None):
        raise RuntimeError(f"yt-dlp exited {proc.returncode}")

# ── Jobs ────────────────────────────────────────────────────────────────────────

@app.get("/api/jobs")
async def get_jobs(): return {"jobs":list(jobs.values())}

@app.delete("/api/jobs/{job_id}")
async def cancel_job(job_id: str):
    job=jobs.get(job_id)
    if not job: return JSONResponse({"error":"not found"},status_code=404)
    pid=job.get("_pid")
    if pid:
        try:
            if sys.platform == "win32":
                subprocess.run(
                    ["taskkill", "/PID", str(pid), "/T", "/F"],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    timeout=4.0, check=False,
                )
            else:
                import signal; os.kill(pid, signal.SIGTERM)
        except Exception: pass
    job["status"]="cancelled"
    await _broadcast({"type":"status","job_id":job_id,"status":"cancelled"})
    return {"ok":True}

@app.delete("/api/jobs/{job_id}/clear")
async def clear_job(job_id: str):
    jobs.pop(job_id,None); return {"ok":True}

@app.post("/api/jobs/{job_id}/pause")
async def pause_job(job_id: str):
    job=jobs.get(job_id)
    if not job: return JSONResponse({"error":"not found"},status_code=404)
    pid=job.get("_pid")
    if pid and sys.platform!="win32":
        try:
            import signal; os.kill(pid,signal.SIGSTOP)
        except Exception: pass
    job["status"]="paused"
    await _broadcast({"type":"status","job_id":job_id,"status":"paused"})
    return {"ok":True}

@app.post("/api/jobs/{job_id}/resume")
async def resume_job(job_id: str):
    job=jobs.get(job_id)
    if not job: return JSONResponse({"error":"not found"},status_code=404)
    pid=job.get("_pid")
    if pid and sys.platform!="win32":
        try:
            import signal; os.kill(pid,signal.SIGCONT)
        except Exception: pass
    job["status"]="downloading"
    await _broadcast({"type":"status","job_id":job_id,"status":"downloading"})
    return {"ok":True}

@app.post("/api/jobs/{job_id}/reveal")
async def reveal_job_file(job_id: str):
    job=jobs.get(job_id)
    if not job: return JSONResponse({"error":"not found"},status_code=404)
    fp=job.get("file_path","")
    if fp and os.path.exists(fp):
        _reveal_in_explorer(fp); return {"ok":True,"path":fp}
    sp=settings.get("save_path",str(Path.home()/"Downloads"))
    _open_folder(sp); return {"ok":True,"path":sp}

# ── Queue controls ──────────────────────────────────────────────────────────────

@app.post("/api/queue/pause-all")
async def pause_all():
    paused=[]
    for jid,job in jobs.items():
        if job.get("status")=="downloading":
            pid=job.get("_pid")
            if pid and sys.platform!="win32":
                try:
                    import signal; os.kill(pid,signal.SIGSTOP)
                except Exception: pass
            job["status"]="paused"; paused.append(jid)
    await _broadcast({"type":"queue_paused","count":len(paused)})
    return {"ok":True,"paused":paused}

@app.post("/api/queue/resume-all")
async def resume_all():
    resumed=[]
    for jid,job in jobs.items():
        if job.get("status")=="paused":
            pid=job.get("_pid")
            if pid and sys.platform!="win32":
                try:
                    import signal; os.kill(pid,signal.SIGCONT)
                except Exception: pass
            job["status"]="downloading"; resumed.append(jid)
    await _broadcast({"type":"queue_resumed","count":len(resumed)})
    return {"ok":True,"resumed":resumed}

@app.post("/api/queue/stop-all")
async def stop_all():
    stopped=[]
    for jid,job in jobs.items():
        if job.get("status") in ("downloading","paused","pending"):
            pid=job.get("_pid")
            if pid:
                try:
                    if sys.platform == "win32":
                        subprocess.run(["taskkill","/PID",str(pid),"/T","/F"],
                            stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                            creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0),
                            timeout=4.0,check=False)
                    else:
                        import signal; os.kill(pid,signal.SIGTERM)
                except Exception: pass
            job["status"]="cancelled"; stopped.append(jid)
    await _broadcast({"type":"queue_stopped","count":len(stopped)})
    return {"ok":True,"stopped":stopped}

@app.delete("/api/queue/completed")
async def remove_completed():
    done=[jid for jid,j in list(jobs.items()) if j.get("status") in ("complete","error","cancelled")]
    for jid in done: jobs.pop(jid,None)
    return {"ok":True,"removed":done}

@app.delete("/api/queue/all")
async def remove_all_jobs():
    for job in list(jobs.values()):
        if job.get("status") in ("downloading","paused"):
            pid=job.get("_pid")
            if pid:
                try:
                    if sys.platform == "win32":
                        subprocess.run(["taskkill","/PID",str(pid),"/T","/F"],
                            stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                            creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0),
                            timeout=4.0,check=False)
                    else:
                        import signal; os.kill(pid,signal.SIGTERM)
                except Exception: pass
    jobs.clear(); return {"ok":True}

# ── History ─────────────────────────────────────────────────────────────────────

@app.get("/api/history")
async def get_history():
    # Return both formats: list for History page, nested for compatibility
    return list(reversed(history))

@app.delete("/api/history")
async def clear_history(): history.clear(); return {"ok":True}

# ── Error Center ─────────────────────────────────────────────────────────────────

@app.get("/api/errors")
async def get_errors(): return list(reversed(errors))

@app.delete("/api/errors")
async def clear_errors_route(): errors.clear(); return {"ok":True}

# ── Settings ──────────────────────────────────────────────────────────────────────

@app.get("/api/settings")
async def get_settings(): return settings

@app.put("/api/settings")
async def update_settings_put(data: Dict[str,Any]):
    settings.update(data)
    _persist_settings(settings)
    return settings

@app.post("/api/settings")
async def update_settings_post(data: Dict[str,Any]):
    payload = data.get("settings", data)
    settings.update(payload)
    _persist_settings(settings)
    return settings

# ── Speed Profile ─────────────────────────────────────────────────────────────────

@app.get("/api/speed-profile")
async def get_speed_profile():
    entries=[{"ts":h.get("completed_at",0),"speed":h.get("speed","")} for h in history[-50:] if h.get("speed")]
    return {"profile":entries,"count":len(entries)}

# ── Resume Map ──────────────────────────────────────────────────────────────────────

@app.get("/api/resume-map")
async def get_resume_map():
    resumable={jid:j for jid,j in jobs.items() if j.get("status") in ("paused","cancelled","error")}
    return {"resume_map":resumable,"count":len(resumable)}

# ── Diagnostics ─────────────────────────────────────────────────────────────────────

@app.get("/api/diagnostics")
async def get_diagnostics():
    sp=settings.get("save_path",str(Path.home()/"Downloads"))
    try: disk_free_gb=round(shutil.disk_usage(sp).free/1e9,1)
    except Exception: disk_free_gb=-1
    issues=[]
    if not _tool("yt-dlp"): issues.append("yt-dlp not found — downloads will fail")
    if not _tool("ffmpeg"): issues.append("ffmpeg not found — video merging unavailable")
    if disk_free_gb>=0 and disk_free_gb<1: issues.append(f"Low disk space: {disk_free_gb} GB free")
    return {"ytdlp_ok":_tool("yt-dlp"),"ffmpeg_ok":_tool("ffmpeg"),"aria2c_ok":_tool("aria2c"),
            "ytdlp_version":_get_version("yt-dlp"),"ffmpeg_version":_get_version("ffmpeg"),
            "disk_free_gb":disk_free_gb,"save_path":sp,"python_version":sys.version,
            "active_jobs":len([j for j in jobs.values() if j.get("status")=="downloading"]),
            "issues":issues,"uptime_sec":round(time.time()-_start_time)}

@app.get("/api/diagnostics/bundle")
async def get_diagnostics_bundle():
    import base64,io,zipfile
    diag={"timestamp":time.strftime("%Y-%m-%dT%H:%M:%S"),"settings":settings,
          "jobs_count":len(jobs),"history_count":len(history),"errors_count":len(errors),
          "errors":errors[-20:],"active_jobs":[j for j in jobs.values() if j.get("status") not in ("complete",)],
          "system":{"python":sys.version,"platform":sys.platform,"ytdlp":_get_version("yt-dlp"),"ffmpeg":_get_version("ffmpeg")}}
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,"w",zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("diagnostics.json",json.dumps(diag,indent=2))
        zf.writestr("errors.json",json.dumps(errors,indent=2))
        zf.writestr("history.json",json.dumps(history[-100:],indent=2))
    buf.seek(0)
    return {"bundle":base64.b64encode(buf.read()).decode(),"filename":"rocks_diagnostics.zip"}

# ── Movies ───────────────────────────────────────────────────────────────────────────

@app.get("/api/movies/search")
async def search_movies(q: str, page: int=1):
    if not q.strip(): return {"results":[],"error":None}
    try:
        results=await asyncio.wait_for(asyncio.get_event_loop().run_in_executor(None,_ytdlp_search,q,page),timeout=15.0)
        return {"results":results,"error":None}
    except asyncio.TimeoutError: return {"results":[],"error":"Search timed out"}
    except Exception as e: return {"results":[],"error":str(e)}

def _ytdlp_search(q,page):
    cmd=["yt-dlp",f"ytsearch12:{q} full movie","--dump-json","--flat-playlist","--no-warnings","--skip-download"]
    try: r=subprocess.run(cmd,capture_output=True,text=True,timeout=30,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    except subprocess.TimeoutExpired: raise RuntimeError("search timed out")
    if r.returncode!=0: raise RuntimeError(r.stderr.strip() or "search failed")
    results=[]
    for line in r.stdout.strip().split("\n"):
        if not line.strip(): continue
        try:
            info=json.loads(line)
            results.append({"id":info.get("id",""),"title":info.get("title",""),
                "url":info.get("url") or f"https://www.youtube.com/watch?v={info.get('id','')}",
                "thumbnail":info.get("thumbnail",""),"duration":info.get("duration"),
                "duration_str":_fmt_duration(info.get("duration")),"view_count":info.get("view_count"),
                "uploader":info.get("uploader",info.get("channel","")),"description":(info.get("description") or "")[:200]})
        except Exception: continue
    return results

@app.get("/api/movies/sources")
async def get_movie_sources(url: str):
    try:
        info=await asyncio.wait_for(asyncio.get_event_loop().run_in_executor(None,_ytdlp_sources,url),timeout=30.0)
        return info
    except asyncio.TimeoutError: return JSONResponse({"error":"Timed out"},status_code=408)
    except Exception as e: return JSONResponse({"error":str(e)},status_code=500)

def _ytdlp_sources(url):
    cmd=["yt-dlp","--dump-json","--skip-download","--no-warnings",url]
    r=subprocess.run(cmd,capture_output=True,text=True,timeout=30,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    if r.returncode!=0: raise RuntimeError(r.stderr.strip() or "Failed")
    info=json.loads(r.stdout); formats=info.get("formats",[])
    sources=[{"url":f.get("url",""),"quality":f.get("format_note",f"{f.get('height','')}p"),
              "ext":f.get("ext",""),"size":f.get("filesize")}
             for f in formats if f.get("url") and f.get("protocol") in ("https","http","m3u8","m3u8_native")]
    return {"title":info.get("title",""),"thumbnail":info.get("thumbnail",""),
            "duration_str":_fmt_duration(info.get("duration")),"sources":sources[-10:]}


# ── Platform Detection ────────────────────────────────────────────────────────

_PLATFORMS = [
    {"re": r"youtu(be\.com|\.be)", "name": "YouTube",   "aspect": "16:9"},
    {"re": r"tiktok\.com",          "name": "TikTok",    "aspect": "9:16"},
    {"re": r"instagram\.com",       "name": "Instagram", "aspect": "1:1"},
    {"re": r"(twitter|x)\.com",     "name": "X/Twitter", "aspect": "16:9"},
    {"re": r"facebook\.com|fb\.watch", "name": "Facebook", "aspect": "16:9"},
    {"re": r"vimeo\.com",           "name": "Vimeo",     "aspect": "16:9"},
    {"re": r"reddit\.com|v\.redd\.it", "name": "Reddit", "aspect": "16:9"},
    {"re": r"twitch\.tv",           "name": "Twitch",    "aspect": "16:9"},
    {"re": r"bilibili\.com",        "name": "Bilibili",  "aspect": "16:9"},
    {"re": r"soundcloud\.com",      "name": "SoundCloud","aspect": "1:1"},
]

@app.get("/api/detect")
async def detect_platform(url: str):
    import re as _re
    for p in _PLATFORMS:
        if _re.search(p["re"], url, _re.I):
            return {"name": p["name"], "platform_name": p["name"], "aspect": p["aspect"]}
    return {"name": "", "platform_name": "", "aspect": "16:9"}

# ── WebSocket ─────────────────────────────────────────────────────────────────────────

@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await ws.accept(); ws_clients.append(ws)
    try:
        for job in jobs.values(): await ws.send_json({"type":"job_state","job":job})
        while True: await ws.receive_text()
    except WebSocketDisconnect: pass
    except Exception: pass
    finally:
        if ws in ws_clients: ws_clients.remove(ws)

if __name__ == "__main__":
    import uvicorn
    # Pre-warm tool cache so first request is instant
    for _t in ("yt-dlp", "ffmpeg", "aria2c"):
        _tool(_t)
    uvicorn.run(
        app, host="127.0.0.1", port=7433,
        log_level="warning",
        access_log=False,      # eliminate per-request logging overhead
        timeout_keep_alive=30, # keep TCP connections alive longer
    )
