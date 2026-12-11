import { db } from "@/lib/db";
import type { CompleteOnboardingInput } from "@/lib/validations/onboarding";
import { resumeParsedDataSchema } from "@/lib/validations/resume";

export class OnboardingResumeUnavailable extends Error {}

export async function persistOnboarding(
  user: { id: string; name: string | null; email: string },
  { importData, skillsData, targetsData }: CompleteOnboardingInput,
  database: Pick<typeof db, "$transaction"> = db,
) {
  return database.$transaction(async (tx) => {
    // Use the worker's owner lock so completion and concurrent imports cannot create two primaries.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${user.id}, 0))`;
    const existing = importData.isScratchMode
      ? await tx.resume.findFirst({ where: { userId: user.id, originalFileUrl: "scratch" } })
      : await tx.resume.findFirst({ where: { id: importData.resumeFileId, userId: user.id } });
    if (!importData.isScratchMode && !existing) throw new OnboardingResumeUnavailable();

    const source = existing ? resumeParsedDataSchema.parse(existing.parsedData) : resumeParsedDataSchema.parse({
      fullName: user.name || "", email: user.email,
    });
    const parsedData = {
      ...source,
      skills: skillsData.skills.filter((skill) => skill.isVerified).map((skill) => skill.name),
      targetSeniority: targetsData.seniorityLevel,
      ...(importData.linkedinUrl ? { linkedinUrl: importData.linkedinUrl } : {}),
    };
    await tx.resume.updateMany({ where: { userId: user.id, isPrimary: true }, data: { isPrimary: false } });
    const resume = existing
      ? await tx.resume.update({ where: { id: existing.id }, data: { parsedData, isPrimary: true } })
      : await tx.resume.create({ data: {
        userId: user.id, title: "Master Profile", originalFileUrl: "scratch", extractedText: "", parsedData, isPrimary: true,
      } });

    const profile = {
      targetTitles: targetsData.targetTitles,
      minSalary: targetsData.minSalary,
      preferredLocations: targetsData.preferredLocations,
      remotePreference: targetsData.workArrangement === "REMOTE" ? "REMOTE_ONLY" as const : targetsData.workArrangement,
    };
    await tx.profile.upsert({ where: { userId: user.id }, create: { userId: user.id, ...profile }, update: profile });
    return { resumeId: resume.id };
  });
}

/**
 * Generates and stores a 1024-dim resume embedding on onboarding completion when
 * the resume lacks a compatible vector (e.g. scratch mode or prior inline timeout).
 * Best-effort: swallows provider failures so onboarding save never blocks.
 */
export async function ensureOnboardingResumeEmbedding(
  userId: string,
  resumeId: string,
): Promise<boolean> {
  if (!process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || !process.env.CLOUDFLARE_AI_API_TOKEN?.trim()) {
    return false;
  }

  try {
    const {
      CLOUDFLARE_BGE_M3_MODEL,
      CLOUDFLARE_BGE_M3_VERSION,
      generateCandidateOrJobEmbedding,
    } = await import("@/services/ai/cloudflareEmbeddingService");

    const model = process.env.CLOUDFLARE_EMBEDDING_MODEL || CLOUDFLARE_BGE_M3_MODEL;
    const version = process.env.CLOUDFLARE_EMBEDDING_VERSION || CLOUDFLARE_BGE_M3_VERSION;

    const rows = await db.$queryRaw<
      Array<{
        extractedText: string;
        parsedData: unknown;
        embeddingModel: string | null;
        embeddingVersion: string | null;
        hasEmbedding: boolean;
      }>
    >`SELECT "extractedText", "parsedData", "embeddingModel", "embeddingVersion", "embedding1024" IS NOT NULL AS "hasEmbedding"
      FROM resumes WHERE id = ${resumeId} AND "userId" = ${userId} LIMIT 1`;

    const row = rows[0];
    if (!row) return false;
    if (row.hasEmbedding && row.embeddingModel === model && row.embeddingVersion === version) {
      return true;
    }

    let sourceText = row.extractedText?.trim() ?? "";
    if (!sourceText) {
      const parsed = resumeParsedDataSchema.safeParse(row.parsedData);
      const profile = await db.profile.findUnique({
        where: { userId },
        select: { targetTitles: true, preferredLocations: true, remotePreference: true },
      });
      const parts = [
        parsed.success && parsed.data.targetSeniority ? `Seniority: ${parsed.data.targetSeniority}` : "",
        profile?.targetTitles?.length ? `Target roles: ${profile.targetTitles.join(", ")}` : "",
        parsed.success && parsed.data.skills.length ? `Skills: ${parsed.data.skills.join(", ")}` : "",
        profile?.preferredLocations?.length ? `Locations: ${profile.preferredLocations.join(", ")}` : "",
        profile?.remotePreference ? `Arrangement: ${profile.remotePreference}` : "",
      ].filter(Boolean);
      sourceText = parts.join("\n").trim();
    }

    if (!sourceText) return false;

    const embedding = await generateCandidateOrJobEmbedding(sourceText);
    await db.$executeRaw`UPDATE "resumes"
      SET "embedding1024" = ${JSON.stringify(embedding.vector)}::vector,
        "embeddingModel" = ${embedding.model},
        "embeddingVersion" = ${embedding.version},
        "contentHash" = ${embedding.contentHash},
        "embeddedAt" = NOW()
      WHERE "id" = ${resumeId} AND "userId" = ${userId}`;
    return true;
  } catch {
    return false;
  }
}
