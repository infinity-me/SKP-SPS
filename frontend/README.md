This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load Geist.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

## Deploy on Cloudflare Workers (`skpsps.in`)

SKP School OS 2.0 deploys the unified web app to **Cloudflare Workers** using `vinext` and the `cf` CLI (`cloudflare.config.ts`) — see [ADR 0001](../docs/decisions/0001-cloudflare-over-vercel.md) and [docs/plan/18-DEPLOYMENT.md](../docs/plan/18-DEPLOYMENT.md).

Do not deploy directly to `skpsps.in` until DNS records (including `MX`/`SPF`/`DKIM`/`DMARC`) are snapshotted, staging verification passes, and the school owner approves cutover.
