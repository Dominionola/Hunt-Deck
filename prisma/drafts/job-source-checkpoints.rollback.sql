-- DESTRUCTIVE to source-run history and checkpoints. Before using, quiesce all
-- workers and create/verify a restorable backup of all four source tables.
-- This does not drop job_postings, applications, resumes, or vector columns.
-- Draft only: rehearse recovery in isolation before applying to any target.
DROP TABLE "job_source_observations";
DROP TABLE "job_source_records";
DROP TABLE "job_source_runs";
DROP TABLE "job_sources";
