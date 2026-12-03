-- APPLIED to Supabase on 2026-12-03 (authorized by the user; run via DIRECT_URL
-- after international-ats-platforms.sql). Verified present with RLS enabled and
-- REVOKE from PUBLIC/anon/authenticated. NOTE: not re-runnable as-is — there is
-- no IF NOT EXISTS; guard with to_regclass/pg_indexes before re-applying.
CREATE TABLE "job_source_schedules" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "platform" "AtsPlatform" NOT NULL,
  "board" TEXT NOT NULL,
  "approvedBy" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "nextRunAt" TIMESTAMPTZ(6) NOT NULL CHECK ("nextRunAt" = date_trunc('milliseconds', "nextRunAt")),
  "intervalHours" INTEGER NOT NULL DEFAULT 24 CHECK ("intervalHours" BETWEEN 24 AND 168),
  "reviewedAt" TIMESTAMPTZ(6) NOT NULL,
  UNIQUE ("platform", "board")
);
CREATE INDEX "job_source_schedules_enabled_nextRunAt_idx" ON "job_source_schedules" ("enabled", "nextRunAt");
ALTER TABLE "job_source_schedules" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "job_source_schedules" FROM PUBLIC, anon, authenticated;
