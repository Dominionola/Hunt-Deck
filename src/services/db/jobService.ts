import { db } from "@/lib/db";
import { getFeedCacheVersion, getOrSetCached } from "@/lib/cache";
import type { JobQueryInput } from "@/lib/validations/job";
import type { Prisma } from "@prisma/client";
import { buildRegionPrismaWhere } from "@/services/jobs/regionFilter";
import { expandLocationSearchTerms, isGlobalRemoteLocationTag } from "@/services/jobs/locationFilter";
import {
  extractCompanyOneLiner,
  formatCleanLocation,
} from "@/services/jobs/jobPresentationCleaner";
import { resolveDisplayCompanyName } from "@/services/contacts/contactIntelligenceService";
import { extractTechStack, resolveStackSearchTerms } from "@/services/jobs/techStackExtractor";

export async function getJobs(query: JobQueryInput, userId?: string) {
  const {
    search,
    titles,
    stack,
    regionScope,
    remoteType,
    minSalary,
    platform,
    location,
    locations,
    localLocation,
    mix,
    excludedKeywords,
    jobType,
    experience,
    visaOnly,
    page,
    limit,
  } = query;

  const isLocalRemoteMix = mix === "local_remote" && (!remoteType || remoteType === "ANY");

  const andConditions: Prisma.JobPostingWhereInput[] = [];
  if (process.env.JOB_SOURCE_CLOSURE_ENABLED === "1") {
    andConditions.push({ OR: [{ sourceRecords: { none: {} } }, { sourceRecords: { some: { closedAt: null } } }] });
  }
  if (titles?.length) {
    andConditions.push({ OR: titles.map((t) => ({ title: { contains: t, mode: "insensitive" } })) });
  }
  if (stack?.length) {
    const terms = resolveStackSearchTerms(stack);
    andConditions.push({
      OR: terms.flatMap((term) => [
        { title: { contains: term, mode: "insensitive" } },
        { description: { contains: term, mode: "insensitive" } },
      ]),
    });
  }
  if (!isLocalRemoteMix) {
    const regionWhere = buildRegionPrismaWhere(regionScope);
    if (regionWhere) {
      andConditions.push(regionWhere);
    }
  }

  const where: Prisma.JobPostingWhereInput = andConditions.length ? { AND: andConditions } : {};
  if (query.minFitScore !== undefined) {
    if (!userId) throw new Error("Authentication required for fit filtering.");
    where.fitScores = { some: { resume: { userId, isPrimary: true }, overallScore: { gte: query.minFitScore } } };
  }

  if (search) {
    where.OR = [
      { title: { contains: search, mode: "insensitive" } },
      { company: { contains: search, mode: "insensitive" } },
      { description: { contains: search, mode: "insensitive" } },
    ];
  }

  if (remoteType && remoteType !== "ANY") {
    where.remoteType = remoteType;
  }

  if (minSalary) {
    where.salaryMin = { gte: minSalary };
  }

  if (platform) {
    where.atsPlatform = platform;
  }

  const effectiveLocations = [...(locations ?? []), ...(location ? [location] : [])];
  if (effectiveLocations.length > 0) {
    const locationTerms = expandLocationSearchTerms(effectiveLocations);
    const hasGlobalRemote = effectiveLocations.some(isGlobalRemoteLocationTag);
    const locationOr: Prisma.JobPostingWhereInput[] = locationTerms.map((term) => ({
      location: { contains: term, mode: "insensitive" },
    }));
    if (hasGlobalRemote) {
      locationOr.push({ remoteType: "REMOTE_ONLY" });
    }
    andConditions.push({ OR: locationOr });
  }

  if (excludedKeywords?.length) {
    for (const kw of excludedKeywords) {
      andConditions.push({
        NOT: {
          OR: [
            { title: { contains: kw, mode: "insensitive" } },
            { company: { contains: kw, mode: "insensitive" } },
            { description: { contains: kw, mode: "insensitive" } },
          ],
        },
      });
    }
  }

  if (jobType === "INTERNSHIP") {
    andConditions.push({ title: { contains: "intern", mode: "insensitive" } });
  } else if (jobType === "CONTRACT") {
    andConditions.push({
      OR: [
        { title: { contains: "contract", mode: "insensitive" } },
        { title: { contains: "freelance", mode: "insensitive" } },
        { description: { contains: "contract", mode: "insensitive" } },
      ],
    });
  } else if (jobType === "FULL_TIME") {
    andConditions.push({
      NOT: {
        OR: [
          { title: { contains: "intern", mode: "insensitive" } },
          { title: { contains: "contract", mode: "insensitive" } },
          { title: { contains: "freelance", mode: "insensitive" } },
        ],
      },
    });
  }

  if (experience === "ENTRY") {
    andConditions.push({
      NOT: {
        OR: [
          { title: { contains: "senior", mode: "insensitive" } },
          { title: { contains: "staff", mode: "insensitive" } },
          { title: { contains: "principal", mode: "insensitive" } },
          { title: { contains: "lead", mode: "insensitive" } },
          { title: { contains: "director", mode: "insensitive" } },
          { title: { contains: "manager", mode: "insensitive" } },
        ],
      },
    });
  } else if (experience === "SENIOR") {
    andConditions.push({
      OR: [
        { title: { contains: "senior", mode: "insensitive" } },
        { title: { contains: "staff", mode: "insensitive" } },
        { title: { contains: "principal", mode: "insensitive" } },
        { title: { contains: "lead", mode: "insensitive" } },
        { title: { contains: "architect", mode: "insensitive" } },
      ],
    });
  }

  if (visaOnly) {
    andConditions.push({
      OR: [
        { description: { contains: "visa", mode: "insensitive" } },
        { description: { contains: "sponsorship", mode: "insensitive" } },
        { description: { contains: "relocation", mode: "insensitive" } },
      ],
    });
  }

  const jobSelect = {
    id: true,
    title: true,
    company: true,
    description: true,
    location: true,
    remoteType: true,
    atsPlatform: true,
    applicationUrl: true,
    postedAt: true,
    salaryMin: true,
    salaryMax: true,
    fitScores: userId
      ? {
          where: {
            resume: { userId, isPrimary: true },
          },
          take: 1,
          select: { overallScore: true, matchingKeywords: true, missingKeywords: true },
        }
      : false,
  } as const;

  const formatJobs = (
    rows: Awaited<ReturnType<typeof db.jobPosting.findMany<{ select: typeof jobSelect }>>>
  ) =>
    rows.map(({ description, ...job }) => {
      const company = resolveDisplayCompanyName(job.company, description);
      const snippet = description.slice(0, 1800);
      return {
        ...job,
        company,
        location: formatCleanLocation(job.location) ?? job.location,
        companySummary: extractCompanyOneLiner(company, snippet),
        techStack: extractTechStack(job.title, description),
      };
    });

  const executeQuery = async () => {
    if (isLocalRemoteMix) {
      const halfLimit = Math.max(1, Math.ceil(limit / 2));
      const localTerms = localLocation
        ? expandLocationSearchTerms([localLocation])
        : [];
      const localWhere: Prisma.JobPostingWhereInput = localTerms.length
        ? {
            AND: [
              where,
              {
                OR: localTerms.map((term) => ({
                  location: { contains: term, mode: "insensitive" },
                })),
              },
            ],
          }
        : where;
      const mixRegionWhere = buildRegionPrismaWhere(regionScope);
      const remoteWhere: Prisma.JobPostingWhereInput = {
        AND: [
          where,
          { remoteType: "REMOTE_ONLY" },
          ...(mixRegionWhere ? [mixRegionWhere] : []),
        ],
      };

      const [localRows, remoteRows, fallbackRows, total] = await Promise.all([
        db.jobPosting.findMany({
          where: localWhere,
          take: limit,
          orderBy: { postedAt: "desc" },
          select: jobSelect,
        }),
        db.jobPosting.findMany({
          where: remoteWhere,
          take: limit,
          orderBy: { postedAt: "desc" },
          select: jobSelect,
        }),
        db.jobPosting.findMany({
          where,
          take: limit,
          orderBy: { postedAt: "desc" },
          select: jobSelect,
        }),
        db.jobPosting.count({ where }),
      ]);

      const mixed: typeof localRows = [];
      const seen = new Set<string>();
      const pushUnique = (row: (typeof localRows)[number] | undefined) => {
        if (!row || seen.has(row.id) || mixed.length >= limit) return;
        seen.add(row.id);
        mixed.push(row);
      };

      for (let i = 0; i < halfLimit; i += 1) {
        pushUnique(localRows[i]);
        pushUnique(remoteRows[i]);
      }
      for (const row of [...remoteRows, ...localRows, ...fallbackRows]) {
        if (mixed.length >= limit) break;
        pushUnique(row);
      }

      return {
        items: formatJobs(mixed),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      };
    }

    const [items, total] = await Promise.all([
      db.jobPosting.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { postedAt: "desc" },
        select: jobSelect,
      }),
      db.jobPosting.count({ where }),
    ]);

    return {
      items: formatJobs(items),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  };

  // Coalesce concurrent requests and cache hot job feed pages for 45s to cut DB read amplification
  if (process.env.NODE_ENV === "test" || process.env.NODE_TEST_CONTEXT) {
    return executeQuery();
  }
  const feedVersion = await getFeedCacheVersion();
  const { data } = await getOrSetCached(
    "jobs-feed-v1",
    { feedVersion, query, userId: userId ?? "anon" },
    45,
    executeQuery
  );
  return data;
}

