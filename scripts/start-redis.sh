#!/bin/sh
# Redis for the Fly job-worker app (see fly.toml [processes] redis).
# AOF persistence on the /data volume; noeviction so BullMQ jobs are never
# silently dropped under memory pressure (matches .env.example guidance).
set -eu
mkdir -p /data
exec redis-server \
  --port 6379 \
  --bind 0.0.0.0 :: \
  --protected-mode yes \
  --requirepass "$REDIS_PASSWORD" \
  --appendonly yes \
  --appendfsync everysec \
  --dir /data \
  --maxmemory-policy noeviction \
  --save ""
