import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { jobQuerySchema } from "@/lib/validations/job";
import { getPersonalizedJobs } from "@/services/jobs/personalizedJobs";
import { getOrSetCached } from "@/lib/cache";
// Short per-user TTL: matching is personalized, so the key stays scoped to the session user
// and a recent resume/title change surfaces within 45 seconds.
const MATCH_CACHE_TTL_SECONDS = 45;
export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
  const params = new URL(request.url).searchParams;
  if (params.has("minFitScore")) return NextResponse.json({ error: "Use minSimilarity for semantic ranking." }, { status: 400, headers });
  if (params.has("userId") || params.has("resumeId")) return NextResponse.json({ error: "Caller-selected identity is not permitted." }, { status: 400, headers });
  const parsed = jobQuerySchema.safeParse(Object.fromEntries(params));
  if (!parsed.success) return NextResponse.json({ error: "Invalid job search parameters." }, { status: 400, headers });
  try {
    const { data } = await getOrSetCached("job-matches", { userId: user.id, ...parsed.data }, MATCH_CACHE_TTL_SECONDS,
      () => getPersonalizedJobs(user.id, parsed.data));
    return NextResponse.json({ success: true, ...data }, { headers });
  }
  catch { return NextResponse.json({ error: "Personalized jobs are temporarily unavailable." }, { status: 503, headers }); }
}
