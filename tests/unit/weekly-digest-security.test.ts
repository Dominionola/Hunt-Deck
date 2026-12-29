import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDigestOwnerId,
  escapeHtml,
  generateWeeklyDigestHtml,
  generateWeeklyDigestText,
  getAppBaseUrl,
  safeApplicationUrl,
  type WeeklyDigestData,
} from "../../src/services/email/weeklyDigest";
import { sendTransactionalEmailSchema } from "../../src/services/email/resendAdapter";

function makeDigest(overrides: Partial<WeeklyDigestData> = {}): WeeklyDigestData {
  const weekStart = new Date("2026-12-13T00:00:00.000Z");
  const weekEnd = new Date("2026-12-20T00:00:00.000Z");
  return {
    userId: "user_1",
    userEmail: "candidate@example.com",
    userName: "Ada",
    weekStart,
    weekEnd,
    jobs: [
      {
        id: "job_1",
        company: "Acme",
        title: "Engineer",
        location: "Remote",
        remoteType: "REMOTE_ONLY",
        salaryMin: 100000,
        salaryMax: 150000,
        applicationUrl: "https://jobs.example.com/apply?role=eng",
        postedAt: new Date("2026-12-14T00:00:00.000Z"),
        savedAt: new Date("2026-12-14T00:00:00.000Z"),
      },
    ],
    ...overrides,
  };
}

test("weekly digest HTML escapes untrusted job and profile values", () => {
  const digest = makeDigest({
    userName: '<img src=x onerror="alert(1)">',
    jobs: [
      {
        ...makeDigest().jobs[0],
        id: 'job" onclick="evil',
        title: "<script>alert('title')</script> Engineer",
        company: "<b>Acme</b> & Sons",
        location: "<svg onload=alert(1)>",
        applicationUrl: "javascript:alert(document.cookie)",
      },
    ],
  });

  const html = generateWeeklyDigestHtml(digest);

  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("<svg"));
  assert.ok(!html.includes("<b>Acme</b>"));
  assert.ok(!html.includes("javascript:"));
  assert.ok(!html.includes('onclick="evil'));
  assert.ok(html.includes("&lt;script&gt;alert(&#39;title&#39;)&lt;/script&gt; Engineer"));
  assert.ok(html.includes("&lt;b&gt;Acme&lt;/b&gt; &amp; Sons"));
  assert.ok(html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
  assert.ok(html.includes("job%22%20onclick%3D%22evil"));
  assert.ok(!html.includes("Apply on Company Site"));
  assert.ok(html.includes("View in Hunt Deck"));
});

test("weekly digest HTML safely renders HTTP(S) application links", () => {
  const digest = makeDigest({
    jobs: [
      {
        ...makeDigest().jobs[0],
        applicationUrl: 'https://jobs.example.com/apply?role=eng&ref="><script>alert(1)</script>',
      },
    ],
  });

  const html = generateWeeklyDigestHtml(digest);

  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("Apply on Company Site"));
  assert.ok(html.includes("https://jobs.example.com/apply?role=eng&amp;ref="));
});

test("weekly digest plain text omits unsafe application links", () => {
  const digest = makeDigest({
    jobs: [
      {
        ...makeDigest().jobs[0],
        applicationUrl: "data:text/html,<script>alert(1)</script>",
      },
    ],
  });

  const text = generateWeeklyDigestText(digest);

  assert.ok(!text.includes("data:text/html"));
  assert.ok(!text.includes("Apply:"));
  assert.ok(text.includes("Track in Hunt Deck:"));
});

test("safeApplicationUrl allows only absolute HTTP(S) URLs without credentials", () => {
  assert.equal(safeApplicationUrl("javascript:alert(1)"), null);
  assert.equal(safeApplicationUrl("data:text/html,hello"), null);
  assert.equal(safeApplicationUrl("mailto:jobs@example.com"), null);
  assert.equal(safeApplicationUrl("https://user:pass@example.com/apply"), null);
  assert.equal(safeApplicationUrl("https://jobs.example.com/apply"), "https://jobs.example.com/apply");
  assert.equal(safeApplicationUrl("http://localhost:3000/apply"), "http://localhost:3000/apply");
});

test("getAppBaseUrl rejects unsafe or malformed configured origins", () => {
  const previous = process.env.NEXT_PUBLIC_APP_URL;
  try {
    process.env.NEXT_PUBLIC_APP_URL = "javascript:alert(1)";
    assert.equal(getAppBaseUrl(), "https://huntdeck.app");

    process.env.NEXT_PUBLIC_APP_URL = "https://user:pass@app.example.com";
    assert.equal(getAppBaseUrl(), "https://huntdeck.app");

    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com/base/?next=evil#fragment";
    assert.equal(getAppBaseUrl(), "https://app.example.com/base");
  } finally {
    if (previous === undefined) {
      delete process.env.NEXT_PUBLIC_APP_URL;
    } else {
      process.env.NEXT_PUBLIC_APP_URL = previous;
    }
  }
});

test("escapeHtml encodes all HTML-sensitive characters", () => {
  assert.equal(escapeHtml(`<&>"'`), "&lt;&amp;&gt;&quot;&#39;");
});

test("buildDigestOwnerId produces an adapter-valid ownerId without colons", () => {
  const ownerId = buildDigestOwnerId("cmy8el2rz:0000/test");
  assert.equal(ownerId, "digest_cmy8el2rz_0000_test");
  const parsed = sendTransactionalEmailSchema.safeParse({
    ownerId,
    to: "candidate@example.com",
    subject: "Weekly Opportunities",
    html: "<p>Roles</p>",
    text: "Roles",
    idempotencyKey: "weekly_digest:user_1:2026-12-28",
    headers: { "List-Unsubscribe": "<https://huntdeck.app/dashboard/jobs>" },
  });
  assert.equal(parsed.success, true);
});
