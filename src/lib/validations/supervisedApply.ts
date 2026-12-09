import { z } from "zod";

export const supervisedApplyRequestSchema = z.object({
  applicationId: z.string().min(1).max(120).optional(),
  applicationUrl: z
    .string()
    .trim()
    .url("Valid http:// or https:// application URL required.")
    .max(2048),
  company: z.string().trim().min(1).max(200),
  role: z.string().trim().min(1).max(300),
});

export const supervisedApplyReportSchema = z.object({
  status: z.enum(["READY_FOR_REVIEW", "SUBMITTED", "NEEDS_INPUT", "FAILED"]),
  mode: z.enum(["tinyfish", "preflight_audit"]).optional(),
  qualityGatePassed: z.boolean().optional(),
  fieldsFilled: z.array(z.string().max(120)).max(50),
  unansweredQuestions: z.array(z.string().max(300)).max(30),
  verificationRequired: z.boolean(),
  summary: z.string().max(1000),
  portalUrl: z.string().max(2048),
  ranAt: z.string().datetime(),
});

export type SupervisedApplyRequest = z.infer<typeof supervisedApplyRequestSchema>;
export type SupervisedApplyReport = z.infer<typeof supervisedApplyReportSchema>;
