# -*- coding: utf-8 -*-
"""Subprocess monitoring helpers for yt-dlp and ffmpeg."""

from __future__ import annotations

import subprocess
import threading
import sys

try:
    import psutil
    PSUTIL_OK = True
except ImportError:
    PSUTIL_OK = False


def _proc_tree(proc):
    if not proc or proc.poll() is not None or not PSUTIL_OK:
        return []
    try:
        parent = psutil.Process(proc.pid)
        nodes = [parent] + parent.children(recursive=True)
        out, seen = [], set()
        for n in nodes:
            try:
                if n.pid in seen:
                    continue
                seen.add(n.pid)
                out.append(n)
            except Exception:
                pass
        return out
    except Exception:
        return []


def _pause_proc_tree(proc) -> bool:
    nodes = _proc_tree(proc)
    if not nodes:
        return False
    ok = False
    for n in reversed(nodes):
        try:
            n.suspend()
            ok = True
        except Exception:
            pass
    return ok


def _resume_proc_tree(proc) -> bool:
    nodes = _proc_tree(proc)
    if not nodes:
        return False
    ok = False
    for n in nodes:
        try:
            n.resume()
            ok = True
        except Exception:
            pass
    return ok


def _pause_stop(proc):
    """Pause fallback: prefer graceful terminate so resume metadata is flushed."""
    if not proc or proc.poll() is not None:
        return
    try:
        try:
            _resume_proc_tree(proc)
        except Exception:
            pass
        try:
            proc.terminate()
        except Exception:
            pass
        try:
            proc.wait(timeout=4.0)
        except Exception:
            pass
        if proc.poll() is None:
            _kill(proc)
    except Exception:
        pass


def _kill(proc):
    """Gracefully stop a subprocess tree, then force-kill if needed."""
    if not proc or proc.poll() is not None:
        return
    try:
        # Resume first in case the process was suspended for pause.
        try:
            _resume_proc_tree(proc)
        except Exception:
            pass
        # First try graceful terminate so yt-dlp/ffmpeg can flush state.
        try:
            proc.terminate()
        except Exception:
            pass
        try:
            proc.wait(timeout=1.2)
        except Exception:
            pass
        if proc.poll() is not None:
            return

        if sys.platform == "win32":
            try:
                subprocess.run(
                    ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    timeout=4.0,
                    check=False,
                )
            except Exception:
                pass
            try:
                proc.wait(timeout=1.5)
            except Exception:
                pass
            if proc.poll() is not None:
                return

        if PSUTIL_OK:
            try:
                parent = psutil.Process(proc.pid)
                children = parent.children(recursive=True)
                for child in children:
                    try:
                        child.terminate()
                    except Exception:
                        pass
                try:
                    parent.terminate()
                except Exception:
                    pass
                _, alive = psutil.wait_procs([parent] + children, timeout=1.5)
                for p in alive:
                    try:
                        p.kill()
                    except Exception:
                        pass
            except psutil.NoSuchProcess:
                pass
        else:
            try:
                proc.kill()
            except Exception:
                pass
    except Exception:
        pass


def run_sub(cmd, on_stdout=None, on_stderr=None, job_ref=None):
    """Run a subprocess, streaming stdout/stderr lines. Thread-safe."""
    flags = 0
    extra = {}
    if sys.platform == "win32":
        flags = subprocess.CREATE_NO_WINDOW
        if hasattr(subprocess, "CREATE_NEW_PROCESS_GROUP"):
            flags |= subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        extra["start_new_session"] = True

    out_buf, err_buf = [], []

    def _read(pipe, buf, cb):
        try:
            for ln in pipe:
                ln = ln.rstrip()
                buf.append(ln)
                if cb and ln:
                    try:
                        cb(ln)
                    except Exception:
                        pass
        except Exception:
            pass
        finally:
            try:
                pipe.close()
            except Exception:
                pass

    try:
        with subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=flags,
            **extra,
        ) as proc:
            if job_ref:
                job_ref.proc = proc

            t1 = threading.Thread(target=_read, args=(proc.stdout, out_buf, on_stdout), daemon=True)
            t2 = threading.Thread(target=_read, args=(proc.stderr, err_buf, on_stderr), daemon=True)
            t1.start()
            t2.start()
            try:
                # Hard ceiling: 2 hours. A legitimate download longer than this
                # is astronomically unlikely; if the stall-detector fails this
                # ensures we don't leak a thread for 10 hours (old value: 36000).
                proc.wait(timeout=7200)
            except Exception:
                pass
            t1.join(timeout=1.0)
            t2.join(timeout=1.0)
            return proc.returncode, "\n".join(err_buf)
    except FileNotFoundError as e:
        raise RuntimeError(f"Binary not found: {cmd[0]}") from e
    except Exception as e:
        raise RuntimeError(str(e)) from e
    finally:
        if job_ref:
            job_ref.proc = None
