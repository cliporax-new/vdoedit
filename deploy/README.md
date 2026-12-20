# VPS deployment

The website uses the same source as Lovable, but Nitro's `NITRO_PRESET=node-server`
build target runs it on Node in Docker. The Lovable target remains unchanged.

Create `/etc/daniel-studio/website.env` on the server only with the existing AI and
Cloud environment variables. Never include `VPS_PASSWORD`, repository metadata,
dependencies, or private credentials in the uploaded source archive.
Browser-visible Cloud settings must be provided in the build's `.env` (only the
publishable `VITE_*` values).

Create `/etc/daniel-studio/Caddyfile` with the confirmed domain and
`reverse_proxy website:3000`. Point that domain's A record at the VPS before
starting Caddy. For temporary IP-only access use `:80` instead of a domain.
IP-only HTTP is not a secure browser context: WebCodecs, PWA installation and
mobile sharing require HTTPS and must be verified after adding the domain.
Run `docker compose -f deploy/compose.yaml up -d --build website proxy`.

The optional `telegram` profile must not be started or configured until its HTTPS
origin and credentials are ready. Registering its webhook switches the active bot
away from the previous hosting. The native bot uses local OCR rather than the
website's AI detector; see its own deployment guide for processing limits.

Existing AI and Cloud dependencies are retained in this deployment; independent
AI keys and a separate data backend require a further migration.

## OxaPay wallet payments

Merchant dashboard URLs:
- Callback: `https://screenrecordingeditor.site/api/public/oxapay/callback`
- Return: `https://screenrecordingeditor.site/wallet?payment=returned`

The VPS keeps the existing private Cloud wallet backend. Set
`OXAPAY_BACKEND_ORIGIN` to the project's stable deployed Cloud origin in the
server-only environment file. The relay forwards the untouched callback body
and HMAC; the Cloud handler verifies SHA-512 HMAC with the merchant key, checks
the invoice directly with OxaPay and credits via a service-role-only atomic RPC.
Public invoice requests revalidate the bearer session before creating orders.

Store `OXAPAY_MERCHANT_API_KEY` securely in Cloud. Raw merchant credentials are
needed to verify OxaPay's HMAC, not just to call its API. Do not copy or request
a Cloud service-role key on the VPS. Deploy these endpoints on Cloud before
activating payments. Without merchant activation the callback returns an error
for processing requests and Add funds stays disabled; never acknowledge an
unprocessed payment. Browser return parameters never credit wallets or prove
payment. The generated invoice return URL includes an owner-scoped order ID.

Cloud uses `OXAPAY_PROVIDER_ORIGIN=https://screenrecordingeditor.site` to connect
to OxaPay through the dedicated VPS rather than rate-limited shared egress.
The VPS keeps the merchant key in `/etc/daniel-studio/website.env`, never in
source, and does not set `OXAPAY_PROVIDER_ORIGIN`. Its provider endpoint checks
the merchant credential and permits only fixed-destination invoice creation
and invoice-status reads. Cloud still owns orders, verification and wallet credit.