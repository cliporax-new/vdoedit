# ReText Telegram video bot — deployment required

This is the optional self-hosted Docker alternative. The active Lovable setup now uses `/telegram`, private Cloud jobs, the existing AI detector, and a signed `/api/public/telegram/webhook` endpoint. An authorized operator must sign in and explicitly start the browser processor; the website must stay open. Telegram senders need no website account and the bot charges them nothing; Cloud and AI usage are paid by the builder. Do not run `configure.py` unless intentionally switching Telegram away from the Lovable webhook.

This folder exists only because Lovable's hosting (Cloudflare Workers) cannot decode or render video — no FFmpeg, no browser canvas. Telegram handling, job storage, and the AI detector all stay on Lovable. Nothing here requires GitHub: the code can be copied to any server directly.

## New hosting setup

1. Create a paid Docker-capable hosting account (for example Render). A persistent disk and an always-on instance are necessary; free sleeping instances are unsuitable. Budget for the host's current pricing, preferably at least 2 GB RAM and 1–2 CPUs.
2. Get the code onto that server — GitHub is **not required**. Either download the project code from Lovable (Project settings → Git → Download codebase, or the Code editor's file-tree download) and upload the `services/telegram-bot` folder, or `git clone` from a repository if you already keep one. Then create the Docker web service: root directory `services/telegram-bot`, Dockerfile `Dockerfile`, listening port `8000`, health check `/health`.
3. Attach a persistent disk at `/data`. Run **one instance and one worker**; SQLite and the processing queue must share this disk. Files and text lists expire after 24 hours.
4. In the hosting provider's secure environment settings, set `TELEGRAM_BOT_TOKEN` to the BotFather token (direct mode, recommended on a VPS). Alternatively set `LOVABLE_API_KEY` + `TELEGRAM_API_KEY` gateway credentials. Never commit or print the token.
5. Set `BOT_PUBLIC=1` so anyone can use the bot for free (the server cost is the owner's). Without it, only numeric IDs in `BOT_ALLOWED_USER_IDS` are served.
6. Set `BOT_PUBLIC_URL` to this service's HTTPS origin. In its hosting shell, run `python configure.py`. It checks `/health`, registers commands, and registers the signed webhook without exposing its secret. Do not point Telegram at the ReText website: it doesn't host the native processor.
7. Open the connected bot (`@Editorxvdoo_bot`) in Telegram, send `/start`, then a short screen recording. Edit a single row's quoted value and paste the **whole** list back. The bot automatically renders and sends `edited.mp4`. Check the video, scrolling, original audio, `/status`, and `/cancel` before adding users.

## Copy/paste format

```text
VIDEO: <the bot supplies this ID>
T0001 | "India"
T0002 | "34.8%"
```

Change only quoted values (e.g. `"India"` to `"US"`). Row order may change; IDs must stay intact. Duplicate words in different visual contexts have distinct IDs. Partial lists, repeated IDs, invented IDs, and a different video's header are rejected. Long lists are delivered as `texts.txt`, which can be edited and uploaded back.

`/start` and `/help` show instructions; `/texts` resends the current list; `/status` shows progress; `/cancel` stops a job. Users can access only their own private-chat jobs. Sending changed text queues rendering automatically—no additional `/save` command needed.

## Detection and rendering limits

- The website's existing vision model is unchanged. **This dedicated bot initially uses local Tesseract OCR (English + Hindi), not the website's AI detector.** It avoids per-frame AI charges; accuracy is different and must be checked on real recordings.
- Input: 20 MB, 60 seconds, 1080p pixel area; output: 50 MB. These are conservative initial service limits; Telegram's hosted Bot API download/upload limits also apply.
- OCR samples four frames per second across the recording. Short-lived, blurry, stylized, or unsupported-language text can be missed. It does not promise every character in every frame.
- All selected replacements share one full-frame render pass. Their visual templates follow vertical scrolling within the original column. Ambiguous matches are skipped instead of replacing an arbitrary repeated word. Zooming, reflow, major horizontal movement, and changed backgrounds require further tracking work.
- Original audio is re-encoded and retained when present. Variable-frame-rate timing, rotation metadata, and HDR sources need additional validation; prefer SDR constant-frame-rate MP4 screen recordings.
- Video backgrounds are inpainted, and replacement fonts are fitted into the source box. Exact original font matching is not guaranteed. Inspect the returned video before forwarding it.
- Queue state is durable; restart retries pending processing. Telegram delivery is at-least-once: a crash just after sending can produce a duplicate final reply. The bot is private by default to prevent unauthorized compute usage.

## Local tests (no real token needed)

Install `requirements.txt`, FFmpeg, Tesseract (English and Hindi), and the listed fonts. Run `python -m unittest discover -s services/telegram-bot -p 'test_*.py'` from the repository root. Keep fixtures and test output in temporary directories.