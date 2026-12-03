import { Prisma } from "@prisma/client";
import { db, runWithDbSession } from "@/lib/db";
import type { JobQueryInput } from "@/lib/validations/job";
import { CLOUDFLARE_BGE_M3_MODEL, CLOUDFLARE_BGE_M3_VERSION } from "@/services/ai/cloudflareEmbeddingService";
import { getRoleTitleCatalog } from "@/services/matching/roleTitleIndex";
import { visibleSourcePredicate } from "./sourceVisibility";
import { buildRegionSqlClause } from "./regionFilter";
import { expandLocationSearchTerms, isGlobalRemoteLocationTag } from "./locationFilter";
import { extractCompanyOneLiner, formatCleanLocation } from "./jobPresentationCleaner";
import { extractTechStack, resolveStackSearchTerms } from "./techStackExtractor";

export async function getPersonalizedJobs(userId: string, query: JobQueryInput) {
  return runWithDbSession(async () => {
  const model = process.env.CLOUDFLARE_EMBEDDING_MODEL || CLOUDFLARE_BGE_M3_MODEL;
  const version = process.env.CLOUDFLARE_EMBEDDING_VERSION || CLOUDFLARE_BGE_M3_VERSION;
  const resume = await db.resume.findFirst({ where: { userId, isPrimary: true },
    select: { id: true, embeddingModel: true, embeddingVersion: true } });
  const empty = { items: [], pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 0 } };
  if (!resume) return { ...empty, personalization: "no_resume" as const };
  if (resume.embeddingModel !== model || resume.embeddingVersion !== version) return { ...empty, personalization: "incompatible_resume" as const };
  const vector = await db.$queryRaw<{ present: boolean }[]>`SELECT "embedding1024" IS NOT NULL AS present FROM resumes WHERE id = ${resume.id} AND "userId" = ${userId}`;
  if (!vector[0]?.present) return { ...empty, personalization: "incompatible_resume" as const };
  const profile = await db.profile.findUnique({ where: { userId }, select: {
    targetTitles: true, preferredLocations: true, remotePreference: true, minSalary: true,
  } });
  const clauses = [Prisma.sql`r.id = ${resume.id} AND r."userId" = ${userId} AND r."isPrimary" = true`,
    Prisma.sql`r."embedding1024" IS NOT NULL AND j."embedding1024" IS NOT NULL`,
    Prisma.sql`r."embeddingModel" = ${model} AND r."embeddingVersion" = ${version}`,
    Prisma.sql`j."embeddingModel" = r."embeddingModel" AND j."embeddingVersion" = r."embeddingVersion"`];
  if (process.env.JOB_SOURCE_CLOSURE_ENABLED === "1") clauses.push(visibleSourcePredicate);
  const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");
  if (query.search) clauses.push(Prisma.sql`(j.title ILIKE ${`%${escapeLike(query.search)}%`} OR j.company ILIKE ${`%${escapeLike(query.search)}%`})`);
  if (query.titles?.length) {
    const titleCatalog = await getRoleTitleCatalog();
    const selectedExpanded = [...new Set([...query.titles, ...titleCatalog.expandTitles(query.titles)])];
    clauses.push(Prisma.sql`(${Prisma.join(selectedExpanded.map((t) => Prisma.sql`j.title ILIKE ${`%${escapeLike(t)}%`}`), " OR ")})`);
  }
  const regionClause = buildRegionSqlClause(query.regionScope);
  if (regionClause) clauses.push(regionClause);
  if (query.stack?.length) {
    const terms = resolveStackSearchTerms(query.stack);
    clauses.push(Prisma.sql`(${Prisma.join(terms.map((term) => Prisma.sql`(j.title ILIKE ${`%${escapeLike(term)}%`} OR j.description ILIKE ${`%${escapeLike(term)}%`})`), " OR ")})`);
  }
  // Preferred titles guide ranking, leaving room for adjacent, semantically relevant roles.
  const targetTitles = profile?.targetTitles ?? [];
  const titles = targetTitles.length ? (await getRoleTitleCatalog()).expandTitles(targetTitles) : [];
  const targetMatch = titles.length ? Prisma.sql`(${Prisma.join(titles.map((title) => Prisma.sql`j.title ILIKE ${`%${escapeLike(title)}%`}`), " OR ")})` : Prisma.sql`false`;
  const arrangement = query.remoteType ?? profile?.remotePreference;
  if (arrangement && arrangement !== "ANY") clauses.push(Prisma.sql`j."remoteType" = ${arrangement}::"RemotePreference"`);
  if (query.platform) clauses.push(Prisma.sql`j."atsPlatform" = ${query.platform}::"AtsPlatform"`);
  const minSalary = query.minSalary ?? profile?.minSalary;
  if (minSalary) clauses.push(Prisma.sql`j."salaryMin" >= ${minSalary}`);
  const explicitLocations = [...(query.locations ?? []), ...(query.location ? [query.location] : [])];
  if (explicitLocations.length > 0) {
    const terms = expandLocationSearchTerms(explicitLocations);
    const hasGlobalRemote = explicitLocations.some(isGlobalRemoteLocationTag);
    const locClauses = terms.map((term) => Prisma.sql`j.location ILIKE ${`%${escapeLike(term)}%`}`);
    if (hasGlobalRemote) locClauses.push(Prisma.sql`j."remoteType" = 'REMOTE_ONLY'`);
    clauses.push(Prisma.sql`(${Prisma.join(locClauses, " OR ")})`);
  } else if (profile?.preferredLocations.length) {
    const terms = expandLocationSearchTerms(profile.preferredLocations);
    clauses.push(Prisma.sql`(${Prisma.join(terms.map((loc) => Prisma.sql`j.location ILIKE ${`%${escapeLike(loc)}%`}`), " OR ")})`);
  }
  if (query.excludedKeywords?.length) {
    for (const kw of query.excludedKeywords) {
      const pattern = `%${escapeLike(kw)}%`;
      clauses.push(Prisma.sql`NOT (j.title ILIKE ${pattern} OR j.company ILIKE ${pattern} OR j.description ILIKE ${pattern})`);
    }
  }
  if (query.jobType === "INTERNSHIP") {
    clauses.push(Prisma.sql`j.title ~* '\y(intern|internship)\y'`);
  } else if (query.jobType === "CONTRACT") {
    clauses.push(Prisma.sql`(j.title ~* '\y(contract|freelance|part[- ]time)\y' OR j.description ~* '\y(contract|freelance)\y')`);
  } else if (query.jobType === "FULL_TIME") {
    clauses.push(Prisma.sql`j.title !~* '\y(intern|internship|contract|freelance)\y'`);
  }
  if (query.experience === "ENTRY") {
    clauses.push(Prisma.sql`j.title !~* '\y(senior|staff|principal|lead|director|vp|manager)\y'`);
  } else if (query.experience === "SENIOR") {
    clauses.push(Prisma.sql`j.title ~* '\y(senior|staff|principal|lead|architect)\y'`);
  }
  if (query.visaOnly) {
    clauses.push(Prisma.sql`j.description ~* '\y(visa|sponsor|sponsorship|relocation)\y'`);
  }
  const candidates = Prisma.sql`SELECT j.id, j.title, j.company, j.description, j.location, j."remoteType", j."atsPlatform", j."applicationUrl", j."postedAt", j."salaryMin", j."salaryMax",
    ${targetMatch} AS "matchesTargetRole",
    CASE WHEN j."embeddingModel" = r."embeddingModel" AND j."embeddingVersion" = r."embeddingVersion"
      AND r."embeddingModel" = ${model} AND r."embeddingVersion" = ${version}
      THEN (1 - (j."embedding1024" <=> r."embedding1024")) * 100 ELSE NULL END AS "semanticSimilarity"
    FROM job_postings j CROSS JOIN resumes r WHERE ${Prisma.join(clauses, " AND ")}`;
  // Excludes undefined cosine distance (zero vectors), NaN, or numerical junk.
  const ranked = Prisma.sql`WITH ranked AS (${candidates}) SELECT * FROM ranked WHERE "semanticSimilarity" BETWEEN ${query.minSimilarity ?? -100} AND 100`;
  const orderByClause =
    query.sort === "recent"
      ? Prisma.sql`ORDER BY "postedAt" DESC, "semanticSimilarity" DESC, id ASC`
      : Prisma.sql`ORDER BY ("semanticSimilarity" + CASE WHEN "matchesTargetRole" THEN 5 ELSE 0 END) DESC, "semanticSimilarity" DESC, "postedAt" DESC, id ASC`;

  const [items, counts] = await Promise.all([
    db.$queryRaw<Array<{ id: string; title: string; company: string; description: string; location: string | null; remoteType: string; atsPlatform: string;
      applicationUrl: string; postedAt: Date; salaryMin: number | null; salaryMax: number | null; semanticSimilarity: number; matchesTargetRole: boolean }>>`
      ${ranked} ${orderByClause} LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}`,
    db.$queryRaw<{ count: number }[]>`SELECT count(*)::int AS count FROM (${ranked}) result`,
  ]);
  const total = counts[0]?.count ?? 0;
  return { personalization: "ready" as const, items: items.map(({ description, ...job }) => ({
      ...job,
      location: formatCleanLocation(job.location) ?? job.location,
      companySummary: extractCompanyOneLiner(job.company, description),
      semanticSimilarity: Math.round(job.semanticSimilarity * 10) / 10,
      techStack: extractTechStack(job.title, description),
    })),
    pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
  });
}
