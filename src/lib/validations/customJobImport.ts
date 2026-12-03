import { z } from "zod";

export const externalJobPreviewSchema = z.object({
  action: z.literal("preview"),
  url: z.string().trim().url("Enter a valid http:// or https:// job URL.").max(2048),
});

export const customJobImportSchema = z.object({
  action: z.literal("import"),
  url: z
    .string()
    .trim()
    .url("Enter a valid http:// or https:// job URL.")
    .max(2048)
    .optional()
    .or(z.literal("")),
  title: z.string().trim().min(2, "Job title must be at least 2 characters.").max(180),
  company: z.string().trim().min(1, "Company name is required.").max(140),
  location: z.string().trim().max(140).optional().or(z.literal("")),
  remoteType: z.enum(["ANY", "REMOTE_ONLY", "HYBRID", "ONSITE"]).default("ANY"),
  description: z
    .string()
    .trim()
    .min(30, "Paste at least 30 characters of the job description.")
    .max(25000),
});

export const importJobRequestSchema = z.discriminatedUnion("action", [
  externalJobPreviewSchema,
  customJobImportSchema,
]);

export type ExternalJobPreviewInput = z.infer<typeof externalJobPreviewSchema>;
export type CustomJobImportInput = z.infer<typeof customJobImportSchema>;
