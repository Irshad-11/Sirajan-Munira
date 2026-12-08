#!/usr/bin/env python3
"""Start the local backend: PostgREST (downloaded on first run) + the FastAPI gateway on one address.

    python run.py            # http://127.0.0.1:8000  — stop with Ctrl+C
    python run.py --reload   # restart the API automatically when you edit backend/app/*.py
"""
from __future__ import annotations

import argparse
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

BACKEND = Path(__file__).resolve().parent
sys.path.insert(0, str(BACKEND))


def wait_for(url: str, seconds: float, headers: dict | None = None) -> bool:
    end = time.time() + seconds
    while time.time() < end:
        try:
            req = urllib.request.Request(url, headers=headers or {})
            with urllib.request.urlopen(req, timeout=2) as r:  # noqa: S310 - local address
                if r.status < 500:
                    return True
        except urllib.error.HTTPError as e:
            if e.code < 500:
                return True
        except (urllib.error.URLError, ConnectionError, TimeoutError, OSError):
            pass
        time.sleep(0.3)
    return False


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--reload", action="store_true", help="auto-restart the API on code changes")
    a = ap.parse_args()

    from app.config import ENV_FILE, settings
    probs = settings.problems()
    if probs:
        print("! " + "\n! ".join(probs))
        sys.exit(1)

    from app import postgrest_bin
    binary = postgrest_bin.ensure()
    conf = postgrest_bin.write_conf()
    logs = BACKEND / "logs"
    logs.mkdir(exist_ok=True)
    log_path = logs / "postgrest.log"
    log = open(log_path, "ab", buffering=0)  # noqa: SIM115 - kept open while PostgREST runs

    pgrst = subprocess.Popen([str(binary), str(conf)], stdout=log, stderr=subprocess.STDOUT, cwd=str(BACKEND))

    def stop(*_):
        if pgrst.poll() is None:
            pgrst.terminate()
            try:
                pgrst.wait(5)
            except subprocess.TimeoutExpired:
                pgrst.kill()

    signal.signal(signal.SIGTERM, lambda *_: (stop(), sys.exit(0)))
    if not wait_for(f"{settings.postgrest_url}/", 25, {"Authorization": f"Bearer {settings.anon_key}"}) or pgrst.poll() is not None:
        stop()
        tail = log_path.read_text(errors="replace").splitlines()[-15:]
        print("! PostgREST did not start. Last lines of backend/logs/postgrest.log:\n  " + "\n  ".join(tail))
        print("  Check: python manage.py check   (database created? authenticator password set by init-db?)")
        sys.exit(1)

    url = settings.api_url
    print(f"""
  ┌────────────────────────────────────────────────────────────────────┐
  │  Sirājan Munīrā local backend (Supabase compatible) is running      │
  └────────────────────────────────────────────────────────────────────┘
   API URL      {url}
   anon key     {settings.anon_key[:24]}…   (python manage.py keys)
   database     {settings.db_name} on port {settings.pg_port}
   files        {settings.storage_path}
   PostgREST    {settings.postgrest_url}  (internal)   log: backend/logs/postgrest.log

   Website on this backend:   cd {BACKEND.parent} && npm run dev:local
   Website on Supabase:       npm run dev        (nothing to change)
   Settings: {ENV_FILE}       Stop: Ctrl+C
""", flush=True)

    import uvicorn
    try:
        uvicorn.run("app.main:app", host=settings.api_host, port=settings.api_port, reload=a.reload,
                    reload_dirs=[str(BACKEND / "app")] if a.reload else None, log_level="info", proxy_headers=settings.trust_proxy)
    finally:
        stop()
        log.close()


if __name__ == "__main__":
    main()
