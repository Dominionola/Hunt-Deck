-- Draft only. Apply and roll back in an isolated rehearsal before any shared target.
CREATE TABLE cloudflare_resume_jobs (
  id text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{64}$'),
  owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  storage_key text NOT NULL,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'processing', 'completed', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts >= 1 AND max_attempts <= 10),
  progress integer NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  lease_token uuid,
  lease_until timestamptz,
  resume_id text,
  failure_code text,
  last_failure_code text,
  dead_lettered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((state = 'processing') = (lease_token IS NOT NULL AND lease_until IS NOT NULL)),
  CHECK ((state = 'completed') = (resume_id IS NOT NULL)),
  CHECK ((state = 'failed') = (failure_code IS NOT NULL))
);

ALTER TABLE cloudflare_resume_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE cloudflare_resume_jobs FROM PUBLIC;
CREATE INDEX cloudflare_resume_jobs_owner_idx ON cloudflare_resume_jobs (owner_id, created_at DESC);

CREATE TABLE cloudflare_resume_outbox (
  job_id text PRIMARY KEY REFERENCES cloudflare_resume_jobs(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  publish_attempts integer NOT NULL DEFAULT 0 CHECK (publish_attempts >= 0),
  last_error_code text,
  dead_lettered_at timestamptz,
  lease_token uuid,
  lease_until timestamptz,
  CHECK ((lease_token IS NULL) = (lease_until IS NULL))
);
ALTER TABLE cloudflare_resume_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE cloudflare_resume_outbox FROM PUBLIC;
CREATE INDEX cloudflare_resume_outbox_pending_idx ON cloudflare_resume_outbox (created_at) WHERE published_at IS NULL AND dead_lettered_at IS NULL;
