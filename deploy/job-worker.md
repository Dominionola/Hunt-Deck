# Job-ingestion worker — deployment checklist

## Why this exists
Production ingestion was enqueue-only and never processed: Cloudflare cron
(`0 6 * * 1,3,5`, `wrangler.jsonc` → `worker.ts`) POSTs to
`/api/jobs/ingestion/cron`, which enqueues to BullMQ — but no `REDIS_URL`
secret was set on the Worker (health: `redis: offline`), and the BullMQ
consumer (`scripts/job-ingestion-worker.ts`) cannot run on Cloudflare
Workers. This deploys that consumer on Fly.io against the same Postgres.

## Redis: self-hosted in the Fly app (no Upstash account needed)
`fly.toml` defines a `redis` process group (`scripts/start-redis.sh`,
AOF `everysec` + `noeviction` on the `redis_data` volume at `/data`) and a
TCP service on port 6379 with the `tls` handler — Fly terminates TLS at its
edge with the managed `huntdeck-job-worker.fly.dev` cert, then forwards
plaintext inside the private network. Password auth via `REDIS_PASSWORD`
secret (shared by both process groups).

Endpoints (same password, both set as secrets — never commit them):
- Worker process: `redis://:<REDIS_PASSWORD>@redis.process.huntdeck-job-worker.internal:6379`
- Cloudflare Worker: `rediss://:<REDIS_PASSWORD>@huntdeck-job-worker.fly.dev:6379`

To rotate: generate a new password, `fly secrets set REDIS_PASSWORD=… REDIS_URL=<internal>`
and `npx wrangler secret put REDIS_URL` (public URL), then `fly deploy`.

## 1. One-time setup (done 2026-12-25)
```sh
fly apps create huntdeck-job-worker
fly volumes create redis_data -a huntdeck-job-worker -r iad -s 1 -y
fly secrets set DATABASE_URL='...' DIRECT_URL='...' \
  CLOUDFLARE_ACCOUNT_ID='...' CLOUDFLARE_AI_API_TOKEN='...' \
  REDIS_PASSWORD='...' REDIS_URL='redis://:…@redis.process.huntdeck-job-worker.internal:6379'
npx wrangler secret put REDIS_URL --name hunt-deck   # rediss://…fly.dev URL
```
`JOB_SOURCE_SCHEDULER_ENABLED` stays `0` until step 3 passes.

## 2. Deploy
```sh
fly deploy
fly logs        # redis: "Ready to accept connections"; worker: no "could not start"
curl -i https://huntdeck.app/api/health   # expect redis: connected
```

## 3. Prove ingestion end-to-end before enabling schedules
1. As admin, run one live import per platform in `/dashboard/admin/sources`
   (Greenhouse, Lever, Ashby, Workday, Getro, Consider).
2. Confirm `scripts/check-jobs.ts` count rises and re-runs dedupe (no dupes).
   (Local `worker:health` checks your local Redis, not Fly's — use `fly logs`.)
3. Only then consider `JOB_SOURCE_SCHEDULER_ENABLED=1` in `fly.toml`;
   the Cloudflare cron in `wrangler.jsonc` already enqueues Mon/Wed/Fri 06:00 UTC.

## Rollback
`fly apps destroy huntdeck-job-worker` and remove the Worker `REDIS_URL`
secret (`npx wrangler secret delete REDIS_URL --name hunt-deck`).
The `redis_data` volume is destroyed with the app — export first if queue
state matters.
