- OxaPay logic stays in lazily imported server-only modules; browser code receives no merchant or privileged database credentials.
- The VPS forwards payment creation with the user's bearer and callbacks with untouched body/HMAC to a fixed configured Cloud origin when it lacks a service-role key, retaining private wallet storage without exporting that key.
- OxaPay credits require a signed callback plus a freshly verified Paid invoice; manual credits use a separate owner-authorized, atomic audited RPC. Return query parameters never prove payment.
- Wallet amount entry uses the browser-safe topup-amount parser backed by the existing invoice schema, so decimal validation cannot drift from checkout limits.
- Confirm uploads, prepare locally before the idempotent wallet debit, and admit files only after payment succeeds; retain failed-attempt references for safe retries. Export never debits.
- Cloud provider calls use the fixed, merchant-key-authenticated VPS relay to avoid shared-egress rate limits; the relay only allows invoice creation/status, never wallet access or arbitrary destinations.
- Admin server functions use authenticated, owner-checked database RPCs for user listing and atomic audited wallet credits; a stable request UUID prevents duplicate credits on retries without exposing privileged keys.
- Text sizing uses one target ink band, keeps the original baseline and caps only replacement ink above the baseline in the shared preview/export renderer (and bot), so capitals cannot enlarge text while descenders never shrink it.
- Fallback-pinned tracks are frame-held and end with a hidden point, and shape-only recovery requires a plausible contrast gain, so replacements never spread across the whole video or onto charts.- Save decodes every real frame (not timed samples) and builds templates through the same decoder; player-vs-WebCodecs colour differences otherwise break strict matches, and skipped VFR frames cause scroll glitches.
- While text is seen, matching uses motion prediction plus a distance cost and sub-pixel refinement, so look-alike list rows never steal a track and replacements do not jitter.
- Preview paints the full frame plus edits in requestVideoFrameCallback with mediaTime (posAt allows 2 ms clock rounding), so overlay and video are never a frame apart.

- Save runs in the background (separate `saving` flag, not `busy`) and merges only tracking results by edit id and tracking signature, so users keep detecting/editing other screens and one Save covers the whole video; a blank template is skipped and pinned, never aborting the shared scan.
- Detect retries once on the server (429/5xx/timeout) and once in the browser for transient failures, so a dropped connection needs no second click.
- prepareVideo probes the picked file's first/last bytes before anything else; stale or cloud-only files otherwise reach ffmpeg and surface a cryptic read error.

- Fast export maps the converter's zero-based frame times back to the recording's own timestamps before drawing edits; tracks and the preview use source times, so files whose picture starts after zero would otherwise show replacements late.

- Save checks the detected spot against the frame held at detection time (still screens are one long frame), and a pinned edit starts at that frame and keeps the track's hidden points; otherwise replacements stay on over other apps and loading screens.
- Save shares lazy softened pixels per decoded frame, compiles recovery offsets once, tests motion predictions first and never repeats a full-column search; this reduces matching work without skipping frames or relaxing visibility thresholds.
- Picture tracking searches both axes and clipped frame edges using strict visible-pixel scores with contrast evidence; render the full original area before canvas clipping and end picture fallback pins at the next decoded frame, so sideways motion never shrinks pictures or paints later screens.
- Graph curve edits (Edit.graph) reuse the text tracking/save path so the edited curve follows the whole video; never give them the picture-area strict single-frame pin. Erase only the recorded curve pixels (inpaint, labels/grid survive) and redraw the smooth edited curve in the sampled colour/thickness in the shared preview/save/export draw path. The picture-area UI was removed at the owner request; old in-memory picture edits still render.
