# Screen Recording Editor AI (vdoedit)

AI-powered web app that edits text **inside** screen recordings. Upload a
recording, the app detects visible text / numbers / percentages / progress
bars, you type replacements (e.g. `India -> United States`, `74.8% -> 82.5%`),
and it tracks and replaces them through the whole video — then exports an MP4
with the original audio preserved. No re-recording needed.

> Educational snapshot of the production codebase (screenrecordingeditor.site).
> Secrets and binary media assets are intentionally excluded — see below.

## Features
- Upload screen recordings (MP4/MOV etc.) and edit in the browser
- AI text detection with bounding boxes matched to the original text
- Replace text, numbers, percentages and progress-bar values
- Font weight / ink colour / size matching so replacements look native
- Whole-video tracking (scrolling / reappearing text, dropout bridging)
- Original audio preserved, high-quality MP4 export, free re-exports
- Accounts, wallet/credits and pay-per-upload pricing ($1 per upload)
- Premium purple SaaS landing page + editor UI, mobile responsive

## Tech stack
- TypeScript, React, TanStack Start/Router, Vite, Tailwind CSS, Radix UI
- FFmpeg.wasm (`@ffmpeg/ffmpeg`) for in-browser video processing
- Supabase (auth / database / storage) via `@supabase/supabase-js`
- Drizzle ORM, Vitest tests, Bun package manager
- Docker + Caddy reverse proxy in production (see `deploy/`)

## Folder structure
```
src/            App code: routes, components, lib (detection/replace/export logic), tests
src/lib/        Core editing engine: detection boxes, weight/colour matching, tracking, export
src/routes/     Pages: landing, editor, login, wallet, guide
services/       Auxiliary services (e.g. telegram-bot)
supabase/       Supabase config / functions / migrations
drizzle/        Database schema & migrations
deploy/         Dockerfile, docker compose, Caddyfile examples
public/         Static public assets (binary media excluded from this snapshot)
```

## How the editing flow works
1. **Upload** — user uploads a screen recording.
2. **Detect** — a frame is analysed; text boxes are detected and trimmed to the
   label (not stretched to neighbouring percentages), ink colour and font
   weight (400/500/600/700) are measured from the original pixels.
3. **Replace** — user enters replacement text/values.
4. **Track** — replacements follow the text across frames, including scrolling
   content; 1–2 frame tracking dropouts are bridged to avoid flicker.
5. **Export** — frames are redrawn with the same draw path as preview and
   encoded to MP4 with the original audio track.

## Local setup
```bash
bun install          # or: npm install
cp .env.example .env # fill in your own values (never commit .env)
bun run dev          # start dev server
bun run test         # run Vitest test suite
bun run build        # production build
```

## Environment variables
See `.env.example` for the full list (names only). You need your own Supabase
project URL + keys and any payment/AI provider keys the deployment uses.
**Never commit real secrets** — `.env` is gitignored.

## Deployment notes
- `deploy/` contains the Dockerfile, compose file and Caddyfile used in
  production (genericised). The app container serves on port 3000 behind Caddy.
- If you deploy beside other sites on a shared Docker network, give every
  service a unique container/alias name — a reused alias silently round-robins
  traffic between sites. Always verify each domain by page **title/content**,
  never by HTTP 200 alone.
- Take a source backup before every production change.

## Excluded from this snapshot
- All `.env*` files and secret values (use `.env.example` as the template)
- Binary assets: images, videos, fonts, icons (`.png/.jpg/.mp4/.webm/.woff/.ico`
  etc.) — code still references them; restore your own copies under
  `src/assets/` and `public/` before building the full visual site
- Favicon/logo PNG+ICO set (`public/favicon*`, `apple-touch-icon.png`,
  `android-chrome-*.png`, `og-image.png`) is binary and excluded here;
  `public/logo.svg` + `public/favicon.svg` are the source artwork to
  regenerate them from (gradient squircle, play glyph + AI sparkle).
- `node_modules`, build output, database data, user uploads

## License / purpose
Shared for educational purposes. All rights reserved by the owner; do not
redeploy as a competing commercial service without permission.
