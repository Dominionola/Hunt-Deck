import { NextResponse } from "next/server";
import { runWithDbSession } from "@/lib/db";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { getJobById } from "@/services/db/jobService";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const headers = { "Cache-Control": "no-store" };
  const { id } = await context.params;
  if (!id || id.length > 120) {
    return NextResponse.json({ error: "Invalid job id." }, { status: 400, headers });
  }

  try {
    return await runWithDbSession(async () => {
      const user = await getAuthenticatedUser();
      const job = await getJobById(id, user?.id);
      if (!job) {
        return NextResponse.json({ error: "Job posting not found." }, { status: 404, headers });
      }
      return NextResponse.json(
        {
          success: true,
          job: {
            id: job.id,
            title: job.title,
            company: job.company,
            description: job.description,
            location: job.location,
            salaryMin: job.salaryMin,
            salaryMax: job.salaryMax,
            remoteType: job.remoteType,
            atsPlatform: job.atsPlatform,
            applicationUrl: job.applicationUrl,
            postedAt: job.postedAt.toISOString(),
          },
        },
        { headers }
      );
    });
  } catch {
    return NextResponse.json(
      { error: "Job details are temporarily unavailable." },
      { status: 503, headers }
    );
  }
}
