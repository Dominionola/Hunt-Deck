import { z } from "zod";

const trimmedTag = z.string().trim().min(1).max(120);

const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(50)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "Invalid timezone.")
  .default("UTC");

export const profilePreferencesSchema = z
  .object({
    remotePreference: z.enum(["REMOTE_ONLY", "HYBRID", "ONSITE", "ANY"]),
    preferredLocations: z
      .array(trimmedTag)
      .max(10)
      .transform((items) => [...new Set(items)]),
    targetTitles: z
      .array(trimmedTag)
      .max(10)
      .transform((items) => [...new Set(items)]),
    minSalary: z.number().int().min(0).max(2_000_000).nullable(),
    // Notification preferences
    emailDigestEnabled: z.boolean().default(true),
    emailDigestDay: z.number().int().min(0).max(6).default(1), // 0=Sunday, 1=Monday
    emailDigestHour: z.number().int().min(0).max(23).default(9), // UTC hour
    emailDigestTimezone: timezoneSchema,
  })
  .strict();

export type ProfilePreferencesInput = z.infer<typeof profilePreferencesSchema>;
