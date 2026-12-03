import { z } from "zod";
import { detectDirectAtsFromUrl, formatCleanLocation } from "../jobPresentationCleaner";
import type { RawIngestedJob } from "./types";

export const jobspyItemSchema = z.object({
  title: z.string().trim().min(2).max(300),
  company: z.string().trim().min(1).max(200),
  description: z.string().trim().min(20).max(100000),
  location: z.string().trim().max(300).nullish(),
  isRemote: z.boolean().optional(),
  salaryMin: z.number().int().positive().nullish(),
  salaryMax: z.number().int().positive().nullish(),
  applicationUrl: z
    .string()
    .trim()
    .url()
    .refine((u) => /^https?:\/\//i.test(u), "HTTP/HTTPS URL required"),
  externalJobId: z.string().trim().max(200).nullish(),
  site: z.string().trim().max(60).optional(),
  postedAt: z.string().trim().nullish(),
});

export const jobspyBatchSchema = z.object({
  jobs: z.array(jobspyItemSchema).min(1).max(100),
});

export type JobSpyItemInput = z.infer<typeof jobspyItemSchema>;

/** Normalizes JobSpy scraped records into Hunt Deck RawIngestedJob items. */
export function normalizeJobSpyBatch(items: JobSpyItemInput[]): RawIngestedJob[] {
  return items.map((item) => {
    const location = formatCleanLocation(item.location) ?? item.location ?? undefined;
    const remoteType: RawIngestedJob["remoteType"] = item.isRemote
      ? "REMOTE_ONLY"
      : /\bremote\b/i.test(`${item.title} ${location ?? ""}`)
        ? "REMOTE_ONLY"
        : /\bhybrid\b/i.test(`${item.title} ${location ?? ""}`)
          ? "HYBRID"
          : "ANY";

    const parsedDate = item.postedAt ? new Date(item.postedAt) : undefined;
    const postedAt =
      parsedDate && Number.isFinite(parsedDate.getTime()) ? parsedDate : new Date();

    return {
      title: item.title,
      company: item.company,
      description: item.description,
      location,
      salaryMin: item.salaryMin ?? undefined,
      salaryMax: item.salaryMax ?? undefined,
      remoteType,
      atsPlatform: detectDirectAtsFromUrl(item.applicationUrl),
      applicationUrl: item.applicationUrl,
      externalJobId: item.externalJobId
        ? `jobspy:${item.site ?? "web"}:${item.externalJobId}`
        : undefined,
      postedAt,
    };
  });
}
