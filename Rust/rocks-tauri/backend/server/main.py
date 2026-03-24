import asyncio, json, logging, os, shutil, subprocess, sys, time, uuid
from pathlib import Path
from typing import Any, Dict, List, Optional
import httpx
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("rocks")
DEBUG_LOG_PATH = r"C:\Users\Ahsan K. Mughal\Downloads\rocks-pro\debug-c92805.log"
DEBUG_SESSION_ID = "c92805"

def _agent_log(run_id: str, hypothesis_id: str, location: str, message: str, data: dict):
    try:
        payload = {
            "sessionId": DEBUG_SESSION_ID,
            "runId": run_id,
            "hypothesisId": hypothesis_id,
            "location": location,
            "message": message,
            "data": data,
            "timestamp": int(time.time() * 1000),
        }
        with open(DEBUG_LOG_PATH, "a", encoding="utf-8") as f:
            f.write(json.dumps(payload, ensure_ascii=True) + "\n")
    except Exception:
        pass

app = FastAPI(title="Rocks D. Downloader", version="2.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

jobs: Dict[str, Dict] = {}
history: List[Dict] = []
errors: List[Dict] = []
ws_clients: List[WebSocket] = []
_start_time = time.time()


settings: Dict = {
    "save_path": str(Path.home() / "Downloads"),
    "max_concurrent": 3, "default_quality": "1080p",
    "theme": "dark", "always_on_top": False, "sound_notifications": True,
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
    "ui_density": "advanced", "auto_fetch": True, "fetch_mode": "fast",
}



# ── Helpers ────────────────────────────────────────────────────────────────────

def _find_ytdlp() -> str:
    """Return full path to yt-dlp, checking common Windows locations."""
    # 1. PATH
    found = shutil.which("yt-dlp") or shutil.which("yt-dlp.exe")
    if found:
        return found
    # 2. Python Scripts folder
    scripts = Path(sys.executable).parent / "Scripts"
    for name in ("yt-dlp.exe", "yt-dlp"):
        p = scripts / name
        if p.exists():
            return str(p)
    # 3. Common Windows app installs
    user = os.environ.get("USERPROFILE", "")
    candidates = [
        rf"{user}\AppData\Local\Microsoft\WindowsApps\yt-dlp.exe",
        rf"C:\ProgramData\chocolatey\bin\yt-dlp.exe",
        rf"C:\tools\yt-dlp.exe",
        r"C:\yt-dlp\yt-dlp.exe",
    ]
    for c in candidates:
        if os.path.isfile(c):
            return c
    return "yt-dlp"  # fallback — let the OS find it

YTDLP = _find_ytdlp()

def _tool(name: str) -> bool:
    if name == "yt-dlp":
        return os.path.isfile(YTDLP) or bool(shutil.which(YTDLP))
    if shutil.which(name):
        return True
    try:
        r = subprocess.run([name, "--version"], capture_output=True, timeout=5,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return r.returncode == 0
    except Exception:
        return False

def _broadcast_sync(data: Dict, loop: asyncio.AbstractEventLoop = None):
    """Broadcast from a worker thread. Must pass the event loop captured in the async context."""
    if loop and not loop.is_closed():
        asyncio.run_coroutine_threadsafe(_broadcast(data), loop)

async def _broadcast(data: Dict):
    dead = []
    for ws in ws_clients:
        try:
            await ws.send_json(data)
        except Exception:
            dead.append(ws)
    for ws in dead:
        if ws in ws_clients:
            ws_clients.remove(ws)

def _fmt_duration(secs):
    if not secs: return ""
    secs = int(secs); h, m, s = secs//3600, (secs%3600)//60, secs%60
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"

def _get_version(tool: str) -> str:
    try:
        cmd = [YTDLP, "--version"] if tool == "yt-dlp" else [tool, "--version"]
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=5,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return r.stdout.strip().split("\n")[0]
    except Exception:
        return "unknown"

def _is_night_window() -> bool:
    if not settings.get("smart_night_window", False): return False
    now_h = time.localtime().tm_hour
    start, end = int(settings.get("night_window_start", 1)), int(settings.get("night_window_end", 6))
    return (start <= now_h < end) if start <= end else (now_h >= start or now_h < end)

def _apply_quality_guard(quality: str) -> str:
    if not settings.get("auto_quality_guard", False): return quality
    budget_mb = float(settings.get("quality_guard_data_budget_mb", 1200))
    target_min = float(settings.get("quality_guard_target_minutes", 30))
    if target_min <= 0: return quality
    budget_kbps = (budget_mb * 8 * 1000) / (target_min * 60)
    kbps = {"4K":25000,"1440p":12000,"1080p":5000,"720p":2500,"480p":1200,"360p":600,"240p":300,"144p":150}
    order = ["4K","1440p","1080p","720p","480p","360p","240p","144p"]
    if kbps.get(quality, 5000) <= budget_kbps: return quality
    idx = order.index(quality) if quality in order else 2
    for i in range(idx, len(order)):
        if kbps[order[i]] <= budget_kbps: return order[i]
    return order[-1]

def _log_error(job: Dict, error_msg: str, error_code: str = "UNKNOWN"):
    errors.append({"key":job.get("id",""),"url":job.get("url",""),"title":job.get("title",""),
                   "task":job.get("task","video"),"error":error_msg,"error_code":error_code,"ts":time.time()})
    if len(errors) > 500: errors.pop(0)

def _reveal_in_explorer(path: str):
    try:
        if sys.platform == "win32": subprocess.Popen(["explorer", "/select,", os.path.normpath(path)])
        elif sys.platform == "darwin": subprocess.Popen(["open", "-R", path])
        else: subprocess.Popen(["xdg-open", os.path.dirname(path)])
    except Exception as e: log.warning(f"reveal failed: {e}")

def _open_folder(path: str):
    try:
        if sys.platform == "win32": os.startfile(os.path.normpath(path))
        elif sys.platform == "darwin": subprocess.Popen(["open", path])
        else: subprocess.Popen(["xdg-open", path])
    except: pass

def _classify_error(msg: str) -> str:
    m = (msg or "").lower()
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
    if "not found" in m or "no such" in m: return "NOT_FOUND"
    return "UNKNOWN"

# ── Status ────────────────────────────────────────────────────────────────────

@app.get("/api/status")
async def get_status():
    return {"ok": True, "version": "2.0.0", "uptime_sec": round(time.time() - _start_time),
            "active_jobs": len([j for j in jobs.values() if j.get("status") == "downloading"]),
            "total_jobs": len(jobs), "ytdlp_ok": _tool("yt-dlp"), "ffmpeg_ok": _tool("ffmpeg"),
            "ytdlp_path": YTDLP}

# ── Info ──────────────────────────────────────────────────────────────────────

@app.get("/api/info/quick")
async def get_info_quick(url: str):
    """
    Fast fetch: title + thumbnail via oEmbed (~1s),
    then qualities via yt-dlp --print (much faster than --dump-json).
    Returns enough for a good UX immediately.
    """
    loop = asyncio.get_event_loop()
    result = {"url":url,"title":"","thumbnail":"","uploader":"","view_count":None,
              "upload_date":None,"duration":None,"duration_str":"","description":"",
              "qualities":[],"formats":[],"is_quick":True}

    # Step 1: oEmbed for title + thumbnail (parallel with yt-dlp)
    async def _oembed():
        try:
            async with httpx.AsyncClient(timeout=5.0) as cli:
                r = await cli.get(f"https://www.youtube.com/oembed?url={url}&format=json")
            if r.status_code == 200:
                d = r.json()
                result["title"]    = d.get("title", "")
                result["thumbnail"]= d.get("thumbnail_url", "")
                result["uploader"] = d.get("author_name", "")
        except Exception: pass

    # Step 2: yt-dlp --dump-single-json with no-check-formats (fast enough for qualities)
    def _quick_qualities():
        try:
            # No extractor args, no format checking - just get the format list
            cmd = [YTDLP,
                   "--no-playlist",
                   "--no-warnings",
                   "--no-check-formats",
                   "--dump-single-json",
                   url]
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=25,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            # #region agent log
            _agent_log("initial", "H2", "Rust/backend/server/main.py:_quick_qualities:subprocess", "yt-dlp quick call completed", {
                "returncode": r.returncode,
                "stdout_len": len(r.stdout or ""),
                "stderr_head": (r.stderr or "")[:140],
            })
            # #endregion
            if r.returncode != 0 or not r.stdout.strip():
                return
            import json as _j
            info = _j.loads(r.stdout.strip())
            formats = info.get("formats") or []
            seen = set()
            qs = []
            for fmt in sorted(formats, key=lambda f: int(f.get("height") or 0), reverse=True):
                h = int(fmt.get("height") or 0)
                if h < 1: continue
                if h in seen: continue
                vc = fmt.get("vcodec") or ""
                if not vc or str(vc).lower() in ("none", ""): continue
                seen.add(h)
                label = "4K" if h == 2160 else f"{h}p"
                qs.append({
                    "label": label, "height": h,
                    "fps": fmt.get("fps"),
                    "size": 0, "size_str": ""
                })
            # #region agent log
            _agent_log("initial", "H1", "Rust/backend/server/main.py:_quick_qualities:parsed", "quick qualities parsed", {
                "formats_count": len(formats),
                "qualities_count": len(qs),
                "top_heights_sample": [int(f.get("height") or 0) for f in sorted(formats, key=lambda x: int(x.get("height") or 0), reverse=True)[:8]],
            })
            # #endregion
            if qs:
                result["qualities"] = qs
            if not result["title"]:
                result["title"] = info.get("title", "")
            if not result["thumbnail"]:
                result["thumbnail"] = info.get("thumbnail", "")
            if not result["uploader"]:
                result["uploader"] = info.get("uploader", "") or info.get("channel", "")
            if not result.get("duration"):
                result["duration"] = info.get("duration")
                result["duration_str"] = _fmt_duration(info.get("duration"))
        except Exception as e:
            log.warning(f"quick qualities failed: {e}")

    # Run both in parallel
    import asyncio as _aio
    await _aio.gather(
        _oembed(),
        loop.run_in_executor(None, _quick_qualities)
    )
    return result

@app.get("/api/info/medium")
async def get_info_medium(url: str):
    """
    Medium fetch: qualities WITH file sizes.
    Uses yt-dlp --print to get format details fast.
    """
    loop = asyncio.get_event_loop()
    try:
        return await loop.run_in_executor(None, _ytdlp_info_medium, url)
    except Exception as e:
        raise HTTPException(500, str(e))

def _ytdlp_info_medium(url: str) -> dict:
    """Get qualities + approximate sizes without full metadata dump."""
    cmd = [YTDLP, "--no-playlist", "--no-warnings", "--no-check-formats",
           "--extractor-args", "youtube:player_client=android",
           "--print", "%(formats.:.{height,filesize,filesize_approx,vcodec,fps})j",
           url]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=20,
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    hl = {2160:"4K",1440:"1440p",1080:"1080p",720:"720p",
          480:"480p",360:"360p",240:"240p",144:"144p"}
    qualities = []
    if r.returncode == 0 and r.stdout.strip():
        try:
            fmts = json.loads(r.stdout.strip())
            audio_size = 0
            for f in fmts:
                if not f.get("height") and f.get("vcodec") in (None,"none",""):
                    fs = f.get("filesize") or f.get("filesize_approx") or 0
                    if fs > audio_size: audio_size = fs
            seen = set(); size_map = {}
            for f in fmts:
                h = int(f.get("height") or 0)
                if h < 144 or h not in hl: continue
                if f.get("vcodec") in (None,"none",""): continue
                fs = (f.get("filesize") or f.get("filesize_approx") or 0) + audio_size
                if h not in size_map or fs > size_map[h]: size_map[h] = fs
            for f in sorted(fmts, key=lambda x: x.get("height") or 0, reverse=True):
                h = int(f.get("height") or 0)
                if h < 144 or h not in hl or h in seen: continue
                if f.get("vcodec") in (None,"none",""): continue
                seen.add(h)
                sz = size_map.get(h,0)
                qualities.append({"label":hl[h],"height":h,
                    "fps":f.get("fps"),"size":sz,
                    "size_str":_fmt_size(sz) if sz else ""})
        except Exception: pass
    return {"qualities": qualities, "is_medium": True}

@app.get("/api/info/full")
async def get_info_full(url: str):
    loop = asyncio.get_event_loop()
    try: return await loop.run_in_executor(None, _ytdlp_info, url)
    except Exception as e: log.error(f"info error: {e}"); raise

@app.get("/api/info")
async def get_info(url: str): return await get_info_full(url)

def _ytdlp_info(url: str, fast: bool = False) -> Dict:
    # Fast mode: skip format checking — much faster, gets title/thumb/basic info
    # Full mode: gets all formats, sizes, duration
    base_flags = [
        "--no-playlist", "--skip-download", "--no-warnings",
        "--no-check-formats",  # Key speed-up: skip HTTP requests per format
        "--extractor-args", "youtube:player_client=android",  # Faster YT extraction
    ]
    cmd = [YTDLP, "--dump-json"] + base_flags + [url]
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=30,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if r.returncode != 0:
            raise RuntimeError(r.stderr.strip() or r.stdout.strip() or "yt-dlp failed")
        info = json.loads(r.stdout)
    except subprocess.TimeoutExpired:
        raise RuntimeError("yt-dlp timed out after 30s")

    formats = info.get("formats", [])

    # Quality map — max is 4K (2160p), min is 144p. Skip anything below 144p.
    hl = {2160:"4K", 1440:"1440p", 1080:"1080p", 720:"720p",
          480:"480p", 360:"360p", 240:"240p", 144:"144p"}
    MIN_HEIGHT = 144

    # Build size map: for each height, sum video+audio filesize
    size_by_height: dict = {}
    audio_size = 0
    for fmt in formats:
        if fmt.get("vcodec") in ("none", None, "") and fmt.get("acodec") not in ("none", None, ""):
            # Audio-only format — track best audio size
            fs = fmt.get("filesize") or fmt.get("filesize_approx") or 0
            if fs > audio_size: audio_size = fs

    for fmt in formats:
        h = fmt.get("height") or 0
        if h < MIN_HEIGHT: continue
        if fmt.get("vcodec") in ("none", None, ""): continue
        fs = (fmt.get("filesize") or fmt.get("filesize_approx") or 0) + audio_size
        if h not in size_by_height or fs > size_by_height[h]:
            size_by_height[h] = fs

    # Build quality list — only heights in our map, sorted highest first
    seen: set = set(); qualities = []
    for fmt in sorted(formats, key=lambda f: f.get("height") or 0, reverse=True):
        h = fmt.get("height") or 0
        if h < MIN_HEIGHT or h in seen: continue
        if fmt.get("vcodec") in ("none", None, ""): continue
        if h not in hl: continue  # Skip non-standard heights (e.g. 2048, 1350, etc.)
        seen.add(h)
        size = size_by_height.get(h, 0)
        qualities.append({
            "label": hl[h], "height": h,
            "fps": fmt.get("fps"),
            "vcodec": fmt.get("vcodec", ""),
            "ext": fmt.get("ext", "mp4"),
            "size": size,  # bytes — 0 if unknown
            "size_str": _fmt_size(size) if size > 0 else "",
        })

    ud = info.get("upload_date", "")
    if ud and len(ud) == 8: ud = f"{ud[:4]}-{ud[4:6]}-{ud[6:]}"
    return {
        "url": url,
        "title": info.get("title", ""),
        "thumbnail": info.get("thumbnail", ""),
        "uploader": info.get("uploader", info.get("channel", "")),
        "view_count": info.get("view_count"),
        "upload_date": ud,
        "duration": info.get("duration"),
        "duration_str": _fmt_duration(info.get("duration")),
        "description": (info.get("description", "") or "")[:300],
        "qualities": qualities,
        "formats": [f.get("ext") for f in formats if f.get("ext")][:20],
        "is_quick": False,
        "subscriber_count": info.get("channel_follower_count"),
        "like_count": info.get("like_count"),
        "channel": info.get("channel", info.get("uploader", "")),
        "channel_url": info.get("channel_url", ""),
        "tags": (info.get("tags") or [])[:10],
    }

def _fmt_size(b: int) -> str:
    if not b: return ""
    if b >= 1024**3: return f"{b/1024**3:.1f} GB"
    if b >= 1024**2: return f"{b/1024**2:.0f} MB"
    if b >= 1024:    return f"{b/1024:.0f} KB"
    return f"{b} B"

# ── Playlist ──────────────────────────────────────────────────────────────────

@app.get("/api/playlist/expand")
async def expand_playlist(url: str):
    loop = asyncio.get_event_loop()
    try:
        items = await asyncio.wait_for(loop.run_in_executor(None, _ytdlp_playlist, url), timeout=30.0)
        return {"items": items, "count": len(items)}
    except asyncio.TimeoutError: return JSONResponse({"error":"Timed out"}, status_code=408)
    except Exception as e: return JSONResponse({"error": str(e)}, status_code=500)

def _ytdlp_playlist(url: str) -> List[Dict]:
    cmd = [YTDLP, "--flat-playlist", "--dump-json", "--no-warnings", url]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=30,
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    items = []
    for line in r.stdout.strip().split("\n"):
        if not line.strip(): continue
        try:
            info = json.loads(line)
            items.append({"url": info.get("url") or f"https://www.youtube.com/watch?v={info.get('id','')}",
                          "title":info.get("title",""),"thumbnail":info.get("thumbnail",""),
                          "duration_str":_fmt_duration(info.get("duration"))})
        except: continue
    return items

# ── Download ──────────────────────────────────────────────────────────────────

class DownloadRequest(BaseModel):
    url: str; quality: str = "1080p"; audio_only: bool = False; subtitles: bool = False
    thumbnail_only: bool = False; turbo: bool = False; trim: Optional[Dict] = None
    task: Optional[str] = None

class BatchRequest(BaseModel):
    urls: List[str]; quality: str = "1080p"; audio_only: bool = False
    subtitles: bool = False; turbo: bool = False; task: Optional[str] = None

def _make_job(url: str, req: DownloadRequest) -> Dict:
    jid = str(uuid.uuid4())
    task = req.task or ("audio" if req.audio_only else "thumb" if req.thumbnail_only else "subs" if req.subtitles else "video")
    return {"id":jid,"url":url,"title":url,"thumbnail":"","status":"pending","progress":0.0,
            "speed":"","eta":"","quality":req.quality,"audio_only":req.audio_only,"task":task,
            "error":None,"file_path":None,"created_at":time.time()}

@app.post("/api/download")
async def start_download(req: DownloadRequest):
    policy = settings.get("duplicate_job_policy", "rename")
    if policy == "skip":
        existing = next((j for j in jobs.values() if j["url"]==req.url
                         and j["status"] not in ("complete","error","cancelled")), None)
        if existing: return {"job_id":existing["id"],"status":"skipped","reason":"duplicate"}
    save_path = settings.get("save_path", str(Path.home() / "Downloads"))
    job = _make_job(req.url, req)
    jobs[job["id"]] = job
    asyncio.create_task(_run_download(job["id"], req, save_path))
    return {"job_id": job["id"], "status": "queued"}

@app.post("/api/download/start")
async def start_download_compat(req: DownloadRequest):
    return await start_download(req)

@app.post("/api/download/batch")
async def start_batch(req: BatchRequest):
    save_path = settings.get("save_path", str(Path.home() / "Downloads"))
    job_ids = []
    for url in req.urls:
        url = url.strip()
        if not url: continue
        single = DownloadRequest(url=url, quality=req.quality, audio_only=req.audio_only,
                                 subtitles=req.subtitles, turbo=req.turbo, task=req.task)
        job = _make_job(url, single)
        jobs[job["id"]] = job
        asyncio.create_task(_run_download(job["id"], single, save_path))
        job_ids.append(job["id"])
    return {"job_ids": job_ids, "count": len(job_ids), "status": "queued"}

async def _run_download(job_id: str, req: DownloadRequest, save_path: str):
    loop = asyncio.get_event_loop()
    # Night window
    if settings.get("smart_night_window", False) and not _is_night_window():
        qmb = {"4K":4000,"1440p":2000,"1080p":800,"720p":400,"480p":200,"360p":100,"240p":50,"144p":20,"Best":800}
        if qmb.get(req.quality, 500) >= float(settings.get("night_heavy_mb", 1024)):
            jobs[job_id]["status"] = "pending"
            jobs[job_id]["eta"] = "Waiting for night window…"
            await _broadcast({"type":"status","job_id":job_id,"status":"pending","eta":"Waiting for night window…"})
            while not _is_night_window():
                await asyncio.sleep(60)
                if jobs.get(job_id, {}).get("status") == "cancelled": return
    # Quality guard
    guarded = _apply_quality_guard(req.quality)
    if guarded != req.quality:
        jobs[job_id]["quality"] = guarded
        await _broadcast({"type":"status","job_id":job_id,"quality_guarded":True,"quality":guarded})
    jobs[job_id]["status"] = "downloading"
    await _broadcast({"type":"status","job_id":job_id,"status":"downloading"})
    # Capture the running event loop so the worker thread can broadcast progress
    running_loop = asyncio.get_event_loop()
    try:
        eff_req = DownloadRequest(url=req.url, quality=guarded, audio_only=req.audio_only,
                                  subtitles=req.subtitles, thumbnail_only=req.thumbnail_only,
                                  turbo=req.turbo, trim=req.trim, task=req.task)
        await loop.run_in_executor(None, _ytdlp_download, job_id, eff_req, save_path, running_loop)
        jobs[job_id]["status"] = "complete"
        jobs[job_id]["progress"] = 100.0
        await _broadcast({"type":"complete","job_id":job_id,
                          "title":jobs[job_id].get("title",""),
                          "file_path":jobs[job_id].get("file_path","")})
        history.append({**jobs[job_id], "completed_at": time.time()})
        if settings.get("auto_open_folder", False):
            fp = jobs[job_id].get("file_path", "")
            if fp: _open_folder(os.path.dirname(fp))
    except Exception as e:
        err = str(e)
        code = _classify_error(err)
        jobs[job_id]["status"] = "error"
        jobs[job_id]["error"] = err
        await _broadcast({"type":"error","job_id":job_id,"error":err,"error_code":code})
        _log_error(jobs[job_id], err, code)

def _parse_progress(job_id: str, line: str, re_mod, output_buf: list,
                    broadcast_cb=None):
    """Parse yt-dlp line, update job state, broadcast via WS, collect output."""
    output_buf.append(line)
    if len(output_buf) > 50:
        output_buf.pop(0)

    if "[download]" not in line and "[ExtractAudio]" not in line and "[Merger]" not in line:
        return

    pm = re_mod.search(r"(\d+\.?\d*)%", line)
    sm = re_mod.search(r"at\s+([\d.]+\s*\w+/s)", line)
    em = re_mod.search(r"ETA\s+(\S+)", line)
    changed = False
    if pm:
        jobs[job_id]["progress"] = float(pm.group(1))
        changed = True
    if sm:
        jobs[job_id]["speed"] = sm.group(1).strip()
        changed = True
    if em:
        jobs[job_id]["eta"] = em.group(1)
        changed = True
    if changed and broadcast_cb:
        broadcast_cb({
            "type": "progress",
            "job_id": job_id,
            "status": jobs[job_id].get("status"),
            "progress": jobs[job_id].get("progress", 0),
            "speed": jobs[job_id].get("speed", ""),
            "eta": jobs[job_id].get("eta", ""),
        })

def _parse_dest(job_id: str, line: str):
    import re as r
    m = r.search(r"\[download\] Destination:\s+(.+)", line)
    if m:
        p = m.group(1).strip()
        if p and not p.endswith((".part", ".ytdl")):
            jobs[job_id]["file_path"] = p
    m2 = r.search(r'\[Merger\] Merging formats into "(.+)"', line)
    if m2:
        jobs[job_id]["file_path"] = m2.group(1).strip()
    # Extract title from info lines
    m3 = r.search(r"\[info\] (.+): Downloading", line)
    if m3 and jobs[job_id].get("title","") == jobs[job_id].get("url",""):
        pass  # Title comes from oembed/info, keep URL as fallback

def _ytdlp_download(job_id: str, req: DownloadRequest, save_path: str,
                    event_loop: asyncio.AbstractEventLoop = None):
    import re as r_
    task = req.task or ("audio" if req.audio_only else "thumb" if req.thumbnail_only else "subs" if req.subtitles else "video")
    os.makedirs(save_path, exist_ok=True)
    tmpl = settings.get("filename_template", "%(title)s")
    base_out = os.path.join(save_path, tmpl + ".%(ext)s")
    output_buf: list = []  # collects all output lines for error reporting

    def broadcast_cb(data):
        _broadcast_sync(data, event_loop)

    if task == "thumb":
        cmd = [YTDLP, "--skip-download", "--write-thumbnail", "--convert-thumbnails", "jpg",
               "-o", os.path.join(save_path, "%(title)s_thumb.%(ext)s"), "--no-warnings", req.url]
    elif task == "subs":
        lang = str(settings.get("sub_lang", "en") or "en").strip()
        cmd = [YTDLP, "--skip-download", "--write-subs", "--write-auto-subs",
               "--convert-subs", "srt", "--sub-lang", lang, "-o", base_out, "--no-warnings", req.url]
    elif task == "audio" or req.audio_only:
        cmd = [YTDLP, "-f", "bestaudio/best", "-x", "--audio-format", "mp3", "--audio-quality", "0",
               "-o", os.path.join(save_path, tmpl + "_audio.%(ext)s"),
               "--progress", "--newline", "--no-warnings", "--no-playlist"]
        if req.trim and req.trim.get("start"):
            start_s = req.trim.get("start", "0")
            end_s   = req.trim.get("end", "")
            if end_s:
                cmd += ["--download-sections", f"*{start_s}-{end_s}"]
        cmd.append(req.url)
    else:
        hm = {"4K":2160,"1440p":1440,"1080p":1080,"720p":720,"480p":480,"360p":360,"240p":240,"144p":144}
        h = hm.get(req.quality)
        fmt = f"bestvideo[height<={h}]+bestaudio/best[height<={h}]/best" if h else "bestvideo+bestaudio/best"
        container = str(settings.get("container", "mp4"))
        cmd = [YTDLP, "--format", fmt, "-o", base_out, "--merge-output-format", container,
               "--progress", "--newline", "--no-warnings", "--continue", "--no-playlist"]
        cf = int(settings.get("concurrent_frags", 4))
        if settings.get("low_cpu_mode", False): cf = 1
        if cf > 1: cmd += ["--concurrent-fragments", str(cf)]
        if req.turbo and _tool("aria2c"):
            cmd += ["--downloader", "aria2c",
                    "--downloader-args", "aria2c:-x 16 -s 16 -k 1M --continue=true"]
        sl = str(settings.get("speed_limit", "")).strip()
        if sl: cmd += ["--rate-limit", sl]
        if req.subtitles:
            lang = str(settings.get("sub_lang", "en") or "en")
            cmd += ["--write-subs", "--write-auto-subs", "--sub-lang", lang]
        if settings.get("embed_metadata", False): cmd += ["--embed-metadata"]
        if settings.get("embed_chapters", False): cmd += ["--embed-chapters"]
        if req.trim and req.trim.get("start"):
            start_s = req.trim.get("start", "0")
            end_s   = req.trim.get("end", "")
            if end_s:
                cmd += ["--download-sections", f"*{start_s}-{end_s}"]
        cmd.append(req.url)

    log.info(f"[job {job_id[:8]}] Running: {' '.join(cmd[:6])} ...")

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,   # capture stderr separately
        text=True,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    jobs[job_id]["_pid"] = proc.pid
    jobs[job_id]["_proc"] = proc  # store proc object for pause/resume/stop

    import threading
    stderr_lines = []
    def _read_stderr():
        for line in proc.stderr:
            l = line.strip()
            if l:
                stderr_lines.append(l)
                output_buf.append("[stderr] " + l)

    stderr_thread = threading.Thread(target=_read_stderr, daemon=True)
    stderr_thread.start()

    for line in proc.stdout:
        line = line.strip()
        _parse_progress(job_id, line, r_, output_buf, broadcast_cb)
        _parse_dest(job_id, line)

    proc.wait()
    stderr_thread.join(timeout=2)

    if proc.returncode not in (0, None):
        # Build a meaningful error message from actual yt-dlp output
        error_lines = [l for l in stderr_lines if l and not l.startswith("WARNING")]
        if not error_lines:
            error_lines = [l for l in output_buf[-10:] if l]
        error_msg = "\n".join(error_lines[-3:]) if error_lines else f"yt-dlp exited with code {proc.returncode}"
        raise RuntimeError(error_msg)

# ── Jobs ──────────────────────────────────────────────────────────────────────

@app.get("/api/jobs")
async def get_jobs(): return {"jobs": list(jobs.values())}

@app.delete("/api/jobs/{job_id}")
async def cancel_job(job_id: str):
    job = jobs.get(job_id)
    if not job: return JSONResponse({"error":"not found"}, status_code=404)
    proc = job.get("_proc")
    if proc and proc.poll() is None:
        try:
            # Kill entire process tree on Windows
            import psutil
            parent = psutil.Process(proc.pid)
            children = parent.children(recursive=True)
            for child in children:
                try: child.kill()
                except Exception: pass
            try: parent.kill()
            except Exception: pass
        except ImportError:
            try: proc.kill()
            except Exception:
                try: proc.terminate()
                except Exception: pass
        except Exception:
            try: proc.kill()
            except Exception: pass
    job["status"] = "cancelled"
    await _broadcast({"type":"status","job_id":job_id,"status":"cancelled"})
    return {"ok": True}

@app.delete("/api/jobs/{job_id}/clear")
async def clear_job(job_id: str):
    jobs.pop(job_id, None)
    await _broadcast({"type": "job_cleared", "job_id": job_id})
    return {"ok": True}

@app.post("/api/jobs/{job_id}/pause")
async def pause_job(job_id: str):
    job = jobs.get(job_id)
    if not job: return JSONResponse({"error":"not found"}, status_code=404)
    proc = job.get("_proc")
    if proc and proc.poll() is None:
        try:
            import psutil
            parent = psutil.Process(proc.pid)
            # Suspend all child processes first, then parent
            children = parent.children(recursive=True)
            for child in reversed(children):
                try: child.suspend()
                except Exception: pass
            try: parent.suspend()
            except Exception: pass
        except ImportError:
            # psutil not available — terminate process (will restart on resume)
            try: proc.terminate()
            except Exception: pass
        except Exception as e:
            log.warning(f"pause failed: {e}")
    job["status"] = "paused"
    await _broadcast({"type":"status","job_id":job_id,"status":"paused"})
    return {"ok": True}

@app.post("/api/jobs/{job_id}/resume")
async def resume_job(job_id: str):
    job = jobs.get(job_id)
    if not job: return JSONResponse({"error":"not found"}, status_code=404)
    proc = job.get("_proc")
    if proc and proc.poll() is None:
        try:
            import psutil
            parent = psutil.Process(proc.pid)
            # Resume parent first, then children
            try: parent.resume()
            except Exception: pass
            children = parent.children(recursive=True)
            for child in children:
                try: child.resume()
                except Exception: pass
        except ImportError:
            pass  # Process was terminated on pause; download will restart via watchdog
        except Exception as e:
            log.warning(f"resume failed: {e}")
    job["status"] = "downloading"
    await _broadcast({"type":"status","job_id":job_id,"status":"downloading"})
    return {"ok": True}

@app.post("/api/jobs/{job_id}/reveal")
async def reveal_job_file(job_id: str):
    job = jobs.get(job_id)
    if not job: return JSONResponse({"error":"not found"}, status_code=404)
    fp = job.get("file_path", "")
    if fp and os.path.exists(fp):
        _reveal_in_explorer(fp); return {"ok":True,"path":fp}
    sp = settings.get("save_path", str(Path.home() / "Downloads"))
    _open_folder(sp); return {"ok":True,"path":sp}

# ── Queue controls ────────────────────────────────────────────────────────────

@app.post("/api/queue/pause-all")
async def pause_all():
    from core.process_monitor import _pause_proc_tree
    paused = []
    for jid, job in jobs.items():
        if job.get("status") == "downloading":
            proc = job.get("_proc")
            if proc:
                try: _pause_proc_tree(proc)
                except Exception: pass
            job["status"] = "paused"; paused.append(jid)
    await _broadcast({"type":"queue_paused","count":len(paused)})
    return {"ok":True,"paused":paused}

@app.post("/api/queue/resume-all")
async def resume_all():
    from core.process_monitor import _resume_proc_tree
    resumed = []
    for jid, job in jobs.items():
        if job.get("status") == "paused":
            proc = job.get("_proc")
            if proc:
                try: _resume_proc_tree(proc)
                except Exception: pass
            job["status"] = "downloading"; resumed.append(jid)
    await _broadcast({"type":"queue_resumed","count":len(resumed)})
    return {"ok":True,"resumed":resumed}

@app.post("/api/queue/stop-all")
async def stop_all():
    stopped = []
    for jid, job in jobs.items():
        if job.get("status") in ("downloading","paused","pending"):
            proc = job.get("_proc")
            if proc:
                try:
                    from core.process_monitor import _kill
                    _kill(proc)
                except Exception: pass
            job["status"] = "cancelled"; stopped.append(jid)
    await _broadcast({"type":"queue_stopped","count":len(stopped)})
    return {"ok":True,"stopped":stopped}

@app.delete("/api/queue/completed")
async def remove_completed():
    done = [jid for jid,j in list(jobs.items()) if j.get("status") in ("complete","error","cancelled")]
    for jid in done: jobs.pop(jid, None)
    return {"ok":True,"removed":done}

@app.delete("/api/queue/all")
async def remove_all_jobs():
    for job in list(jobs.values()):
        if job.get("status") in ("downloading","paused"):
            proc = job.get("_proc")
            if proc:
                try:
                    from core.process_monitor import _kill
                    _kill(proc)
                except Exception: pass
    jobs.clear(); return {"ok":True}

# ── History ───────────────────────────────────────────────────────────────────

@app.get("/api/history")
async def get_history(): return {"history": list(reversed(history))}

@app.delete("/api/history")
async def clear_history_route(): history.clear(); return {"ok":True}

# ── Error Center ──────────────────────────────────────────────────────────────

@app.get("/api/errors")
async def get_errors(): return list(reversed(errors))

@app.delete("/api/errors")
async def clear_errors_route(): errors.clear(); return {"ok":True}

# ── Settings ──────────────────────────────────────────────────────────────────

@app.get("/api/settings")
async def get_settings(): return settings

@app.put("/api/settings")
async def update_settings_put(data: Dict[str, Any]):
    settings.update(data); return settings

@app.post("/api/settings")
async def update_settings_post(data: Dict[str, Any]):
    payload = data.get("settings", data); settings.update(payload); return settings

# ── Speed Profile & Resume Map ────────────────────────────────────────────────

@app.get("/api/speed-profile")
async def get_speed_profile():
    entries = [{"ts":h.get("completed_at",0),"speed":h.get("speed","")} for h in history[-50:] if h.get("speed")]
    return {"profile":entries,"count":len(entries)}

@app.get("/api/resume-map")
async def get_resume_map():
    resumable = {jid:j for jid,j in jobs.items() if j.get("status") in ("paused","cancelled","error")}
    return {"resume_map":resumable,"count":len(resumable)}

# ── Diagnostics ───────────────────────────────────────────────────────────────

@app.get("/api/diagnostics")
async def get_diagnostics():
    sp = settings.get("save_path", str(Path.home() / "Downloads"))
    try: disk_free_gb = round(shutil.disk_usage(sp).free / 1e9, 1)
    except: disk_free_gb = -1
    issues = []
    if not _tool("yt-dlp"): issues.append(f"yt-dlp not found at '{YTDLP}' — downloads will fail")
    if not _tool("ffmpeg"): issues.append("ffmpeg not found — video merging unavailable")
    if disk_free_gb >= 0 and disk_free_gb < 1: issues.append(f"Low disk space: {disk_free_gb} GB free")
    return {"ytdlp_ok":_tool("yt-dlp"),"ffmpeg_ok":_tool("ffmpeg"),"aria2c_ok":_tool("aria2c"),
            "ytdlp_path":YTDLP,"ytdlp_version":_get_version("yt-dlp"),
            "ffmpeg_version":_get_version("ffmpeg"),"disk_free_gb":disk_free_gb,
            "save_path":sp,"python_version":sys.version,
            "active_jobs":len([j for j in jobs.values() if j.get("status")=="downloading"]),
            "issues":issues,"uptime_sec":round(time.time()-_start_time)}

@app.get("/api/diagnostics/bundle")
async def get_diagnostics_bundle():
    import base64, io, zipfile
    diag = {"timestamp":time.strftime("%Y-%m-%dT%H:%M:%S"),"settings":settings,
            "jobs_count":len(jobs),"history_count":len(history),"errors_count":len(errors),
            "errors":errors[-20:],"active_jobs":[j for j in jobs.values() if j.get("status") not in ("complete",)],
            "system":{"python":sys.version,"platform":sys.platform,
                      "ytdlp":_get_version("yt-dlp"),"ffmpeg":_get_version("ffmpeg"),"ytdlp_path":YTDLP}}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf,"w",zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("diagnostics.json", json.dumps(diag, indent=2))
        zf.writestr("errors.json", json.dumps(errors, indent=2))
        zf.writestr("history.json", json.dumps(history[-100:], indent=2))
    buf.seek(0)
    return {"bundle":base64.b64encode(buf.read()).decode(),"filename":"rocks_diagnostics.zip"}

# ── Movies ────────────────────────────────────────────────────────────────────

@app.get("/api/movies/search")
async def search_movies(q: str, page: int = 1):
    if not q.strip(): return {"results":[],"error":None}
    try:
        results = await asyncio.wait_for(
            asyncio.get_event_loop().run_in_executor(None, _ytdlp_search, q, page), timeout=15.0)
        return {"results":results,"error":None}
    except asyncio.TimeoutError: return {"results":[],"error":"Search timed out"}
    except Exception as e: return {"results":[],"error":str(e)}

def _ytdlp_search(q: str, page: int) -> List[Dict]:
    cmd = [YTDLP, f"ytsearch12:{q} full movie", "--dump-json", "--flat-playlist",
           "--no-warnings", "--skip-download"]
    try: r = subprocess.run(cmd, capture_output=True, text=True, timeout=30,
                            creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    except subprocess.TimeoutExpired: raise RuntimeError("search timed out")
    if r.returncode != 0: raise RuntimeError(r.stderr.strip() or "search failed")
    results = []
    for line in r.stdout.strip().split("\n"):
        if not line.strip(): continue
        try:
            info = json.loads(line)
            results.append({"id":info.get("id",""),"title":info.get("title",""),
                "url":info.get("url") or f"https://www.youtube.com/watch?v={info.get('id','')}",
                "thumbnail":info.get("thumbnail",""),"duration":info.get("duration"),
                "duration_str":_fmt_duration(info.get("duration")),"view_count":info.get("view_count"),
                "uploader":info.get("uploader",info.get("channel","")),"description":(info.get("description") or "")[:200]})
        except: continue
    return results

@app.get("/api/movies/sources")
async def get_movie_sources(url: str):
    try:
        info = await asyncio.wait_for(
            asyncio.get_event_loop().run_in_executor(None, _ytdlp_sources, url), timeout=30.0)
        return info
    except asyncio.TimeoutError: return JSONResponse({"error":"Timed out"}, status_code=408)
    except Exception as e: return JSONResponse({"error":str(e)}, status_code=500)

def _ytdlp_sources(url: str) -> Dict:
    cmd = [YTDLP, "--dump-json", "--skip-download", "--no-warnings", url]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=30,
                       creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    if r.returncode != 0: raise RuntimeError(r.stderr.strip() or "Failed")
    info = json.loads(r.stdout); formats = info.get("formats", [])
    sources = [{"url":f.get("url",""),"quality":f.get("format_note",f"{f.get('height','')}p"),
                "ext":f.get("ext",""),"size":f.get("filesize")}
               for f in formats if f.get("url") and f.get("protocol") in ("https","http","m3u8","m3u8_native")]
    return {"title":info.get("title",""),"thumbnail":info.get("thumbnail",""),
            "duration_str":_fmt_duration(info.get("duration")),"sources":sources[-10:]}

# ── WebSocket ─────────────────────────────────────────────────────────────────

def _job_safe(job: dict) -> dict:
    """Strip non-JSON-serializable fields before sending over WebSocket."""
    return {k: v for k, v in job.items() if not k.startswith('_')}

@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await ws.accept(); ws_clients.append(ws)
    try:
        for job in jobs.values():
            await ws.send_json({"type":"job_state","job":_job_safe(job)})
        while True:
            await ws.receive_text()
    except WebSocketDisconnect: pass
    except Exception: pass
    finally:
        if ws in ws_clients: ws_clients.remove(ws)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=7433, log_level="warning")
