-- Forward SQL for HuntDeck hot-path B-tree and partial HNSW vector indexes.
-- Note: Plain CREATE INDEX IF NOT EXISTS can run inside a single script/transaction;
-- swap to CREATE INDEX CONCURRENTLY IF NOT EXISTS (outside transaction blocks) in production if table lock time matters.

CREATE INDEX IF NOT EXISTS idx_resumes_user_primary
  ON resumes ("userId", "isPrimary");

CREATE INDEX IF NOT EXISTS idx_job_postings_posted_at
  ON job_postings ("postedAt" DESC);

CREATE INDEX IF NOT EXISTS idx_job_postings_remote_posted
  ON job_postings ("remoteType", "postedAt" DESC);

CREATE INDEX IF NOT EXISTS idx_applications_user_updated
  ON applications ("userId", "updatedAt" DESC);

CREATE INDEX IF NOT EXISTS idx_job_postings_embedding1024_hnsw
  ON job_postings USING hnsw ("embedding1024" vector_cosine_ops)
  WITH (m = 16, ef_construction = 64)
  WHERE "embedding1024" IS NOT NULL;
