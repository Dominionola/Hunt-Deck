import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { searchJSearchJobs } from "@/services/jobs/adapters/jsearchAdapter";
import { persistScrapedJobsBestEffort } from "@/services/jobs/persistScrapedBatch";
import { extractTechStack } from "@/services/jobs/techStackExtractor";
import { getOrSetCached } from "@/lib/cache";

const headers = { "Cache-Control": "no-store" };

const globalSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(120),
  location: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});

/**
 * Location-aware global job search powered by JSearch (Google for Jobs, LinkedIn,
 * Indeed, Glassdoor, and regional boards) when RAPIDAPI_KEY / JSEARCH_API_KEY is set.
 * A query term is required: callers must pass an explicit `q`; the server never
 * substitutes a default search term.
 */
export async function GET(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
  }

  const { searchParams } = new URL(request.url);
  const parsed = globalSearchQuerySchema.safeParse({
    q: searchParams.get("q") ?? undefined,
    location: searchParams.get("location") ?? undefined,
    limit: searchParams.get("limit") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid global search query." }, { status: 400, headers });
  }

  const hasKey = Boolean(process.env.RAPIDAPI_KEY || process.env.JSEARCH_API_KEY);
  if (!hasKey) {
    return NextResponse.json(
      { success: true, configured: false, items: [] },
      { headers }
    );
  }

  const queryTerm = [parsed.data.q, parsed.data.location]
    .filter(Boolean)
    .join(" in ")
    .trim();

  try {
    const { data } = await getOrSetCached(
      "global-search:jsearch",
      { queryTerm, limit: parsed.data.limit },
      1800,
      async () => {
        const raw = await searchJSearchJobs(queryTerm, 1);
        const sliced = raw.slice(0, parsed.data.limit);
        await persistScrapedJobsBestEffort(sliced);
        return sliced.map((job) => ({
          ...job,
          postedAt: (job.postedAt ?? new Date()).toISOString(),
          techStack: extractTechStack(job.title, job.description),
        }));
      }
    );

    return NextResponse.json(
      { success: true, configured: true, items: data },
      { headers }
    );
  } catch {
    return NextResponse.json(
      { success: true, configured: true, items: [] },
      { headers }
    );
  }
}
