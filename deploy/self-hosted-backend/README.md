# Self-hosted backend (VPS)

Live since 2026-12-28 after the old Lovable Cloud backend went down (HTTP 530).
Three containers only: `sre-db` (supabase/postgres), `sre-auth` (GoTrue), `sre-rest` (PostgREST),
on `deploy_default` + internal `sre_internal` networks, data in `/opt/sre-backend/data/db`.
Caddy routes `screenrecordingeditor.site/auth/v1/*` -> sre-auth:9999 and `/rest/v1/*` -> sre-rest:3000.
Frontend env: `SUPABASE_URL=https://screenrecordingeditor.site`, publishable/service keys in
`/etc/daniel-studio/website.env` (600, never committed); build args `VITE_SUPABASE_URL` /
`VITE_SUPABASE_PUBLISHABLE_KEY` bake the public values into the bundle.
Secrets live only in `/opt/sre-backend/backend.env` (600). Role passwords
(supabase_auth_admin, authenticator) must be set to POSTGRES_PASSWORD via supabase_admin after first boot.
Schema/RPCs: `schema.sql` in this folder. Signup auto-creates wallet ($0) + role;
`admin@gmail.com` gets the admin role. AI detection still uses the Lovable AI gateway
server-side via `LOVABLE_API_KEY` in website.env.
