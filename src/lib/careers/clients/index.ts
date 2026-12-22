/**
 * Careers API Clients - unified exports for reverse-api-engineer generated clients.
 * 
 * These clients wrap public ATS APIs (Greenhouse, Lever, Apple Jobs) and provide
 * typed interfaces for job ingestion pipelines.
 */

export * from "./CareersClient";
export * from "./AppleJobsClient";

// Re-export for convenience
export { careersClient } from "./CareersClient";
export { appleJobsClient } from "./AppleJobsClient";