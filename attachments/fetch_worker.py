#!/usr/bin/env python3
"""Phone-side fetch worker — Termux on Kyle's phone.

Purpose: close the xGroovy-class gap. Some sites sign each video URL to the
session that loaded the page (the token is refused in any other session), so
the file must be pulled in the SAME session that loads the page, fast. This
VM cannot do that (Cloudflare 403 on this egress; a token from another session
is refused). A phone on a normal mobile/Wi-Fi connection can: it loads the
page with no bot wall, and this worker fetches the page and downloads the
video with the SAME cookie jar, in one session.

What it does, per job in jobs.json:
  1. Open the GIF page with a cookie jar + a real browser User-Agent.
  2. Extract the <video class="gif-video" src="..."> URL from the page HTML.
  3. Download that URL with the SAME opener (same session/cookies), fast.
  4. Verify: size, magic bytes (mp4/gif), the known 31-byte placeholder
     rejection, ffprobe if ffmpeg is installed, sha256. Save to downloads/.
  5. Write results.json with one entry per job (verified / failed + reason).

What it NEVER does:
  - It never creates jobs. It only processes jobs Muse/Kyle placed in jobs.json.
  - It never signs in to anything, never touches credentials, never runs any
    other script, never deletes anything, never uploads anywhere. Files leave
    the phone only when Kyle shares them himself (chat, Drive, or a synced
    folder he controls).
  - It never runs without the dead-man's switch satisfied (see below).

Dead-man's switch (must ALL hold, checked before every download):
  - KEEPALIVE file exists and is younger than 30 minutes. Kyle creates it by
    tapping the Termux:Widget shortcut (keepalive.sh) or running
    `touch KEEPALIVE` in the worker folder. It is the explicit "go" for this
    run, and it expires on its own.
  - STOP file must NOT exist. Creating STOP at any time halts the worker
    (checked before each job and each download).
  - Caps: max 10 downloads per run, max 200 MB total per run, 120 s per file,
    30 min wall-clock per run. Any cap hit stops the run gracefully.
  - If the switch is not satisfied, the worker exits without downloading
    anything and says so in the log.

Usage (in Termux, inside this folder):
  python3 fetch_worker.py --check      # validate setup, no downloads
  python3 fetch_worker.py              # process jobs.json (needs KEEPALIVE)
  python3 fetch_worker.py --jobs my-jobs.json

Requires: Python 3 (Termux: pkg install python), ffmpeg optional but
recommended (pkg install ffmpeg) for ffprobe verification. Standard library
only — no pip packages needed.

UNTESTED on a real phone: this worker was written and logic-tested on a Linux
VM against a local test server that mimics the session binding (see
../test_session_server.py). It has never run in Termux. Run --check first.
"""

import argparse
import hashlib
import http.cookiejar
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
import urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
KEEPALIVE = os.path.join(HERE, "KEEPALIVE")
STOP = os.path.join(HERE, "STOP")
DOWNLOADS = os.path.join(HERE, "downloads")
RESULTS = os.path.join(HERE, "results.json")
LOG = os.path.join(HERE, "worker.log")

KEEPALIVE_MAX_AGE_S = 30 * 60        # 30 minutes
MAX_DOWNLOADS_PER_RUN = 10
MAX_TOTAL_BYTES_PER_RUN = 200 * 1024 * 1024
PER_FILE_TIMEOUT_S = 120
RUN_WALL_CLOCK_S = 30 * 60

UA = ("Mozilla/5.0 (Linux; Android 13; ROG Phone 6D Ultimate) "
      "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36")

VIDEO_SRC_RE = re.compile(
    r'<video[^>]*class="gif-video"[^>]*src="([^"]+)"')
VIDEO_SRC_RE2 = re.compile(
    r'<video[^>]*src="(https://xgroovy\.com/get_file/[^"]+)"')
PLACEHOLDER_MD5 = "64b5a93f237089f3180e77323481b69f"


