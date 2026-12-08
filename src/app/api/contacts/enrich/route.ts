import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { verifySameOrigin } from "@/lib/security/originCheck";
import { enrichCompanyContactsWithShortcuts } from "@/services/contacts/contactIntelligenceService";
import { getPrimaryResume, getUserResumes } from "@/services/db/resumeService";
import { resumeParsedDataSchema } from "@/lib/validations/resume";
import { calculateTotalExperienceYears, isBulletQuantified } from "@/services/parsing/hireabilityScorer";
import { getOrSetCached } from "@/lib/cache";

const enrichContactsSchema = z.object({
  companyName: z.string().min(1).max(200),
  roleTitle: z.string().min(1).max(300),
  jobDescription: z.string().max(150000).optional(),
});

const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
  }

  const parsed = enrichContactsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid contact enrichment input." }, { status: 400, headers });
  }

  try {
    const [{ data: bundle, cached }, primaryResume] = await Promise.all([
      getOrSetCached(
        "contacts-enrich-v2",
        {
          company: parsed.data.companyName.trim().toLowerCase(),
          role: parsed.data.roleTitle.trim().toLowerCase(),
          jd: parsed.data.jobDescription ?? "",
        },
        43_200,
        () =>
          enrichCompanyContactsWithShortcuts(
            parsed.data.companyName,
            parsed.data.roleTitle,
            parsed.data.jobDescription
          )
      ),
      getPrimaryResume(user.id).then(async (r) => r ?? (await getUserResumes(user.id))[0] ?? null),
    ]);

    let candidateContext: {
      fullName: string;
      topSkills: string[];
      experienceYears?: number;
      verifiedHighlight?: string;
    } = {
      fullName: user.name || "Candidate",
      topSkills: ["TypeScript", "Next.js"],
    };

    if (primaryResume?.parsedData) {
      const parsedResume = resumeParsedDataSchema.safeParse(primaryResume.parsedData);
      if (parsedResume.success) {
        const allBullets = (parsedResume.data.experience ?? [])
          .filter((e) => !e.hidden)
          .flatMap((e) => e.bullets ?? []);
        const quantifiedHighlight = allBullets.find((b) => isBulletQuantified(b));
        candidateContext = {
          fullName: parsedResume.data.fullName || candidateContext.fullName,
          topSkills: (parsedResume.data.skills ?? []).slice(0, 4),
          experienceYears: Math.floor(
            calculateTotalExperienceYears(parsedResume.data.experience ?? [])
          ),
          verifiedHighlight: quantifiedHighlight ?? allBullets[0],
        };
      }
    }

    return NextResponse.json(
      {
        success: true,
        contacts: bundle.contacts,
        searchShortcuts: bundle.searchShortcuts,
        companyLinkedInUrl: bundle.companyLinkedInUrl,
        resolvedCompanyName: bundle.resolvedCompanyName,
        activeProviders: bundle.activeProviders,
        candidateContext,
        cached,
      },
      { headers }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to enrich contacts right now." },
      { status: 500, headers }
    );
  }
}
