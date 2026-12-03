-- Destructive to these job records: only execute after preserving or draining them.
DROP TABLE cloudflare_job_ingestion_outbox;
DROP TABLE cloudflare_job_ingestion_jobs;
