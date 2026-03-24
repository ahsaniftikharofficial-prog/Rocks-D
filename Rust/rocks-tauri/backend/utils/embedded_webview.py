import argparse
import json
import os
import sys
import urllib.parse


def _pick_gui_backend() -> str:
    # Prefer explicit override, otherwise prefer Tk to avoid GPU/GL issues on some systems.
    forced = os.environ.get("EMBED_WEBVIEW_GUI", "").strip().lower()
    if forced in ("tk", "qt"):
        return forced
    # Default to Tk for stability.
    return "tk"

    # (Optional) Prefer Qt if available; fallback to Tk.
    try:
        import qtpy  # noqa: F401
        return "qt"
    except Exception:
        pass
    try:
        import PyQt6  # noqa: F401
        return "qt"
    except Exception:
        pass
    return "tk"


def _apply_qt_env() -> None:
    # Work around GPU/DirectComposition crashes on some systems.
    flags = os.environ.get("QTWEBENGINE_CHROMIUM_FLAGS", "")
    extra = "--disable-gpu --disable-gpu-compositing --disable-features=VizDisplayCompositor"
    if extra not in flags:
        os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = (flags + " " + extra).strip()
    os.environ.setdefault("QT_OPENGL", "software")
    os.environ.setdefault("QTWEBENGINE_DISABLE_GPU", "1")



def _parse_headers(raw: str) -> dict:
    if not raw:
        return {}
    try:
        data = json.loads(raw)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


DEFAULT_BLOCKED_HOSTS = [
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "adservice.google.com",
    "adnxs.com",
    "adsrvr.org",
    "adsterra.com",
    "propellerads.com",
    "popads.net",
    "onclickads.net",
    "mgid.com",
    "exoclick.com",
    "trafficjunky.net",
    "juicyads.com",
]


def _load_blocklist() -> list[str]:
    blocked = []
    base = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    path = os.path.join(base, "config", "adblock.txt")
    if os.path.isfile(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                for line in f:
                    raw = line.strip()
                    if not raw or raw.startswith("#"):
                        continue
                    if "://" in raw:
                        try:
                            host = urllib.parse.urlparse(raw).hostname or ""
                        except Exception:
                            host = ""
                    else:
                        host = raw
                    host = host.strip().lower()
                    if host:
                        blocked.append(host)
        except Exception:
            pass
    return blocked


def _build_block_js(blocked: list[str], allowed_host: str, original_url: str) -> str:
    data = json.dumps(blocked or [], ensure_ascii=False)
    allow = json.dumps([allowed_host] if allowed_host else [], ensure_ascii=False)
    orig = json.dumps(original_url or "", ensure_ascii=False)
    # Basic popup + iframe ad blocking. Keep JS ES5-compatible for older engines.
    return (
        "(function(){"
        "var blocked=" + data + ";"
        "var allowed=" + allow + ";"
        "var original=" + orig + ";"
        "function host(u){try{var x=new URL(u,location.href);return x.hostname||'';}catch(e){return '';}}"
        "function isBlocked(u){var h=host(u).toLowerCase();if(!h)return false;"
        "for(var i=0;i<blocked.length;i++){var b=blocked[i];"
        "if(h===b||h.endsWith('.'+b))return true;}return false;}"
        "function isAllowedHost(h){if(!h)return true;"
        "for(var i=0;i<allowed.length;i++){var a=allowed[i];"
        "if(h===a||h.endsWith('.'+a))return true;}return false;}"
        "window.open=function(){return null;};"
        "try{"
        "var _assign=window.location.assign.bind(window.location);"
        "var _replace=window.location.replace.bind(window.location);"
        "window.location.assign=function(u){if(isBlocked(u))return;return _assign(u);};"
        "window.location.replace=function(u){if(isBlocked(u))return;return _replace(u);};"
        "}catch(e){}"
        "document.addEventListener('click',function(e){"
        "var el=e.target;while(el&&el.tagName&&el.tagName.toLowerCase()!=='a'){el=el.parentElement;}"
        "if(!el)return;var href=el.getAttribute('href')||'';"
        "var tgt=(el.getAttribute('target')||'').toLowerCase();"
        "if(tgt==='_blank'||isBlocked(href)){e.preventDefault();e.stopPropagation();}"
        "},true);"
        "function guardNav(){"
        "var h=location.hostname.toLowerCase();"
        "if(!isAllowedHost(h)){"
        "try{if(original){location.replace(original);}}catch(e){}"
        "}"
        "}"
        "function clean(){"
        "var ifr=document.getElementsByTagName('iframe');"
        "for(var i=ifr.length-1;i>=0;i--){var src=ifr[i].getAttribute('src')||'';"
        "if(isBlocked(src))ifr[i].parentNode.removeChild(ifr[i]);}"
        "}"
        "clean();"
        "guardNav();"
        "if(window.MutationObserver){"
        "var mo=new MutationObserver(function(){clean();guardNav();});"
        "mo.observe(document.documentElement,{childList:true,subtree:true});"
        "}"
        "setTimeout(function(){clean();guardNav();},1000);"
        "})();"
    )


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True)
    ap.add_argument("--title", default="Stream")
    ap.add_argument("--headers", default="")
    args = ap.parse_args()

    headers = _parse_headers(args.headers)
    blocked = DEFAULT_BLOCKED_HOSTS + _load_blocklist()
    try:
        allowed_host = urllib.parse.urlparse(args.url).hostname or ""
    except Exception:
        allowed_host = ""

    try:
        import webview  # noqa: F401
    except Exception as e:
        sys.stderr.write(f"pywebview import failed: {e}\n")
        return 2

    try:
        webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = False
        webview.settings["ALLOW_DOWNLOADS"] = False
    except Exception:
        pass

    gui = _pick_gui_backend()
    if gui == "tk":
        try:
            import tkinter  # noqa: F401
        except Exception as e:
            sys.stderr.write(f"tkinter unavailable: {e}\n")
            return 3
    else:
        _apply_qt_env()

    try:
        import webview
        create_kwargs = {
            "width": 980,
            "height": 640,
        }
        try:
            import inspect
            sig = inspect.signature(webview.create_window)
            if "http_headers" in sig.parameters:
                create_kwargs["http_headers"] = headers or {}
        except Exception:
            pass

        window = webview.create_window(
            args.title,
            args.url,
            **create_kwargs,
        )
        try:
            js = _build_block_js(blocked, allowed_host, args.url)
            window.events.loaded += lambda w: w.evaluate_js(js)
        except Exception:
            pass
        try:
            webview.start(gui=gui, debug=False)
            return 0
        except Exception as e:
            if gui != "tk":
                try:
                    # Fallback to Tk if Qt backend fails (GPU/DirectComposition issues).
                    webview.start(gui="tk", debug=False)
                    return 0
                except Exception as e2:
                    sys.stderr.write(f"webview start failed (qt->tk): {e2}\n")
                    return 4
            sys.stderr.write(f"webview start failed: {e}\n")
            return 4
    except Exception as e:
        sys.stderr.write(f"webview error: {e}\n")
        return 5


if __name__ == "__main__":
    raise SystemExit(main())
