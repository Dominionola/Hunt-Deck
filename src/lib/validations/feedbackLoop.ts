import { z } from "zod";

const countSchema = z.number().int().min(0).max(1_000_000_000);

const metadataSchema = z
  .record(
    z.string().min(1).max(64),
    z.union([z.string().max(500), z.number().finite(), z.boolean(), z.null()]),
  )
  .refine((value) => Object.keys(value).length <= 20, "Metadata supports at most 20 keys.")
  .optional();

/**
 * Signed-in event payload. The signed-in ID is never taken from this body —
 * the route fills it from the verified Supabase Auth session.
 */
export const feedbackLoopEventSchema = z
  .object({
    eventId: z.string().trim().min(8).max(128).regex(/^[A-Za-z0-9:_-]+$/),
    step: z.string().trim().min(1).max(64).regex(/^[a-z0-9_]+$/),
    attemptId: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9:_-]+$/),
    kind: z.enum(["CLICK", "ERROR", "CANCEL", "START", "FINISH"]),
    occurredAt: z.string().datetime({ offset: true }),
    appVersion: z.string().trim().min(1).max(64).optional(),
    success: z.boolean().optional(),
    expectedCount: countSchema.optional(),
    actualCount: countSchema.optional(),
    subjectId: z.string().trim().min(1).max(128).optional(),
    metadata: metadataSchema,
  })
  .strict();

export type FeedbackLoopEventPayload = z.infer<typeof feedbackLoopEventSchema>;

export const feedbackLoopCasePatchSchema = z
  .object({
    action: z.enum(["advance", "close"]),
    reason: z.string().trim().min(3).max(500).optional(),
    note: z.string().trim().max(2000).optional(),
    correctionText: z.string().trim().min(1).max(5000).optional(),
    fixProposalRef: z.string().trim().min(1).max(500).optional(),
    releaseVersion: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

export type FeedbackLoopCasePatch = z.infer<typeof feedbackLoopCasePatchSchema>;
