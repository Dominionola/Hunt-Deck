import { expect, test } from "@playwright/test";

test.describe("Landing page ProductShowcase & aligned previews", () => {
  test("interactive workspace preview switches tabs, filters jobs, and has no overflow", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const liveRoles = page.locator("#live-roles");
    await liveRoles.scrollIntoViewIfNeeded();
    await expect(liveRoles).toBeVisible();

    const expandButtons = liveRoles.getByRole("button", { name: "Expand role" });
    await expect(expandButtons.first()).toBeVisible({ timeout: 15_000 });
    await expect(expandButtons).toHaveCount(3);
    await expect(liveRoles.getByText(/Resume similarity/i)).toHaveCount(0);
    await expect(liveRoles.getByText("Remote", { exact: true }).first()).toBeVisible();

    const showMoreBtn = liveRoles.getByRole("button", { name: /Show 3 more/i });
    await expect(showMoreBtn).toBeVisible();
    await showMoreBtn.click();
    await expect(expandButtons).toHaveCount(6);
    await liveRoles.getByRole("button", { name: /Show 1 row/i }).click();
    await expect(expandButtons).toHaveCount(3);

    await expandButtons.first().click();
    const roleModal = page.getByRole("dialog");
    await expect(roleModal).toBeVisible();
    await expect(roleModal.getByRole("link", { name: /Sign up to tailor/i })).toHaveAttribute(
      "href",
      "/signup"
    );
    await roleModal.getByRole("button", { name: "Close" }).last().click();
    await expect(roleModal).toBeHidden();

    const showcase = page.locator("#product-preview");
    await showcase.scrollIntoViewIfNeeded();
    await expect(showcase).toBeVisible();

    // Job Discovery default tab: filter by Design Systems stack pill
    await showcase.getByRole("button", { name: "Design Systems", exact: true }).click();
    await expect(showcase.getByText("Linear", { exact: false }).first()).toBeVisible();
    await showcase.getByRole("button", { name: "Design Systems", exact: true }).click();

    // Click "Tailor resume" on first card -> switches to Resume Writer
    await showcase.getByRole("button", { name: "Tailor resume" }).first().click();
    await expect(showcase.getByText("3-Pass Grounded Bullet Rewrite")).toBeVisible();

    await showcase.getByRole("button", { name: "Hide diff" }).click();
    await expect(showcase.getByRole("button", { name: "Show diff" })).toBeVisible();

    await showcase.getByRole("tab", { name: "Cover Letter" }).click();
    await expect(showcase.getByText("Grounded Cover Letter")).toBeVisible();

    await showcase.getByRole("tab", { name: /Pre-Flight Audit/i }).click();
    await expect(showcase.getByText("Single-column ATS parser safety")).toBeVisible();

    // Switch to Pipeline CRM and advance a card
    await showcase.getByRole("button", { name: "Pipeline CRM" }).click();
    await expect(showcase.getByText("Pipeline CRM", { exact: true }).first()).toBeVisible();
    await showcase.getByRole("button", { name: "Move to applied" }).first().click();

    // Switch to LinkedIn Optimizer
    await showcase.getByRole("button", { name: "LinkedIn Optimizer" }).click();
    await expect(showcase.getByText("Profile Readiness")).toBeVisible();

    // Switch to Master Profile (BoardUI FileUpload + ProgressBar + AgentThinking)
    await showcase.getByRole("button", { name: "Master Profile" }).click();
    await expect(showcase.getByText("Master Profile Ingestion")).toBeVisible();
    await expect(showcase.getByRole("button", { name: "Upload a file" })).toBeVisible();
    await expect(showcase.getByText("Hireability readiness")).toBeVisible();

    // Switch to Mission Control
    await showcase.getByRole("button", { name: "Mission Control" }).click();
    await expect(showcase.getByText("Submission activity")).toBeVisible();

    // Check How It Works Step 01-04 animated workflows
    const howItWorks = page.locator("#how-it-works");
    await howItWorks.scrollIntoViewIfNeeded();
    await expect(howItWorks.getByRole("button", { name: /Try uploading your own resume/i })).toBeVisible();
    await expect(howItWorks.getByText("Job Discovery")).toBeVisible();
    await expect(howItWorks.getByText("JD Keyword Match")).toBeVisible();
    await expect(howItWorks.getByText("Pipeline CRM", { exact: true })).toBeVisible();

    await expect(howItWorks.getByText("ATS Readability", { exact: true })).toBeVisible({
      timeout: 12_000,
    });
    await expect(howItWorks.getByText("Skills & metrics extracted")).toBeVisible();
    await expect(howItWorks.getByText("Staff Product Engineer")).toBeVisible({ timeout: 8_000 });
    await howItWorks.getByRole("button", { name: "Cover Letter" }).click();
    await expect(howItWorks.getByText("Grounded Hook")).toBeVisible();
    await howItWorks.getByRole("button", { name: "Tailored Resume" }).click();
    await expect(howItWorks.getByText("LinkedIn & STAR Prep")).toBeVisible();

    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(desktopOverflow).toBe(false);

    // Mobile viewport check (375×812)
    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => window.scrollTo(0, 0));

    // Verify dedicated Mobile Hero renders without text-over-card collision
    const mobileHero = page.locator('section[aria-label="Hero"]');
    await expect(mobileHero).toBeVisible();
    const heroOverlap = await mobileHero.evaluate((section) => {
      const ctaLink = section.querySelector('a[href="#how-it-works"]');
      const carousel = section.querySelector('[aria-label="Hunt Deck hero showcase"]');
      if (!ctaLink || !carousel) return true;
      const ctaRect = ctaLink.getBoundingClientRect();
      const carouselRect = carousel.getBoundingClientRect();
      return carouselRect.top < ctaRect.bottom - 1;
    });
    expect(heroOverlap).toBe(false);

    const slide2Btn = mobileHero.getByRole("button", { name: "View hero image 2" });
    await slide2Btn.click();
    await expect(slide2Btn).toHaveAttribute("aria-pressed", "true");

    // Verify mobile menu drawer & valid anchors
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.getByRole("link", { name: "Live roles" })).toBeVisible();
    await page.getByRole("button", { name: "Close menu" }).click();

    // Ensure Features cards never clip children on mobile
    const featuresSection = page.locator("#features");
    await featuresSection.scrollIntoViewIfNeeded();
    const clippedCards = await featuresSection.evaluate((section) => {
      const cards = Array.from(section.querySelectorAll<HTMLElement>(".features-card"));
      let clipped = 0;
      for (const card of cards) {
        const cb = card.getBoundingClientRect();
        const children = Array.from(card.querySelectorAll<HTMLElement>("*"));
        for (const child of children) {
          const r = child.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if (r.right > cb.right + 1 || r.left < cb.left - 1) clipped++;
        }
      }
      return clipped;
    });
    expect(clippedCards).toBe(0);

    // Verify HowItWorks mobile step pills
    await howItWorks.scrollIntoViewIfNeeded();
    await expect(howItWorks.getByRole("button", { name: "02 Match" })).toBeVisible();

    // Verify ProductShowcase mobile compact mode & Pipeline stage pills
    await showcase.scrollIntoViewIfNeeded();
    await showcase.getByRole("button", { name: "Job Discovery" }).click();
    await expect(showcase.getByRole("button", { name: /Show 2 more preview roles/i })).toBeVisible();
    await showcase.getByRole("button", { name: "Pipeline CRM" }).click();
    await expect(showcase.getByRole("button", { name: /^Interviewing/ })).toBeVisible();

    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(mobileOverflow).toBe(false);

    // Smallest phone viewport check (320×568)
    await page.setViewportSize({ width: 320, height: 568 });
    const smallMobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(smallMobileOverflow).toBe(false);

    expect(pageErrors).toEqual([]);
  });
});
