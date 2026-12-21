# Live DNS Snapshot — `skpsps.in` (2026-12-20)

Captured **read-only** via public DNS before adding `skpsps.in` to Cloudflare or changing nameservers at GoDaddy.
**Do NOT alter GoDaddy nameservers until every mail and verification record below is recreated identically in Cloudflare and verified.**

- **Current Authoritative Registrar / DNS:** GoDaddy (`ns73.domaincontrol.com`, `ns74.domaincontrol.com`)
- **Cloudflare Account Ready:** `Mauryaman2005@gmail.com's Account` (`983f1497bd9c7601f70d9dc6342027c2`), Workers subdomain `mauryaman2005.workers.dev`
- **Cloudflare Zone Status:** **CREATED (pending)** — Zone ID `d548e117b511dbfcedb6168db74a8063`, assigned Cloudflare nameservers **`cheryl.ns.cloudflare.com`** and **`houston.ns.cloudflare.com`**. All 6 Google Workspace mail & verification records below are **pre-staged** in Cloudflare (DNS-only); GoDaddy NS (`ns73/ns74.domaincontrol.com`) has NOT been changed yet.
- **Existing Unrelated Cloudflare Workers (DO NOT MODIFY):** `businnexx` (`businnex.in`), `businnex-api-gateway` (`api.businnex.in`)

### Pre-Staged Cloudflare DNS Record IDs (Zone `d548e117b511dbfcedb6168db74a8063`)
- `MX` `skpsps.in` (`smtp.google.com`, priority `1`): `f8ab197c7abb80dec22ddf49dedd7879`
- `TXT` `skpsps.in` (SPF): `c880a3785be6a40d2d12c9070023f7d4`
- `TXT` `dc-bdaca08905._spfm.skpsps.in` (Google Workspace SPF include): `f9da7d8e86574cd29505af3670476eff`
- `TXT` `google._domainkey.skpsps.in` (DKIM): `8a16e075e368fa90bf086b283819545f`
- `TXT` `_dmarc.skpsps.in` (DMARC): `3116187f4eebe6d3cc071805850c084e`
- `TXT` `skpsps.in` (`google-site-verification`): `1bc8d08c009a5b18699548710c752090`

## Captured DNS Records (2026-12-20)

| Name | Type | Priority | Value | Purpose | Cutover Action |
| :--- | :---: | :---: | :--- | :--- | :--- |
| `skpsps.in` | `NS` | — | `ns73.domaincontrol.com` | GoDaddy DNS | Replaced at registrar ONLY at cutover |
| `skpsps.in` | `NS` | — | `ns74.domaincontrol.com` | GoDaddy DNS | Replaced at registrar ONLY at cutover |
| `skpsps.in` | `A` | — | `76.76.21.21` | Live Vercel `skp-sps` | Replace with Cloudflare Workers custom domain `skpsps.in` at cutover |
| `www.skpsps.in` | `CNAME` | — | `cname.vercel-dns.com` | Live Vercel `skp-sps` | Replace with Cloudflare Workers custom domain / redirect at cutover |
| `skpsps.in` | `MX` | `1` | `smtp.google.com` | **Google Workspace Email** | **Preserve identically (DNS-only)** |
| `skpsps.in` | `TXT` | — | `v=spf1 include:dc-bdaca08905._spfm.skpsps.in ~all` | **SPF** | **Preserve identically** (or verify `_spfm` include is also copied!) |
| `dc-bdaca08905._spfm.skpsps.in` | `TXT` | — | `v=spf1 include:_spf.google.com ~all` | **SPF Include (Google Workspace)** | **Preserve identically** (note: simplifying to `include:_spf.google.com ~all` works too, verify before changing) |
| `google._domainkey.skpsps.in` | `TXT` | — | `v=DKIM1;k=rsa;p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAyHok3rIdV8j1PZGpt5xPioErzDjAB5Fnwf7zxSx+VYvypiuNPrTF1m85Z2/KyfUCV+wukvxW8dHsNjcL/32YpaP7DOiKD7Z5kvsyA4YYKq6LsKOV3pS8JGwDSkSAclj0koE8WNd7r8mbxkC/ykY99xfvdfBbrRgdsSf29Fh6vth4GwuT0g3D/obJcog9KkP9ObH9kXqVNt7JvUCe519+Lyb/PUCvDevAMuBzOM1fbVUZfj04H+L5UDKeolEnNlB/JQvcSRpVBh1FazVO1Q4wE6atiJOvF+EYhOetr2YkvqD1yVfiBnc6Zedfgu3IkXN8xmKX3Mx82ToR08R19e5YEQIDAQAB` | **Google Workspace DKIM** | **Preserve identically (exact full key, no line breaks)** |
| `_dmarc.skpsps.in` | `TXT` | — | `v=DMARC1; p=quarantine; adkim=r; aspf=r; rua=mailto:dmarc_rua@onsecureserver.net;` | **DMARC Policy** | **Preserve identically** |
| `skpsps.in` | `TXT` | — | `google-site-verification=4fBlKjDKJ92jdsw29jHgpbYWlBFtbBZQVnCbqDWHnAA` | **Google Search Console / Workspace verification** | **Preserve identically** |

## Pre-Cutover Double Check

Before changing nameservers at GoDaddy:
1. Export or screenshot the full GoDaddy DNS panel to catch any custom/obscure subdomains not checked here (e.g., selector-specific DKIM, verification TXT, `autodiscover`, etc.).
2. Add `skpsps.in` zone in Cloudflare (Free/Pro as approved), copy **every** record above, double-check `MX`, `SPF`, `DKIM`, `DMARC`, and `google-site-verification` are **DNS-only** (grey cloud where applicable).
3. Test the Cloudflare Workers staging deployment first on `*.mauryaman2005.workers.dev` with staging Supabase before attaching `skpsps.in`.
4. Only after staging acceptance + owner approval: update nameservers at GoDaddy to Cloudflare's assigned nameservers, attach `skpsps.in` (and `www.skpsps.in`) to the production Worker, verify HTTPS & Google Workspace mail round-trip, and only after the retention window retire Vercel `skp-sps` & `skpsps`.
