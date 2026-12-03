-- APPLIED to Supabase on 2026-12-03 (authorized by the user; run via DIRECT_URL
-- before deploying the search-speed change). Supports the ILIKE '%term%' filters
-- used by /api/jobs, /api/jobs/matches and /api/jobs/global-search on
-- job_postings(title, company, location). Idempotent (IF NOT EXISTS); index
-- builds take a table lock, so schedule a quiet window on a large table.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "job_postings_title_trgm_idx"
  ON "job_postings" USING GIN ("title" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "job_postings_company_trgm_idx"
  ON "job_postings" USING GIN ("company" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "job_postings_location_trgm_idx"
  ON "job_postings" USING GIN ("location" gin_trgm_ops);