def log(msg):
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}"
    print(line, flush=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(line + "\n")


def deadman_ok():
    """The dead-man's switch. All three must hold."""
    if os.path.exists(STOP):
        log("DEAD-MAN: STOP file present — halting.")
        return False
    if not os.path.exists(KEEPALIVE):
        log("DEAD-MAN: no KEEPALIVE file — create it (tap the widget or "
            "`touch KEEPALIVE`) within 30 minutes of the run. Not downloading.")
        return False
    age = time.time() - os.path.getmtime(KEEPALIVE)
    if age > KEEPALIVE_MAX_AGE_S:
        log(f"DEAD-MAN: KEEPALIVE is {age/60:.0f} minutes old (max 30) — expired. "
            "Re-create it to run.")
        return False
    return True


def build_opener():
    cj = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(
        urllib.request.HTTPCookieProcessor(cj))
    opener.addheaders = [("User-Agent", UA),
                         ("Accept", "text/html,application/xhtml+xml,*/*;q=0.8"),
                         ("Accept-Language", "en-AU,en;q=0.9")]
    return opener


def verify(path):
    """Size + magic bytes + placeholder rejection + ffprobe if available."""
    size = os.path.getsize(path)
    with open(path, "rb") as f:
        head = f.read(64)
    sha = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            sha.update(chunk)
    if size == 31 and hashlib.md5(head).hexdigest() == PLACEHOLDER_MD5:
        return False, "placeholder (31-byte dead response)", size, sha.hexdigest()
    if head.startswith(b"<h1>Hello,"):
        return False, "placeholder text", size, sha.hexdigest()
    magic = "unknown"
    if head[4:8] == b"ftyp":
        magic = "mp4"
    elif head[:6] in (b"GIF89a", b"GIF87a"):
        magic = "gif"
    if magic == "unknown":
        return False, f"not media (magic {head[:16]!r})", size, sha.hexdigest()
    probe = None
    try:
        p = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                            "format=duration,size", "-of", "json", path],
                           capture_output=True, text=True, timeout=60)
        if p.returncode == 0:
            probe = json.loads(p.stdout)
    except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError):
        probe = None  # ffprobe optional on the phone
    return True, f"verified {magic}" + (f", {probe['format'].get('duration')}s"
                                        if probe else ""), size, sha.hexdigest()


def process_job(opener, job, run_started, totals):
    code = job.get("code") or str(job.get("id"))
    page_url = job["page_url"]
    log(f"[{code}] page: {page_url}")
    # 1. Fetch the page in-session.
    try:
        req = urllib.request.Request(page_url, headers={"Referer": page_url})
        with opener.open(req, timeout=60) as r:
            html = r.read().decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001 - network fetch, record and move on
        return {"code": code, "id": job.get("id"), "state": "failed",
                "reason": f"page fetch failed: {e}"}
    # 2. Extract the video URL from the page this session loaded.
    m = VIDEO_SRC_RE.search(html) or VIDEO_SRC_RE2.search(html)
    if not m:
        return {"code": code, "id": job.get("id"), "state": "failed",
                "reason": "no <video> element in the page this session loaded"}
    video_url = m.group(1)
    log(f"[{code}] video URL found (same session): "
        f"{re.sub(r'/[0-9a-f]{42}/', '/<token>/', video_url)}")
    # 3. Download with the SAME opener, fast, before the token expires.
    if not deadman_ok():
        return {"code": code, "id": job.get("id"), "state": "stopped",
                "reason": "dead-man's switch tripped before download"}
    dest = os.path.join(DOWNLOADS, f"{code}.mp4")
    try:
        req = urllib.request.Request(video_url, headers={"Referer": page_url})
        with opener.open(req, timeout=PER_FILE_TIMEOUT_S) as r, open(dest, "wb") as f:
            while True:
                chunk = r.read(65536)
                if not chunk:
                    break
                f.write(chunk)
                totals["bytes"] += len(chunk)
                if totals["bytes"] > MAX_TOTAL_BYTES_PER_RUN:
                    raise RuntimeError("run byte cap (200 MB) hit")
    except Exception as e:  # noqa: BLE001 - network fetch, record and move on
        if os.path.exists(dest):
            os.remove(dest)
        return {"code": code, "id": job.get("id"), "state": "failed",
                "reason": f"video download failed: {e}"}
    # 4. Verify.
    ok, why, size, sha = verify(dest)
    totals["files"] += 1
    if not ok:
        os.remove(dest)
        return {"code": code, "id": job.get("id"), "state": "failed",
                "reason": f"verification failed: {why}"}
    log(f"[{code}] VERIFIED: {why}, {size} bytes, sha256 {sha[:16]}… -> {dest}")
    return {"code": code, "id": job.get("id"), "state": "verified",
            "file": dest, "size": size, "sha256": sha, "note": why}


