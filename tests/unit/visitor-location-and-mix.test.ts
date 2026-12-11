import assert from "node:assert/strict";
import test from "node:test";
import { jobQuerySchema } from "@/lib/validations/job";
import { buildRegionPrismaWhere } from "@/services/jobs/regionFilter";
import {
  extractClientIp,
  isPublicIpAddress,
  resolveVisitorLocation,
} from "@/services/jobs/visitorLocation";

test("visitorLocation prioritizes Cloudflare/Vercel edge geo headers", async () => {
  const req = new Request("https://hunt-deck.test/api/locations/detect", {
    headers: {
      "cf-ipcountry": "NG",
      "cf-ipcity": "Lagos",
    },
  });

  const loc = await resolveVisitorLocation(req, "America/New_York");
  assert.equal(loc.city, "Lagos");
  assert.equal(loc.countryCode, "NG");
  assert.equal(loc.regionScope, "EMEA");
  assert.equal(loc.source, "edge");
});

test("visitorLocation skips private/localhost IPs and resolves timezone fallback", async () => {
  assert.equal(isPublicIpAddress("127.0.0.1"), false);
  assert.equal(isPublicIpAddress("192.168.1.4"), false);
  assert.equal(isPublicIpAddress("::1"), false);
  assert.equal(isPublicIpAddress("102.89.32.10"), true);

  const req = new Request("http://localhost:3000/api/locations/detect", {
    headers: { "x-forwarded-for": "127.0.0.1" },
  });
  assert.equal(extractClientIp(req.headers), null);

  const loc = await resolveVisitorLocation(req, "Africa/Lagos");
  assert.equal(loc.city, "Lagos");
  assert.equal(loc.country, "Nigeria");
  assert.equal(loc.regionScope, "EMEA");
  assert.equal(loc.source, "timezone");
});

test("visitorLocation uses public IP lookup when no edge headers exist", async () => {
  const req = new Request("https://hunt-deck.test/api/locations/detect", {
    headers: { "x-forwarded-for": "102.89.32.11" },
  });

  const loc = await resolveVisitorLocation(req, null, async () =>
    new Response(
      JSON.stringify({
        success: true,
        city: "London",
        country: "United Kingdom",
        country_code: "GB",
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    )
  );

  assert.equal(loc.city, "London");
  assert.equal(loc.countryCode, "GB");
  assert.equal(loc.regionScope, "EMEA");
  assert.equal(loc.source, "ip");
});

test("jobQuerySchema validates mix=local_remote and regionFilter excludes US-only roles", () => {
  const parsed = jobQuerySchema.parse({
    limit: "6",
    page: "1",
    mix: "local_remote",
    localLocation: "Lagos",
    regionScope: "EMEA",
  });
  assert.equal(parsed.mix, "local_remote");
  assert.equal(parsed.localLocation, "Lagos");

  const emeaWhere = buildRegionPrismaWhere("EMEA");
  const serialized = JSON.stringify(emeaWhere);
  assert.ok(serialized.includes("U.S.A Only"));
  assert.ok(serialized.includes("US Only"));
});
