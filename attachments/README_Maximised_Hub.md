# Maximised Media Hub Package – 2026-11-29

Single downloadable kit for Android / Termux / Tasker local media viewing.

## Contents
- **Maximised_Local_Media_Hub.html** — pure offline HTML: drag-drop or file picker, object-URL playback, optional server list.
- **scenes_v2_maximised.json** — simplified Scenes V2 Video player (paste into JSON tab).
- **termux_media_server.py** — loopback range-request server (python3 termux_media_server.py /sdcard/Download).
- **README.md** — this file.

## Quick start (HTML – zero setup)
1. Download the HTML to phone.
2. Open in Chrome.
3. Load Files or drop clips. Plays immediately via object URLs.

## Tasker Scenes V2
1. Scenes → new → JSON/Code tab → paste scenes_v2_maximised.json → save as “Media Hub”.
2. Task: Variable Set %clip_url = file:///sdcard/Download/clip.mp4  
   Variable Set %safe_title = Title  
   Show Scene v2 → Media Hub.

## Termux server (seeking + larger files)
```
pkg install python
python3 termux_media_server.py /sdcard/Download
```
Open http://127.0.0.1:8765 in browser (or point the HTML at it). Supports Range for seeking.

## Integration notes
- Pairs with media-retriever catalog lookups and media-vault-optimizer for downloadable H.264.
- Phone-worker fetch results land in downloads/ and can be pointed at by %clip_url or the HTML.
- Keep everything local. No cloud upload unless you explicitly approve.

Master folder retains full history. This is the single maximised drop.
