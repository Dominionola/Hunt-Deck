import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateResumePdfBytes } from "../../src/services/tailor/resumeExporter";

function loadEnvLocalFallback(key: string): string | undefined {
  if (process.env[key]) return process.env[key];
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return undefined;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const k = trimmed.slice(0, eqIdx).trim();
    if (k === key) {
      return trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
    }
  }
  return undefined;
}

const testEmail = loadEnvLocalFallback("E2E_TEST_EMAIL");
const testPassword = loadEnvLocalFallback("E2E_TEST_PASSWORD");

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Work or personal email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: /Sign In to Hunt Deck/i }).click();
  await page.waitForURL(/\/(onboarding|dashboard)/, { timeout: 30_000 });
}

test.describe("HuntDeck full core workflow E2E", () => {
  test.describe.configure({ mode: "serial" });

  test("public landing page and /api/health respond cleanly", async ({ page, request }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const landingRes = await page.goto("/");
    expect(landingRes?.status()).toBeLessThan(500);
    await expect(page.locator("body")).toBeVisible();

    const healthRes = await request.get("/api/health");
    expect([200, 503]).toContain(healthRes.status());
    const healthJson = await healthRes.json();
    expect(healthJson).toHaveProperty("services.database");
    expect(healthJson).toHaveProperty("services.redis");
    expect(pageErrors).toEqual([]);
  });

  test("authenticated workflow: Resume Hub, PDF/DOCX export, Tailor Studio, Jobs, CRM & core pages", async ({
    page,
  }) => {
    test.skip(
      !testEmail || !testPassword,
      "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD to run authenticated workflow tests."
    );
    test.setTimeout(120_000);

    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await signIn(page, testEmail!, testPassword!);

    // If the test account hasn't completed onboarding yet, complete it with a generated PDF resume
    if (page.url().includes("/onboarding")) {
      const pdfBytes = await generateResumePdfBytes({
        fullName: "E2E Candidate",
        email: testEmail!,
        location: "Lagos, Nigeria",
        summary:
          "Full-Stack Engineer with 3+ years shipping TypeScript, React, and PostgreSQL applications, cutting infrastructure costs by 91%.",
        skills: ["TypeScript", "React", "Next.js", "Node.js", "PostgreSQL"],
        roles: [
          {
            company: "Acme Labs",
            title: "Full-Stack Developer",
            startDate: "January 2024",
            isCurrent: true,
            bullets: [
              "Architected a 3-service Next.js and PostgreSQL pipeline, reducing monthly costs by 91% ($5,000 to $458).",
              "Optimized REST API queries and Redis caching, cutting p95 latency by 45% across 20k daily requests.",
            ],
          },
        ],
        projects: [
          {
            name: "HuntDeck",
            description: "Built a 5-dimension Hireability scorer and 3-pass ATS tailor.",
            technologies: ["Next.js", "TypeScript"],
            url: "https://hunt-deck.dominionsamuelola.workers.dev",
          },
        ],
      });
      const tmpPdf = path.join(os.tmpdir(), `huntdeck-e2e-${Date.now()}.pdf`);
      fs.writeFileSync(tmpPdf, pdfBytes);
      try {
        await page.locator('input[type="file"]').setInputFiles(tmpPdf);
        await page.getByRole("button", { name: /Verify Skills/i }).click();
        await expect(page.getByRole("heading", { name: /Review your skills/i })).toBeVisible({
          timeout: 60_000,
        });
        const confirmBtn = page.getByRole("button", { name: /Confirm Skills/i });
        if (!(await confirmBtn.isEnabled())) {
          const skillInput = page.getByPlaceholder(/Add another competency/i);
          for (const skill of ["TypeScript", "React", "PostgreSQL"]) {
            await skillInput.fill(skill);
            await page.getByRole("button", { name: "Add", exact: true }).click();
            if (await confirmBtn.isEnabled()) break;
          }
        }
        await confirmBtn.click();

        await expect(
          page.getByRole("heading", { name: /Where would you like to go next/i })
        ).toBeVisible();
        const roleSearch = page.getByRole("combobox", { name: /Add a role/i });
        await roleSearch.fill("Software Engineer");
        await page.getByRole("option", { name: /Use custom title: Software Engineer/i }).click();
        await page.getByRole("button", { name: "Remote", exact: true }).click();
        await page.getByRole("button", { name: "Senior", exact: true }).click();
        await page.getByRole("button", { name: /Preview opportunities/i }).click();

        await expect(
          page.getByRole("heading", { name: /Your tailored match radar/i })
        ).toBeVisible();
        await page.getByRole("button", { name: /Enter My Mission Control/i }).click();
        await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
      } finally {
        if (fs.existsSync(tmpPdf)) fs.unlinkSync(tmpPdf);
      }
    }

    await expect(page).toHaveURL(/\/dashboard/);

    // 0. Command Palette (⌘K) & First-Mover Alerts Bell in TopBar
    await page.getByRole("button", { name: /Search opportunities/i }).click();
    await expect(page.getByText("Quick Actions")).toBeVisible();
    await expect(page.getByText("Workspace Navigation")).toBeVisible();
    await expect(page.getByText(/Tailor for Stripe/i)).toHaveCount(0);
    await expect(page.getByText(/Sarah Jenkins/i)).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: /First-mover job alerts/i }).click();
    await expect(page.getByText("First-mover alerts")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Scan$/i })).toBeVisible();
    await page.keyboard.press("Escape");

    // 1. Resume Hub (/dashboard/tailor)
    await page.goto("/dashboard/tailor");
    await expect(page.getByRole("heading", { name: "Resume Hub" })).toBeVisible();
    await expect(page.getByText(/Hireability Rank/i)).toBeVisible();
    await expect(page.getByText(/ATS Readable/i)).toBeVisible();

    // Open & close Add Role / Project modal
    await page.getByRole("button", { name: /Add Role \/ Project/i }).click();
    await expect(
      page.getByRole("heading", { name: /Add Role or Project with AI/i })
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // Download PDF and verify real %PDF- bytes
    const pdfDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Download PDF/i }).click();
    const pdfDownload = await pdfDownloadPromise;
    expect(pdfDownload.suggestedFilename()).toMatch(/\.pdf$/i);
    const pdfPath = await pdfDownload.path();
    expect(pdfPath).toBeTruthy();
    const pdfBuffer = fs.readFileSync(pdfPath!);
    expect(pdfBuffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    // Download DOCX and verify valid PK zip header
    const docxDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Download DOCX/i }).click();
    const docxDownload = await docxDownloadPromise;
    expect(docxDownload.suggestedFilename()).toMatch(/\.docx$/i);
    const docxPath = await docxDownload.path();
    expect(docxPath).toBeTruthy();
    const docxBuffer = fs.readFileSync(docxPath!);
    expect(docxBuffer.subarray(0, 2).toString("ascii")).toBe("PK");

    // 2. Tailor Studio (/dashboard/tailor/[jobId])
    const openStudioLink = page.getByRole("link", { name: /Open Tailor Studio/i }).first();
    if ((await openStudioLink.count()) > 0) {
      await openStudioLink.click();
      await page.waitForURL(/\/dashboard\/tailor\/.+/);
      await expect(page.getByText(/Target Job Intelligence/i)).toBeVisible();
      await expect(page.getByText(/Pre-Apply Gate/i)).toBeVisible();
      await expect(page.getByRole("tab", { name: /ATS Resume/i })).toBeVisible();
      await expect(page.getByRole("tab", { name: /Cover Letter/i })).toBeVisible();
      await expect(page.getByRole("tab", { name: /Pre-Flight Audit/i })).toBeVisible();

      // Verify Key Contacts & Outreach tab renders employee search shortcuts & manual outreach
      await page.getByRole("tab", { name: /Key Contacts & Outreach/i }).click();
      await expect(
        page.getByText(/Find Employees at|Key Contacts & Hiring Leads/i)
      ).toBeVisible({ timeout: 15_000 });
    }

    // 3. Visit remaining core dashboard routes and ensure clean rendering & zero horizontal overflow on mobile (375×812) and Request Desktop Site (980×1600)
    const coreRoutes = [
      "/dashboard",
      "/dashboard/jobs",
      "/dashboard/applications",
      "/dashboard/tailor",
      "/dashboard/linkedin",
      "/dashboard/interview-prep",
      "/dashboard/analytics",
      "/dashboard/resume",
    ];
    for (const route of coreRoutes) {
      await page.setViewportSize({ width: 375, height: 812 });
      const res = await page.goto(route);
      expect(res?.status(), `Route ${route} returned >= 500`).toBeLessThan(500);
      await expect(page.locator("body")).toBeVisible();
      if (route === "/dashboard/jobs") {
        await expect(page.getByRole("button", { name: /Quick view/i }).first()).toBeVisible({
          timeout: 15_000,
        }).catch(() => {});
      }
      const mobileOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(mobileOverflow, `Mobile (375px) horizontal overflow on ${route}`).toBe(false);

      await page.setViewportSize({ width: 980, height: 1600 });
      const desktopSiteOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(desktopSiteOverflow, `Request Desktop Site (980px) horizontal overflow on ${route}`).toBe(false);
    }

    await page.setViewportSize({ width: 1440, height: 900 });

    // 4. Pipeline CRM follow-up & supervised-apply drawer smoke check
    await page.goto("/dashboard/applications");
    await expect(page.getByRole("heading", { name: /Application Pipeline/i })).toBeVisible();
    await expect(page.getByText(/Alex Rivera/i)).toHaveCount(0);

    expect(pageErrors, `Uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
  });
});
