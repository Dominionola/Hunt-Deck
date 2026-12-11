import { z } from "zod";
import { isSafePublicHttpUrl } from "@/services/jobs/externalJobExtractor";

const TRACKING_QUERY_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "gclid",
  "fbclid",
]);

/**
 * Validates and normalizes a public HTTPS company/university career page URL.
 * Rejects non-HTTPS schemes, credentials, localhost, and private IP literals.
 */
export const careerPageUrlSchema = z
  .string()
  .trim()
  .min(12)
  .max(300)
  .transform((raw, ctx) => {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter a valid career page URL." });
      return z.NEVER;
    }

    if (parsed.protocol !== "https:") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Career page URLs must use HTTPS.",
      });
      return z.NEVER;
    }

    if (!isSafePublicHttpUrl(parsed.toString())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Private, local, or credentialed URLs are not allowed.",
      });
      return z.NEVER;
    }

    parsed.hash = "";
    for (const key of [...parsed.searchParams.keys()]) {
      if (TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
      }
    }

    return parsed.toString();
  });

export const careerPageIngestionRequestSchema = z
  .object({
    url: careerPageUrlSchema,
    companyName: z.string().trim().min(2).max(140).optional(),
    defaultLocation: z.string().trim().min(2).max(120).optional(),
    maxJobs: z.number().int().min(1).max(50).default(30),
    followDetailPages: z.boolean().default(true),
    mode: z.enum(["sync", "queue"]).default("sync"),
  })
  .strict();

export const careerPageIngestionJobSchema = z
  .object({
    userId: z.string().min(1).max(100),
    url: careerPageUrlSchema,
    companyName: z.string().trim().min(2).max(140).optional(),
    defaultLocation: z.string().trim().min(2).max(120).optional(),
    maxJobs: z.number().int().min(1).max(50).default(30),
    followDetailPages: z.boolean().default(true),
    scheduleId: z.string().uuid().optional(),
  })
  .strict();

export const careerPageScheduleSchema = z
  .object({
    url: careerPageUrlSchema,
    intervalHours: z.number().int().min(24).max(168).default(24),
    termsReviewed: z.literal(true),
  })
  .strict();

export const aiExtractedCareerRoleSchema = z.object({
  title: z.string().trim().min(2).max(180),
  department: z.string().trim().max(120).optional().default(""),
  location: z.string().trim().max(120).optional().default(""),
  remoteType: z.enum(["REMOTE_ONLY", "HYBRID", "ONSITE", "ANY"]).default("ANY"),
  summary: z.string().trim().min(10).max(4000),
  responsibilities: z.array(z.string().trim().min(2).max(500)).max(20).optional().default([]),
  requirements: z.array(z.string().trim().min(2).max(500)).max(20).optional().default([]),
  applyUrl: z.string().trim().max(400).optional().default(""),
  externalId: z.string().trim().max(100).optional().default(""),
});

export const aiExtractedCareerPageSchema = z.object({
  companyName: z.string().trim().max(140).optional().default(""),
  defaultLocation: z.string().trim().max(120).optional().default(""),
  jobs: z.array(aiExtractedCareerRoleSchema).max(50),
});

export type CareerPageIngestionRequest = z.infer<typeof careerPageIngestionRequestSchema>;
export type CareerPageIngestionJob = z.infer<typeof careerPageIngestionJobSchema>;
export type CareerPageScheduleInput = z.infer<typeof careerPageScheduleSchema>;
export type AiExtractedCareerPage = z.infer<typeof aiExtractedCareerPageSchema>;
