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

app = FastAPI(title="Rocks D. Downloader", version="2.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

from fastapi.middleware.gzip import GZipMiddleware
app.add_middleware(GZipMiddleware, minimum_size=1000)

import concurrent.futures as _cf
_executor = _cf.ThreadPoolExecutor(max_workers=8, thread_name_prefix="rocks-worker")

jobs: Dict[str, Dict] = {}
history: List[Dict] = []
errors: List[Dict] = []
ws_clients: List[WebSocket] = []
_start_time = time.time()


_SETTINGS_FILE = Path(os.environ.get("APPDATA", Path.home())) / "rocks-d-downloader" / "settings.json"

_SETTINGS_DEFAULTS: Dict = {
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
    "ui_density": "advanced", "auto_fetch": True, "fetch_mode": "default",
}

def _load_settings() -> Dict:
    merged = dict(_SETTINGS_DEFAULTS)
    try:
        if _SETTINGS_FILE.exists():
            with open(_SETTINGS_FILE, "r", encoding="utf-8") as f:
                saved = json.load(f)
            merged.update({k: v for k, v in saved.items() if k in _SETTINGS_DEFAULTS})
    except Exception as e:
        log.warning(f"Could not load settings ({e}) — using defaults")
    return merged

def _persist_settings(s: Dict) -> None:
    try:
        _SETTINGS_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = _SETTINGS_FILE.with_suffix(".tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(s, f, indent=2)
        tmp.replace(_SETTINGS_FILE)
    except Exception as e:
        log.warning(f"Could not persist settings: {e}")

settings: Dict = _load_settings()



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

_tool_cache: dict = {}

def _tool(name: str) -> bool:
    if name in _tool_cache:
        return _tool_cache[name]
    if name == "yt-dlp":
        found = os.path.isfile(YTDLP) or bool(shutil.which(YTDLP))
    elif shutil.which(name):
        found = True
    else:
        try:
            r = subprocess.run([name, "--version"], capture_output=True, timeout=5,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            found = r.returncode == 0
        except Exception:
            found = False
    _tool_cache[name] = found
    return found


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
    except Exception: pass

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

# ── Platform detection ────────────────────────────────────────────────────────

def _detect_platform(url: str) -> dict:
    """Detect platform from URL — instant, zero network calls."""
    u = url.lower()

    # ── Tier 1: Billion+ users ────────────────────────────────────────────────
    if "youtube.com" in u or "youtu.be" in u:
        return {"platform":"youtube",     "aspect":"16:9", "name":"YouTube",    "color":"#FF0000"}
    if "facebook.com" in u or "fb.watch" in u or "fb.com" in u:
        return {"platform":"facebook",    "aspect":"16:9", "name":"Facebook",   "color":"#1877F2"}
    if "instagram.com" in u:
        aspect = "9:16" if ("/reel/" in u or "/stories/" in u or "/reels/" in u) else "1:1"
        return {"platform":"instagram",   "aspect":aspect, "name":"Instagram",  "color":"#E1306C"}
    if "tiktok.com" in u or "vt.tiktok.com" in u:
        return {"platform":"tiktok",      "aspect":"9:16", "name":"TikTok",     "color":"#010101"}
    if "wechat.com" in u or "weixin.qq.com" in u:
        return {"platform":"wechat",      "aspect":"16:9", "name":"WeChat",     "color":"#07C160"}
    if "t.me" in u or "telegram.org" in u:
        return {"platform":"telegram",    "aspect":"16:9", "name":"Telegram",   "color":"#2AABEE"}
    if "wa.me" in u or "whatsapp.com" in u:
        return {"platform":"whatsapp",    "aspect":"9:16", "name":"WhatsApp",   "color":"#25D366"}

    # ── Tier 2: 500M–1B users ────────────────────────────────────────────────
    if "twitter.com" in u or "x.com" in u or "t.co" in u:
        return {"platform":"twitter",     "aspect":"16:9", "name":"X / Twitter","color":"#000000"}
    if "snapchat.com" in u or "snap.com" in u:
        return {"platform":"snapchat",    "aspect":"9:16", "name":"Snapchat",   "color":"#FFFC00"}
    if "linkedin.com" in u:
        return {"platform":"linkedin",    "aspect":"16:9", "name":"LinkedIn",   "color":"#0A66C2"}

    # ── Tier 3: 300M–500M users ──────────────────────────────────────────────
    if "reddit.com" in u or "v.redd.it" in u or "redd.it" in u:
        return {"platform":"reddit",      "aspect":"16:9", "name":"Reddit",     "color":"#FF4500"}
    if "douyin.com" in u:
        return {"platform":"douyin",      "aspect":"9:16", "name":"Douyin",     "color":"#010101"}
    if "kuaishou.com" in u or "kwai.com" in u:
        return {"platform":"kuaishou",    "aspect":"9:16", "name":"Kuaishou",   "color":"#FF6600"}
    if "pinterest.com" in u or "pin.it" in u:
        return {"platform":"pinterest",   "aspect":"2:3",  "name":"Pinterest",  "color":"#E60023"}
    if "threads.net" in u:
        return {"platform":"threads",     "aspect":"9:16", "name":"Threads",    "color":"#000000"}

    # ── Tier 4: 100M–300M users ──────────────────────────────────────────────
    if "discord.com" in u or "discord.gg" in u:
        return {"platform":"discord",     "aspect":"16:9", "name":"Discord",    "color":"#5865F2"}
    if "bilibili.com" in u or "b23.tv" in u:
        return {"platform":"bilibili",    "aspect":"16:9", "name":"Bilibili",   "color":"#00A1D6"}
    if "twitch.tv" in u or "twitch.com" in u:
        return {"platform":"twitch",      "aspect":"16:9", "name":"Twitch",     "color":"#9146FF"}
    if "xiaohongshu.com" in u or "xhslink.com" in u:
        return {"platform":"xiaohongshu", "aspect":"3:4",  "name":"Xiaohongshu","color":"#FF2442"}
    if "viber.com" in u:
        return {"platform":"viber",       "aspect":"16:9", "name":"Viber",      "color":"#665CAC"}

    # ── Tier 5: Video platforms ───────────────────────────────────────────────
    if "vimeo.com" in u:
        return {"platform":"vimeo",       "aspect":"16:9", "name":"Vimeo",      "color":"#1AB7EA"}
    if "dailymotion.com" in u or "dai.ly" in u:
        return {"platform":"dailymotion", "aspect":"16:9", "name":"Dailymotion","color":"#0D0D0D"}
    if "twitch.tv" in u:
        return {"platform":"twitch",      "aspect":"16:9", "name":"Twitch",     "color":"#9146FF"}
    if "vevo.com" in u:
        return {"platform":"vevo",        "aspect":"16:9", "name":"Vevo",       "color":"#CF0C2C"}
    if "tumblr.com" in u:
        return {"platform":"tumblr",      "aspect":"16:9", "name":"Tumblr",     "color":"#35465C"}
    if "streamable.com" in u:
        return {"platform":"streamable",  "aspect":"16:9", "name":"Streamable", "color":"#0099CC"}
    if "gfycat.com" in u:
        return {"platform":"gfycat",      "aspect":"16:9", "name":"Gfycat",     "color":"#529970"}

    # ── Tier 6: Regional / niche ─────────────────────────────────────────────
    if "weibo.com" in u or "t.cn" in u:
        return {"platform":"weibo",       "aspect":"16:9", "name":"Weibo",      "color":"#E6162D"}
    if "qq.com" in u or "v.qq.com" in u:
        return {"platform":"qqvideo",     "aspect":"16:9", "name":"QQ Video",   "color":"#00A8FF"}
    if "soundcloud.com" in u:
        return {"platform":"soundcloud",  "aspect":"1:1",  "name":"SoundCloud", "color":"#FF5500"}
    if "bandcamp.com" in u:
        return {"platform":"bandcamp",    "aspect":"1:1",  "name":"Bandcamp",   "color":"#1DA0C3"}
    if "mixcloud.com" in u:
        return {"platform":"mixcloud",    "aspect":"1:1",  "name":"Mixcloud",   "color":"#5000FF"}
    if "likee.video" in u or "likee.com" in u:
        return {"platform":"likee",       "aspect":"9:16", "name":"Likee",      "color":"#FEC200"}
    if "josh.app" in u:
        return {"platform":"josh",        "aspect":"9:16", "name":"Josh",       "color":"#FF6600"}
    if "moj.in" in u:
        return {"platform":"moj",         "aspect":"9:16", "name":"Moj",        "color":"#E84393"}
    if "9gag.com" in u:
        return {"platform":"9gag",        "aspect":"1:1",  "name":"9GAG",       "color":"#000000"}
    if "flickr.com" in u or "flic.kr" in u:
        return {"platform":"flickr",      "aspect":"4:3",  "name":"Flickr",     "color":"#FF0084"}
    if "medium.com" in u:
        return {"platform":"medium",      "aspect":"16:9", "name":"Medium",     "color":"#000000"}
    if "patreon.com" in u:
        return {"platform":"patreon",     "aspect":"16:9", "name":"Patreon",    "color":"#FF424D"}
    if "coub.com" in u:
        return {"platform":"coub",        "aspect":"1:1",  "name":"Coub",       "color":"#89C733"}
    if "rumble.com" in u:
        return {"platform":"rumble",      "aspect":"16:9", "name":"Rumble",     "color":"#85C742"}
    if "odysee.com" in u or "lbry.tv" in u:
        return {"platform":"odysee",      "aspect":"16:9", "name":"Odysee",     "color":"#EF1970"}
    if "brighteon.com" in u:
        return {"platform":"brighteon",   "aspect":"16:9", "name":"Brighteon",  "color":"#0099CC"}
    if "nicovideo.jp" in u or "nico.ms" in u:
        return {"platform":"niconico",    "aspect":"16:9", "name":"NicoNico",   "color":"#252525"}
    if "huya.com" in u:
        return {"platform":"huya",        "aspect":"16:9", "name":"Huya",       "color":"#FFB300"}
    if "iqiyi.com" in u or "iq.com" in u:
        return {"platform":"iqiyi",       "aspect":"16:9", "name":"iQIYI",      "color":"#00BE06"}
    if "youku.com" in u:
        return {"platform":"youku",       "aspect":"16:9", "name":"Youku",      "color":"#1677FF"}
    if "naver.com" in u or "vlive.tv" in u:
        return {"platform":"naver",       "aspect":"16:9", "name":"Naver",      "color":"#03C75A"}

    # ── Generic fallback ──────────────────────────────────────────────────────
    return {"platform":"generic", "aspect":"16:9", "name":"Video", "color":"#6C63FF"}

def _fast_thumbnail(url: str, platform: str) -> dict:
    """
    Get thumbnail fast WITHOUT running yt-dlp.
    Uses oEmbed APIs where available — falls back gracefully.
    """
    import re as _re, urllib.request as _ur
    result = {"title":"","thumbnail":"","uploader":""}

    def _oembed(oembed_url: str) -> bool:
        """Fetch oEmbed and populate result. Returns True on success."""
        try:
            req = _ur.Request(oembed_url,
                headers={"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64)"})
            with _ur.urlopen(req, timeout=6) as resp:
                d = json.loads(resp.read().decode("utf-8","ignore"))
            result["title"]     = str(d.get("title","") or "")
            result["thumbnail"] = str(d.get("thumbnail_url","") or "")
            result["uploader"]  = str(d.get("author_name","") or "")
            return bool(result["title"] or result["thumbnail"])
        except Exception:
            return False

    if platform == "youtube":
        # Direct CDN thumbnail — fastest possible (~20ms)
        m = _re.search(r'(?:v=|youtu\.be/|shorts/|embed/)([A-Za-z0-9_-]{11})', url)
        if m:
            vid = m.group(1)
            result["thumbnail"] = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
            # Also try oEmbed for title
            _oembed(f"https://www.youtube.com/oembed?url={url}&format=json")
        return result

    if platform == "tiktok":
        _oembed(f"https://www.tiktok.com/oembed?url={url}")
        return result

    if platform == "instagram":
        _oembed(f"https://api.instagram.com/oembed/?url={url}")
        return result

    if platform == "vimeo":
        _oembed(f"https://vimeo.com/api/oembed.json?url={url}")
        return result

    if platform == "twitter":
        _oembed(f"https://publish.twitter.com/oembed?url={url}")
        return result

    if platform == "soundcloud":
        _oembed(f"https://soundcloud.com/oembed?url={url}&format=json")
        return result

    if platform == "reddit":
        # Reddit preview image from post URL
        try:
            api_url = url.rstrip("/") + ".json"
            req = _ur.Request(api_url,
                headers={"User-Agent":"rocks-downloader/2.0"})
            with _ur.urlopen(req, timeout=6) as resp:
                data = json.loads(resp.read().decode("utf-8","ignore"))
            post = data[0]["data"]["children"][0]["data"]
            result["title"]     = post.get("title","")
            result["uploader"]  = post.get("author","")
            preview = post.get("preview",{}).get("images",[{}])[0]
            if preview.get("source",{}).get("url"):
                result["thumbnail"] = preview["source"]["url"].replace("&amp;","&")
        except Exception: pass
        return result

    if platform == "dailymotion":
        try:
            vid_m = _re.search(r'dailymotion\.com/video/([a-z0-9]+)', url.lower())
            if vid_m:
                vid = vid_m.group(1)
                result["thumbnail"] = f"https://www.dailymotion.com/thumbnail/video/{vid}"
                _oembed(f"https://www.dailymotion.com/services/oembed?url={url}&format=json")
        except Exception: pass
        return result

    # For all other platforms, return empty — yt-dlp will fill it in
    return result

@app.get("/api/detect")
def detect_platform(url: str):
    """Detect platform from URL — instant, no external calls."""
    return _detect_platform(url)


# ── INSTANT PREVIEW — returns in < 1 second, zero yt-dlp ─────────────────────
#
# Design:
#   Step 1 (instant, 0ms): detect platform from URL string
#   Step 2 (~200-400ms):   oEmbed for title + thumbnail (async HTTP, no subprocess)
#   Step 3 (0ms):          platform-specific quality defaults (hardcoded, no yt-dlp)
#
# The result is shown to the user immediately. yt-dlp runs SEPARATELY in
# /api/info/qualities which is called by the frontend AFTER the preview is visible.

# Quality defaults per platform — shown instantly without yt-dlp
_PLATFORM_QUALITIES: dict = {
    "youtube":     [
        {"label":"4K",    "height":2160,"fps":None},
        {"label":"1440p", "height":1440,"fps":None},
        {"label":"1080p", "height":1080,"fps":None},
        {"label":"720p",  "height":720, "fps":None},
        {"label":"480p",  "height":480, "fps":None},
        {"label":"360p",  "height":360, "fps":None},
        {"label":"240p",  "height":240, "fps":None},
    ],
    "tiktok":      [{"label":"HD",   "height":1080,"fps":30},{"label":"SD","height":540,"fps":30}],
    "instagram":   [{"label":"1080p","height":1080,"fps":None},{"label":"720p","height":720,"fps":None}],
    "twitter":     [{"label":"1080p","height":1080,"fps":None},{"label":"720p","height":720,"fps":None},{"label":"480p","height":480,"fps":None}],
    "facebook":    [{"label":"1080p","height":1080,"fps":None},{"label":"720p","height":720,"fps":None},{"label":"480p","height":480,"fps":None}],
    "reddit":      [{"label":"1080p","height":1080,"fps":None},{"label":"720p","height":720,"fps":None},{"label":"480p","height":480,"fps":None}],
    "vimeo":       [{"label":"1080p","height":1080,"fps":None},{"label":"720p","height":720,"fps":None},{"label":"540p","height":540,"fps":None},{"label":"360p","height":360,"fps":None}],
    "dailymotion": [{"label":"1080p","height":1080,"fps":None},{"label":"720p","height":720,"fps":None},{"label":"480p","height":480,"fps":None},{"label":"360p","height":360,"fps":None}],
    "twitch":      [{"label":"1080p","height":1080,"fps":60}, {"label":"720p","height":720,"fps":60}, {"label":"480p","height":480,"fps":None}],
    "bilibili":    [{"label":"1080p","height":1080,"fps":None},{"label":"720p","height":720,"fps":None},{"label":"480p","height":480,"fps":None},{"label":"360p","height":360,"fps":None}],
    "soundcloud":  [{"label":"MP3 HQ","height":0,"fps":None}],
    "generic":     [{"label":"Best","height":0,"fps":None},{"label":"1080p","height":1080,"fps":None},{"label":"720p","height":720,"fps":None}],
}

def _yt_video_id(url: str) -> str | None:
    """Extract YouTube video ID from any YouTube URL format."""
    import re as _re
    patterns = [
        r"[?&]v=([A-Za-z0-9_-]{11})",
        r"youtu\.be/([A-Za-z0-9_-]{11})",
        r"youtube\.com/shorts/([A-Za-z0-9_-]{11})",
        r"youtube\.com/embed/([A-Za-z0-9_-]{11})",
    ]
    for p in patterns:
        m = _re.search(p, url)
        if m: return m.group(1)
    return None

@app.get("/api/info/quick")
async def get_info_quick(url: str):
    """
    INSTANT preview: title + thumbnail + quality defaults in < 1 second.
    Zero yt-dlp. oEmbed only for metadata.
    Frontend calls /api/info/qualities afterwards to get confirmed quality list.
    """
    meta = _detect_platform(url)
    platform = meta["platform"]

    result = {
        "url": url, "title": "", "thumbnail": "", "uploader": "",
        "view_count": None, "upload_date": None, "duration": None,
        "duration_str": "", "description": "", "formats": [],
        "is_quick": True,
        "platform": platform,
        "platform_name": meta["name"],
        "aspect_ratio": meta["aspect"],
        # Instant quality defaults — shown immediately, updated by /api/info/qualities
        "qualities": [],                      # empty — real qualities come from /api/info/qualities
        "qualities_confirmed": False,  # frontend shows skeleton until this is True poll /api/info/qualities
    }

    # YouTube: construct thumbnail URL directly from video ID — no HTTP needed
    vid = _yt_video_id(url)
    if vid:
        result["thumbnail"] = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"

    # oEmbed — gets title + thumbnail in ~200-400ms, runs concurrently
    loop = asyncio.get_event_loop()
    try:
        d = await asyncio.wait_for(
            loop.run_in_executor(_executor, _fast_thumbnail, url, platform),
            timeout=3.0   # hard cap: never block more than 3s
        )
        if d.get("title"):     result["title"]     = d["title"]
        # Only override YouTube thumbnail from oEmbed if we didn't build it from ID
        if d.get("thumbnail") and not vid:
            result["thumbnail"] = d["thumbnail"]
        if d.get("uploader"):  result["uploader"]  = d["uploader"]
    except asyncio.TimeoutError:
        log.warning(f"oEmbed timed out for {platform}")
    except Exception as e:
        log.debug(f"oEmbed failed for {platform}: {e}")

    # Title fallback — use URL domain if still empty
    if not result["title"]:
        import re as _r
        m = _r.search(r"://(?:www\.)?([^/]+)", url)
        result["title"] = m.group(1) if m else url

    return result

def _ytdlp_qualities_only(url: str) -> dict:
    """
    Extract real quality list for any URL using yt-dlp.
    Fast: --no-check-formats skips per-format HTTP requests.
    Always returns at least [Best] — never returns empty.
    """
    BEST = [{"label": "Best", "height": 0, "fps": None, "size": 0, "size_str": ""}]
    hl = {2160:"4K", 1440:"1440p", 1080:"1080p", 720:"720p",
          480:"480p", 360:"360p", 240:"240p", 144:"144p"}

    def _snap_to_standard(h: int) -> int:
        """Round a non-standard height to the nearest standard height.
        e.g. 1350 → 1080, 1920 → 1080, 2048 → 1440, 432 → 480, 854 → 720.
        Returns 0 if it cannot be sensibly snapped."""
        if h in hl:
            return h
        standards = sorted(hl.keys())           # [144,240,360,480,720,1080,1440,2160]
        # Find nearest — bias towards the lower standard if equidistant
        best = min(standards, key=lambda s: abs(s - h))
        # Only snap if within 35 % of the target to avoid wild mismatches
        if abs(best - h) / best <= 0.35:
            return best
        # Above 2160: call it 4K
        if h > 2160:
            return 2160
        return 0

    try:
        cmd = [YTDLP,
               "--no-playlist", "--no-warnings", "--no-check-formats",
               "--dump-single-json", url]
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=25,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))

        if r.returncode != 0 or not r.stdout.strip():
            log.warning(f"_ytdlp_qualities_only failed: {r.stderr[:200]}")
            return {"qualities": BEST, "qualities_confirmed": True}

        info = json.loads(r.stdout.strip())
        formats = info.get("formats") or []

        # ── height extraction helpers ──────────────────────────────────────
        def get_h(f):
            h = f.get("height") or f.get("video_height") or 0
            if not h:
                res = str(f.get("resolution") or "")
                if "x" in res:
                    try: h = int(res.split("x")[1])
                    except: pass
                elif res.endswith("p"):
                    try: h = int(res[:-1])
                    except: pass
            return int(h or 0)

        def has_video(f):
            vc  = str(f.get("vcodec") or "").lower().strip()
            ac  = str(f.get("acodec") or "").lower().strip()
            ext = str(f.get("ext")    or "").lower().strip()
            fid = str(f.get("format_id") or "").lower()
            note= str(f.get("format_note") or "").lower()

            # Explicit video codec present and not "none"
            if vc and vc not in ("none", ""):
                return True
            # Audio-only stream: acodec set but vcodec absent/none — skip
            if ac and ac not in ("none", ""):
                return False
            # acodec=="none" often indicates a video-only stream even when vcodec is blank
            if ac == "none":
                return True
            # Common video containers without codec info filled in
            if ext in ("mp4", "webm", "mov", "mkv", "avi", "flv", "ts") \
               and "audio" not in fid and "audio" not in note:
                return True
            return False

        # ── build quality list ─────────────────────────────────────────────
        seen_std: set = set()   # standard heights already added
        seen_raw: set = set()   # raw heights already processed
        qs: list = []

        for fmt in sorted(formats, key=get_h, reverse=True):
            if not has_video(fmt):
                continue
            h_raw = get_h(fmt)
            if h_raw <= 0 or h_raw in seen_raw:
                continue
            seen_raw.add(h_raw)

            h_std = _snap_to_standard(h_raw)
            if h_std == 0:
                continue
            if h_std in seen_std:
                continue
            seen_std.add(h_std)

            qs.append({
                "label": hl[h_std],
                "height": h_std,
                "fps":   fmt.get("fps"),
                "size":  0,
                "size_str": "",
            })

        # ── platform-specific additions ────────────────────────────────────
        platform_meta = _detect_platform(url)
        platform = platform_meta.get("platform", "")
        if platform == "tiktok":
            return {"qualities": qs or BEST,
                    "qualities_confirmed": True,
                    "tiktok_nowm": True}

        if not qs:
            log.info(f"No qualities extracted for {platform} — returning Best")
            return {"qualities": BEST, "qualities_confirmed": True}

        return {"qualities": qs, "qualities_confirmed": True}

    except json.JSONDecodeError as e:
        log.warning(f"_ytdlp_qualities_only JSON error: {e}")
        return {"qualities": BEST, "qualities_confirmed": True}
    except subprocess.TimeoutExpired:
        log.warning("_ytdlp_qualities_only timed out")
        return {"qualities": BEST, "qualities_confirmed": True}
    except Exception as e:
        log.warning(f"_ytdlp_qualities_only error: {e}")
        return {"qualities": BEST, "qualities_confirmed": True}


@app.get("/api/info/qualities")
async def get_info_qualities(url: str):
    """Real quality list. Innertube fast path then yt-dlp fallback."""
    loop = asyncio.get_event_loop()
    try:
        return await asyncio.wait_for(
            loop.run_in_executor(_executor, _ytdlp_qualities_only, url), timeout=15.0)
    except asyncio.TimeoutError:
        return {"qualities": [{"label":"Best","height":0,"fps":None,"size":0,"size_str":""}],
                "qualities_confirmed": True, "error": "Timed out"}
    except Exception as e:
        return {"qualities": [{"label":"Best","height":0,"fps":None,"size":0,"size_str":""}],
                "qualities_confirmed": True, "error": str(e)}

@app.get("/api/info/medium")
async def get_info_medium(url: str):
    """
    Medium fetch: qualities WITH file sizes.
    Uses yt-dlp --print to get format details fast.
    """
    loop = asyncio.get_event_loop()
    try:
        return await loop.run_in_executor(_executor, _ytdlp_info_medium, url)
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

    def _snap(h: int) -> int:
        if h in hl: return h
        standards = sorted(hl.keys())
        best = min(standards, key=lambda s: abs(s - h))
        return best if abs(best - h) / best <= 0.35 else (2160 if h > 2160 else 0)

    def _is_video(f):
        vc = str(f.get("vcodec") or "").lower().strip()
        ac = str(f.get("acodec") or "").lower().strip()
        if vc and vc not in ("none", ""): return True
        if ac and ac not in ("none", ""): return False
        if ac == "none": return True
        return False

    qualities = []
    if r.returncode == 0 and r.stdout.strip():
        try:
            fmts = json.loads(r.stdout.strip())
            audio_size = 0
            for f in fmts:
                if not f.get("height") and not _is_video(f):
                    fs = f.get("filesize") or f.get("filesize_approx") or 0
                    if fs > audio_size: audio_size = fs
            seen = set(); size_map = {}
            for f in fmts:
                h_raw = int(f.get("height") or 0)
                if h_raw < 144 or not _is_video(f): continue
                h = _snap(h_raw)
                if not h: continue
                fs = (f.get("filesize") or f.get("filesize_approx") or 0) + audio_size
                if h not in size_map or fs > size_map[h]: size_map[h] = fs
            for f in sorted(fmts, key=lambda x: x.get("height") or 0, reverse=True):
                h_raw = int(f.get("height") or 0)
                if h_raw < 144 or not _is_video(f): continue
                h = _snap(h_raw)
                if not h or h in seen: continue
                seen.add(h)
                sz = size_map.get(h, 0)
                qualities.append({"label": hl[h], "height": h,
                    "fps": f.get("fps"), "size": sz,
                    "size_str": _fmt_size(sz) if sz else ""})
        except Exception: pass
    return {"qualities": qualities, "is_medium": True}

@app.get("/api/info/full")
async def get_info_full(url: str):
    loop = asyncio.get_event_loop()
    try: return await loop.run_in_executor(_executor, _ytdlp_info, url)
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


@app.get("/api/info/detailed")
async def get_info_detailed(url: str):
    """Full metadata: title, thumbnail, uploader, views, date, duration, qualities."""
    loop = asyncio.get_event_loop()
    try:
        return await asyncio.wait_for(
            loop.run_in_executor(_executor, _ytdlp_info, url), timeout=30.0)
    except asyncio.TimeoutError:
        return {"error": "Timed out", "qualities": [], "qualities_confirmed": False}
    except Exception as e:
        return {"error": str(e), "qualities": [], "qualities_confirmed": False}

# ── Playlist ──────────────────────────────────────────────────────────────────

@app.get("/api/playlist/expand")
async def expand_playlist(url: str):
    loop = asyncio.get_event_loop()
    try:
        items = await asyncio.wait_for(loop.run_in_executor(_executor, _ytdlp_playlist, url), timeout=30.0)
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
        except Exception: continue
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
        await loop.run_in_executor(_executor, _ytdlp_download, job_id, eff_req, save_path, running_loop)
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
        # TikTok no-watermark: request original quality format
        if getattr(req, "no_watermark", False) and "tiktok.com" in req.url.lower():
            cmd = [YTDLP, "-f", "download_addr-1/bestvideo+bestaudio/best",
                   "-o", base_out, "--merge-output-format", "mp4",
                   "--progress", "--newline", "--no-warnings", "--no-playlist",
                   "--socket-timeout", "30",
                   "--retries", "3",
                   "--fragment-retries", "3",
                   "--no-check-certificates",
                   "--extractor-args", "youtube:player_client=android",
                   ]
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

@app.post("/api/settings/reset")
async def reset_settings():
    global settings
    from config.settings import DEFAULTS
    settings = dict(DEFAULTS)
    _persist_settings(settings)
    return {"ok": True, "settings": settings}

@app.put("/api/settings")
async def update_settings_put(data: Dict[str, Any]):
    settings.update(data)
    _persist_settings(settings)
    return settings

@app.post("/api/settings")
async def update_settings_post(data: Dict[str, Any]):
    payload = data.get("settings", data)
    settings.update(payload)
    _persist_settings(settings)
    return settings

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
    except Exception: disk_free_gb = -1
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
        except Exception: continue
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
    for _t in ("yt-dlp", "ffmpeg", "aria2c"):
        _tool(_t)
    uvicorn.run(
        app, host="127.0.0.1", port=7433,
        log_level="warning",
        access_log=False,
        timeout_keep_alive=30,
    )
