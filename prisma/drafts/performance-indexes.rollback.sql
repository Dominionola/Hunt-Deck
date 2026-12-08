-- Rollback SQL for prisma/drafts/performance-indexes.sql

DROP INDEX IF EXISTS idx_job_postings_embedding1024_hnsw;
DROP INDEX IF EXISTS idx_applications_user_updated;
DROP INDEX IF EXISTS idx_job_postings_remote_posted;
DROP INDEX IF EXISTS idx_job_postings_posted_at;
DROP INDEX IF EXISTS idx_resumes_user_primary;