export async function getJobById(jobId: string, userId?: string) {
  return db.jobPosting.findUnique({
    where: { id: jobId },
    include: {
      fitScores: userId
        ? {
            where: {
              resume: { userId, isPrimary: true },
            },
            take: 1,
          }
        : false,
    },
  });
}

export async function upsertJobPosting(data: {
  title: string;
  company: string;
  description: string;
  location?: string;
  salaryMin?: number;
  salaryMax?: number;
  remoteType?: "REMOTE_ONLY" | "HYBRID" | "ONSITE" | "ANY";
  atsPlatform?: "GREENHOUSE" | "LEVER" | "ASHBY" | "WORKABLE" | "SMARTRECRUITERS" | "RECRUITEE" | "WORKDAY" | "GETRO" | "CONSIDER" | "OTHER";
  applicationUrl: string;
  externalJobId?: string;
  postedAt?: Date;
}) {
  return db.jobPosting.upsert({
    where: {
      company_title_applicationUrl: {
        company: data.company,
        title: data.title,
        applicationUrl: data.applicationUrl,
      },
    },
    update: {
      description: data.description,
      location: data.location,
      salaryMin: data.salaryMin,
      salaryMax: data.salaryMax,
      remoteType: data.remoteType || "ANY",
      updatedAt: new Date(),
    },
    create: {
      title: data.title,
      company: data.company,
      description: data.description,
      location: data.location,
      salaryMin: data.salaryMin,
      salaryMax: data.salaryMax,
      remoteType: data.remoteType || "ANY",
      atsPlatform: data.atsPlatform || "OTHER",
      applicationUrl: data.applicationUrl,
      externalJobId: data.externalJobId,
      postedAt: data.postedAt || new Date(),
    },
  });
}

export async function saveJobFitScore(data: {
  resumeId: string;
  jobId: string;
  overallScore: number;
  skillsScore: number;
  experienceScore: number;
  titleScore: number;
  locationScore: number;
  missingKeywords: string[];
  matchingKeywords: string[];
}) {
  return db.jobFitScore.upsert({
    where: {
      resumeId_jobId: {
        resumeId: data.resumeId,
        jobId: data.jobId,
      },
    },
    update: {
      overallScore: data.overallScore,
      skillsScore: data.skillsScore,
      experienceScore: data.experienceScore,
      titleScore: data.titleScore,
      locationScore: data.locationScore,
      missingKeywords: data.missingKeywords,
      matchingKeywords: data.matchingKeywords,
      calculatedAt: new Date(),
    },
    create: {
      resumeId: data.resumeId,
      jobId: data.jobId,
      overallScore: data.overallScore,
      skillsScore: data.skillsScore,
      experienceScore: data.experienceScore,
      titleScore: data.titleScore,
      locationScore: data.locationScore,
      missingKeywords: data.missingKeywords,
      matchingKeywords: data.matchingKeywords,
    },
  });
}