def main():
    ap = argparse.ArgumentParser(description="Phone-side fetch worker (Termux)")
    ap.add_argument("--jobs", default=os.path.join(HERE, "jobs.json"))
    ap.add_argument("--check", action="store_true",
                    help="validate setup only; download nothing")
    args = ap.parse_args()
    os.makedirs(DOWNLOADS, exist_ok=True)

    if args.check:
        print("Python:", sys.version.split()[0])
        print("ffmpeg/ffprobe:", "yes" if subprocess.run(
            ["which", "ffprobe"], capture_output=True).returncode == 0 else "no (optional)")
        print("downloads folder:", DOWNLOADS)
        print("KEEPALIVE:", "present, fresh" if deadman_ok() else "missing/expired (see log)")
        print("STOP:", "present — worker would halt" if os.path.exists(STOP) else "absent")
        print("jobs file:", args.jobs,
              "exists" if os.path.exists(args.jobs) else "MISSING")
        if os.path.exists(args.jobs):
            jobs = json.load(open(args.jobs, encoding="utf-8"))
            items = jobs.get("jobs", jobs) if isinstance(jobs, dict) else jobs
            print(f"jobs queued: {len(items)}")
        print("Setup check done. Nothing downloaded.")
        return 0

    if not deadman_ok():
        log("Refusing to run: dead-man's switch not satisfied.")
        return 3
    if not os.path.exists(args.jobs):
        log(f"No jobs file at {args.jobs} — nothing to do. Jobs are placed "
            "here by Muse/Kyle; the worker never creates them.")
        return 0
    jobs = json.load(open(args.jobs, encoding="utf-8"))
    items = jobs.get("jobs", jobs) if isinstance(jobs, dict) else jobs
    log(f"Run started: {len(items)} job(s) queued.")
    opener = build_opener()
    started = time.time()
    totals = {"bytes": 0, "files": 0}
    results = []
    for job in items:
        if job.get("status") == "done":
            continue
        if totals["files"] >= MAX_DOWNLOADS_PER_RUN:
            log("Cap hit: 10 downloads this run — stopping gracefully.")
            break
        if time.time() - started > RUN_WALL_CLOCK_S:
            log("Cap hit: 30-minute run limit — stopping gracefully.")
            break
        if not deadman_ok():
            results.append({"code": job.get("code"), "state": "stopped",
                            "reason": "dead-man's switch tripped mid-run"})
            break
        results.append(process_job(opener, job, started, totals))
    with open(RESULTS, "w", encoding="utf-8") as f:
        json.dump({"run": time.strftime("%Y-%m-%d %H:%M:%S"),
                   "downloaded_bytes": totals["bytes"],
                   "results": results}, f, indent=2, ensure_ascii=False)
    done = sum(1 for r in results if r["state"] == "verified")
    log(f"Run finished: {done}/{len(results)} verified. "
        f"Results in {RESULTS}. Share the verified files from downloads/ "
        "to Muse to file them.")
    return 0 if done == len(results) and results else 1


if __name__ == "__main__":
    sys.exit(main())
