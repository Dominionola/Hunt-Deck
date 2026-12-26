import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { verifySameOrigin } from "@/lib/security/originCheck";
import { formatEmailWithPattern, resolveCompanyDomain, type EnrichedContact } from "@/services/contacts/contactIntelligenceService";
import { persistContacts } from "@/services/contacts/contactDirectoryService";

const headers = { "Cache-Control": "no-store" };

const saveContactSchema = z
  .object({
    companyName: z.string().trim().min(1).max(200),
    fullName: z.string().trim().min(2).max(200),
    title: z.string().trim().min(2).max(200),
    department: z.string().trim().max(200).optional(),
    linkedinUrl: z.string().trim().url().max(1000).optional(),
    email: z.string().trim().email().max(300).optional(),
  })
  .strict();

/** Saves a manually found person (e.g. from LinkedIn search) into the shared directory. */
export async function POST(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
  }
  const parsed = saveContactSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid contact input." }, { status: 400, headers });
  }

  const { companyName, fullName, title, department, linkedinUrl, email } = parsed.data;
  const domain = resolveCompanyDomain(companyName);
  const predicted = !email && domain ? formatEmailWithPattern(fullName, domain, "{first}.{last}") : "";

  const contact: EnrichedContact = {
    id: `manual-${Date.now()}`,
    fullName,
    title,
    companyName,
    linkedinUrl: linkedinUrl ?? "",
    roleType: /recruiter|talent/i.test(title) ? "recruiter" : /manager|director|head/i.test(title) ? "hiring_manager" : "team_lead",
    department: department ?? "",
    summarySnippet: `Saved manually by ${user.name || "a HuntDeck user"}`,
    email: email ?? (predicted || "Not provided"),
    emailPatternUsed: email ? "saved_directory" : "{first}.{last}",
    confidenceTier: "unverified",
    confidenceScore: email ? 70 : 60,
    source: "pattern_inferred",
    isDismissed: false,
  };

  try {
    const saved = await persistContacts([contact], companyName);
    return NextResponse.json({ saved: saved > 0, contact: { ...contact, saved: saved > 0 } }, { headers });
  } catch {
    return NextResponse.json({ error: "Could not save contact right now." }, { status: 503, headers });
  }
}
