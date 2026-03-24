# -*- coding: utf-8 -*-
"""One worker thread per download job."""

from __future__ import annotations

import threading
from typing import Callable, Optional


class DownloadWorker(threading.Thread):
    def __init__(
        self,
        job,
        row,
        execute_fn: Callable,
        on_done: Optional[Callable] = None,
        on_error: Optional[Callable[[Exception], None]] = None,
    ):
        super().__init__(daemon=True)
        self._job = job
        self._row = row
        self._execute_fn = execute_fn
        self._on_done = on_done
        self._on_error = on_error

    def run(self) -> None:
        try:
            self._execute_fn(self._job, self._row)
            if self._on_done:
                self._on_done(self._job)
        except Exception as exc:
            if self._on_error:
                self._on_error(exc)
            else:
                # No handler provided — at minimum write to stderr so the failure
                # is not silently swallowed and disappears without a trace.
                import traceback, sys
                print(
                    f"[DownloadWorker] Unhandled exception in job {getattr(self._job, 'key', '?')}: "
                    f"{exc}\n{traceback.format_exc()}",
                    file=sys.stderr,
                )
