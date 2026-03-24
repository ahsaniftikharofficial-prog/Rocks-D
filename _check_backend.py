"""
Single-process backend health poller used by START.bat.
Polls GET /api/status every 0.5s until it responds or timeout is reached.
Much faster than spawning a new powershell.exe for every poll.

Usage: python _check_backend.py <port> <timeout_seconds>
Exit 0 = backend is up. Exit 1 = timed out.
"""
import sys, time, urllib.request, urllib.error

port    = int(sys.argv[1]) if len(sys.argv) > 1 else 7433
timeout = int(sys.argv[2]) if len(sys.argv) > 2 else 30
url     = f"http://localhost:{port}/api/status"

start = time.time()
while True:
    try:
        urllib.request.urlopen(url, timeout=2)
        elapsed = time.time() - start
        print(f" [ OK ] Backend ready after {elapsed:.1f}s.")
        sys.exit(0)
    except Exception:
        pass
    if time.time() - start >= timeout:
        print(f" [WARN] Backend did not respond after {timeout}s.")
        sys.exit(1)
    time.sleep(0.5)
