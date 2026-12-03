-- Destructive to these job records: only execute after preserving or draining them.
DROP TABLE cloudflare_resume_outbox;
DROP TABLE cloudflare_resume_jobs;
