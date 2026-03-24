# -*- coding: utf-8 -*-
"""Structured, buffered logging setup."""

from __future__ import annotations

import logging
from logging.handlers import RotatingFileHandler, MemoryHandler
from pathlib import Path
from typing import Iterable, Optional

LOG_FIELDS = ("job_id", "task", "url", "title")


class _ContextFilter(logging.Filter):
    def __init__(self, fields: Iterable[str]):
        super().__init__()
        self._fields = tuple(fields)

    def filter(self, record: logging.LogRecord) -> bool:
        for field in self._fields:
            if not hasattr(record, field):
                setattr(record, field, "")
        return True


def configure_logging(
    log_dir: str,
    download_log_path: Optional[str] = None,
    error_log_path: Optional[str] = None,
    app_version: Optional[str] = None,
) -> logging.Logger:
    logger = logging.getLogger("rocks")
    if logger.handlers:
        return logger

    Path(log_dir).mkdir(parents=True, exist_ok=True)

    logger.setLevel(logging.INFO)
    logger.propagate = False

    fmt = (
        "%(asctime)s %(levelname)s %(name)s "
        "job_id=%(job_id)s task=%(task)s url=%(url)s title=%(title)s "
        "%(message)s"
    )
    formatter = logging.Formatter(fmt)
    filter_ctx = _ContextFilter(LOG_FIELDS)

    dl_path = download_log_path or str(Path(log_dir) / "download.log")
    err_path = error_log_path or str(Path(log_dir) / "errors.log")

    dl_handler = RotatingFileHandler(dl_path, maxBytes=2_000_000, backupCount=3, encoding="utf-8")
    dl_handler.setLevel(logging.INFO)
    dl_handler.setFormatter(formatter)
    dl_handler.addFilter(filter_ctx)

    err_handler = RotatingFileHandler(err_path, maxBytes=1_000_000, backupCount=5, encoding="utf-8")
    err_handler.setLevel(logging.WARNING)
    err_handler.setFormatter(formatter)
    err_handler.addFilter(filter_ctx)

    # Buffer logs in memory and flush on warnings/errors or when full.
    mem_handler = MemoryHandler(capacity=200, flushLevel=logging.WARNING, target=dl_handler)
    mem_handler.addFilter(filter_ctx)

    logger.addHandler(mem_handler)
    logger.addHandler(err_handler)

    logger.info(
        "logging initialized",
        extra={"job_id": "", "task": "", "url": "", "title": f"app={app_version or ''}"},
    )
    return logger


def get_logger(name: Optional[str] = None) -> logging.Logger:
    return logging.getLogger("rocks" if not name else f"rocks.{name}")


def log_exception(logger: logging.Logger, scope: str, exc: Exception) -> None:
    logger.error(
        "exception",
        exc_info=(type(exc), exc, exc.__traceback__),
        extra={"task": scope, "job_id": "", "url": "", "title": str(exc)[:120]},
    )
