import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import {
  parseLinkedInPdf,
  toRawLinkedInProfile,
} from "@/services/linkedin/linkedinPdfParser";
import { validateResumeFile } from "@/services/parsing/resumeParser";
import { verifySameOrigin } from "@/lib/security/originCheck";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { error: "Expected multipart/form-data with a PDF file." },
        { status: 400 },
      );
    }

    const file = (formData.get("pdfFile") ?? formData.get("file")) as
      | File
      | null;

    if (!file) {
      return NextResponse.json(
        { error: "No PDF file provided. Attach a LinkedIn PDF export as 'pdfFile'." },
        { status: 400 },
      );
    }

    const validation = validateResumeFile({
      size: file.size,
      type: file.type,
      name: file.name,
    });

    if (!validation.valid) {
      return NextResponse.json(
        { error: validation.error ?? "Unsupported file." },
        { status: 400 },
      );
    }

    if (!file.name.toLowerCase().endsWith(".pdf")) {
      return NextResponse.json(
        { error: "LinkedIn exports must be uploaded as a PDF file." },
        { status: 400 },
      );
    }

    const parsed = await parseLinkedInPdf(file);

    if (!parsed.rawText || parsed.rawText.trim().length === 0) {
      return NextResponse.json(
        {
          error:
            "No extractable text found in the PDF. Re-export from LinkedIn using 'Save to PDF' (scanned images are not supported).",
        },
        { status: 422 },
      );
    }

    return NextResponse.json({
      profile: toRawLinkedInProfile(parsed),
      parsed: {
        name: parsed.name ?? null,
        headline: parsed.headline ?? null,
        about: parsed.about ?? null,
        location: parsed.location ?? null,
        industry: parsed.industry ?? null,
        customUrl: parsed.customUrl ?? null,
        openToWork: parsed.openToWork,
        skills: parsed.skills,
        experience: parsed.experience,
        education: parsed.education,
        certifications: parsed.certifications,
        projects: parsed.projects,
      },
      pageCount: parsed.pageCount,
      warnings: parsed.warnings,
    });
  } catch (error) {
    console.error("Error parsing LinkedIn PDF:", error);
    return NextResponse.json(
      { error: "Failed to parse the LinkedIn PDF export." },
      { status: 500 },
    );
  }
}
