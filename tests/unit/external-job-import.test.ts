import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  customJobImportSchema,
  externalJobPreviewSchema,
} from "../../src/lib/validations/customJobImport";
import {
  extractJobFromHtml,
  isSafePublicHttpUrl,
} from "../../src/services/jobs/externalJobExtractor";

describe("customJobImport validations", () => {
  it("accepts a valid preview URL", () => {
    const res = externalJobPreviewSchema.safeParse({
      action: "preview",
      url: "https://walkreach.com.ng/careers.html",
    });
    assert.equal(res.success, true);
  });

  it("accepts manual import without a URL when title, company, and description are valid", () => {
    const res = customJobImportSchema.safeParse({
      action: "import",
      url: "",
      title: "Full-Stack Developer",
      company: "WalkReach Solutions",
      location: "Lagos, Nigeria",
      remoteType: "HYBRID",
      description:
        "We are looking for a full-stack developer experienced in Next.js, TypeScript, and PostgreSQL to build scalable digital products.",
    });
    assert.equal(res.success, true);
  });

  it("rejects descriptions shorter than 30 characters", () => {
    const res = customJobImportSchema.safeParse({
      action: "import",
      title: "Engineer",
      company: "Acme",
      description: "Too short",
    });
    assert.equal(res.success, false);
  });
});

describe("isSafePublicHttpUrl", () => {
  it("allows public https and http URLs", () => {
    assert.equal(isSafePublicHttpUrl("https://walkreach.com.ng/careers.html"), true);
    assert.equal(isSafePublicHttpUrl("http://example.com/jobs/1"), true);
  });

  it("blocks localhost, private IPv4, link-local, and non-http protocols", () => {
    assert.equal(isSafePublicHttpUrl("http://localhost:3000/jobs"), false);
    assert.equal(isSafePublicHttpUrl("http://127.0.0.1/admin"), false);
    assert.equal(isSafePublicHttpUrl("http://10.0.0.5/internal"), false);
    assert.equal(isSafePublicHttpUrl("http://192.168.1.1/"), false);
    assert.equal(isSafePublicHttpUrl("http://169.254.169.254/latest/meta-data"), false);
    assert.equal(isSafePublicHttpUrl("file:///etc/passwd"), false);
  });
});

describe("extractJobFromHtml", () => {
  it("extracts structured JobPosting JSON-LD when present", () => {
    const html = `
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "JobPosting",
              "title": "Backend Engineer",
              "hiringOrganization": { "@type": "Organization", "name": "Paystack" },
              "jobLocationType": "TELECOMMUTE",
              "jobLocation": {
                "@type": "Place",
                "address": {
                  "@type": "PostalAddress",
                  "addressLocality": "Lagos",
                  "addressCountry": "NG"
                }
              },
              "description": "<p>Build reliable payment APIs using Node.js and PostgreSQL across Africa.</p>"
            }
          </script>
        </head>
        <body></body>
      </html>
    `;

    const extracted = extractJobFromHtml(html, "https://paystack.com/careers/backend");
    assert.equal(extracted.extractedVia, "json-ld");
    assert.equal(extracted.title, "Backend Engineer");
    assert.equal(extracted.company, "Paystack");
    assert.equal(extracted.location, "Lagos, NG");
    assert.equal(extracted.remoteType, "REMOTE_ONLY");
    assert.ok(extracted.description.includes("Build reliable payment APIs"));
  });

  it("falls back to HTML metadata and readable body text when no JSON-LD exists", () => {
    const html = `
      <html>
        <head>
          <title>Careers at WalkReach</title>
          <meta property="og:site_name" content="WalkReach Solutions" />
        </head>
        <body>
          <main>
            <h1>Software Developer</h1>
            <p>Join our Lagos engineering team to build web and mobile applications for businesses.</p>
          </main>
        </body>
      </html>
    `;

    const extracted = extractJobFromHtml(html, "https://walkreach.com.ng/careers.html");
    assert.equal(extracted.extractedVia, "html-text");
    assert.equal(extracted.title, "Software Developer");
    assert.equal(extracted.company, "WalkReach Solutions");
    assert.ok(extracted.description.includes("Join our Lagos engineering team"));
  });
});
