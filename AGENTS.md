<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

- AI calls run in createServerFn modules under src/lib/*.functions.ts (src/server/ is import-protected from client code).
- Video text replacement stays client-side; the website lazily loads Mediabunny for frame-based MP4 export with preserved audio and uses audio-preserving MediaRecorder playback only when codecs are unsupported, avoiding server video processing.
- Edits are committed explicitly with Save through one shared whole-video scan using detection-frame templates; typing never starts scanning, and export requires the current batch to be saved so incomplete drafts cannot be downloaded.
- Bind detection time before awaiting AI; when tracking misses a detection position, Save pins the edit at its detected spot instead of failing, so Save always completes.
- Save reuses tracks only when template geometry, context, and timing match; use sequential WebCodecs sampling with seek fallback, share detection-frame reads, and skip identical frames without lowering tracking frequency.
- Store decoded frame timestamps in saved tracks and hold each frame's own position/visibility until the next decoded frame; interpolation between duplicate samples exposes original text during scrolling.
- Compile template offsets once in the browser-safe text matcher, use contrast-first fixed-denominator rejection and a small stationary neighborhood, and retain full-column recovery so scrolling and reappearance remain searchable.
- Save samples text visibility at 60 Hz and recovers softened letter shapes locally first, then within the original text column using stronger correlation and a sparse rejection gate; never blindly bridge missing frames across tab changes.
- The hosted Telegram bot uses authenticated server functions, a signed public webhook, private Cloud storage, and an explicitly started browser processor; the optional Docker service remains a self-hosting alternative because native processing cannot run inside the Worker.
- Telegram copy/paste lists use immutable job and row IDs with server-held visual templates, so replacements cannot be applied by a global string search or across users.
- Telegram is public for senders, but processing access and the global private job queue require a server-validated admin role; leases make browser claims atomic and prevent stale completions.
- Website navigation serves only the landing, guide, login, wallet and account-gated editor; legacy Telegram/operator URLs redirect to the editor and the root never mounts the dormant bot processor, avoiding bot requests on login or upload.
- Use a shared browser-safe brand module and header logo component across content pages so website and installed-app identity stay consistent.
- Render every edit from an untouched frame, erase only the original letter pixels (inpaint from surrounding pixels, never a rectangle fill unless the user picks a custom background), and size replacements by original ink height, shrinking only at the frame edge; this keeps chips, cards and bars intact and text the same size.
- Mobile fallback export reuses the decoded preview and click-resumed audio; retain rendered blobs for a separate user-activated download/share click so mobile browsers do not drop downloads after encoding.
- Uploads pass through a local preparation step: files the browser plays and WebCodecs decodes are used untouched; others are converted once to MP4 H.264/AAC with Mediabunny, falling back to lazily loaded ffmpeg.wasm (excluded from Vite pre-bundling) so any format/codec is editable and exports stay MP4.
- Percentage edits rebuild the adjacent progress bar (same row or just below the value; track span = 100%) from the recording's own bar columns (caps, body, fill end, track end) so shape, thickness and blur never change; bar pixels must differ from pixels above and below so card margins never extend a bar; flat drawing is only a fallback. Footprint restoration is frame-local (never an outer flat rectangle), relative to the text box so it follows the saved track; users can turn it off per edit. The bar always keeps the colour found in the recording — only its filled length changes, so no colour control is offered for it.
- Anchor percentage tracks to the adjacent detected row label when available; short numeric templates alone confuse similar values across rows.
- Keep preview playback controls outside the video/canvas picture; native video-control shadows shade only the video and expose opaque replacement patches above it.
- Measure bar thickness at half coverage and store its edge softness separately; drawing the entire blurred footprint as solid ink makes replacement bars thicker than the recording.
- Store per-edit bar adjustments separately from detected geometry; preview and export share brightness/blur, centre-based thickness and source-pixel offsets, restoring the untouched old footprint first so moving a bar leaves no duplicate and style-only saves reuse tracking.
- Direct bar gestures use source-pixel SVG coordinates and shared adjustments, keeping text anchors and Save/export unchanged.
- Payment logic follows src/lib/AGENTS.md; VPS deployment follows deploy/AGENTS.md.
- Editor guidance derives its active step from existing upload/edit/save/export state through EditorWorkflow; it never starts detection, scanning or payment, keeping instructions consistent with the manual workflow.
- Landing examples are explicitly labelled and interactive; do not present sample detections as live results or invent ratings, partners or discounts to imitate a visual reference.
- Authentication uses one website form and shared error/wait helpers; defer cache work outside auth callbacks and refresh only on identity changes to prevent lock stalls and tab-focus refetch storms.
- Serve the interface font locally and share it for headings/body; this avoids blocking external font requests on every content page.
- Upload admission uses the browser-safe paid-upload helper; export is rendering-only, preventing download-time wallet charges.
- Page backgrounds use shared CSS tokens, not host-specific asset URLs, so VPS and preview stay consistent.
- Picture areas reuse the Edit pipeline via an Edit.image key (in-memory editImages), keeping one Save/export path.
