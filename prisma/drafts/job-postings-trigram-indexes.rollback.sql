-- Reverses job-postings-trigram-indexes.sql.
-- pg_trgm is left installed: other objects or queries may depend on it.
DROP INDEX IF EXISTS "job_postings_title_trgm_idx";
DROP INDEX IF EXISTS "job_postings_company_trgm_idx";
DROP INDEX IF EXISTS "job_postings_location_trgm_idx";
