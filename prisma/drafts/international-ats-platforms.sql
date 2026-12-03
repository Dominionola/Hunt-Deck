-- APPLIED to Supabase on 2026-12-03 (authorized by the user; run in order via
-- DIRECT_URL before deploying the code that reads/writes these enum values).
-- Adds the international ATS platforms wired into ingestionSourceSchema and
-- job_source_schedules. Must run before job-source-schedules.sql, which stores
-- platform as this enum type. Idempotent (IF NOT EXISTS).
ALTER TYPE "AtsPlatform" ADD VALUE IF NOT EXISTS 'WORKABLE';
ALTER TYPE "AtsPlatform" ADD VALUE IF NOT EXISTS 'SMARTRECRUITERS';
ALTER TYPE "AtsPlatform" ADD VALUE IF NOT EXISTS 'RECRUITEE';
