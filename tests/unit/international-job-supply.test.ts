import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { remoteFeedProviderSchema } from "../../src/lib/validations/remoteFeeds";
import { normalizeArbeitnowItem } from "../../src/services/jobs/adapters/arbeitnowAdapter";
import { normalizeRemotiveItem } from "../../src/services/jobs/adapters/remotiveAdapter";
import {
  normalizeRecruiteeOffer,
  normalizeSmartRecruitersJob,
  normalizeWorkableJob,
} from "../../src/services/jobs/adapters/internationalAtsAdapters";
import { ingestionSourceSchema } from "../../src/lib/validations/jobIngestion";
import { BoardRequestError, fetchPublicBoard } from "../../src/services/jobs/adapters/publicBoard";

describe("remoteFeedProviderSchema", () => {
  it("accepts arbeitnow and remotive alongside himalayas and jobicy", () => {
    assert.equal(remoteFeedProviderSchema.safeParse("arbeitnow").success, true);
    assert.equal(remoteFeedProviderSchema.safeParse("remotive").success, true);
    assert.equal(remoteFeedProviderSchema.safeParse("himalayas").success, true);
    assert.equal(remoteFeedProviderSchema.safeParse("jobicy").success, true);
  });
});

describe("international & non-tech feed normalizers", () => {
  it("normalizes an Arbeitnow job item", () => {
    const item = normalizeArbeitnowItem({
      slug: "ops-manager-berlin",
      company_name: "EuroLogistics",
      title: "Operations Manager",
      description: "<p>Lead daily fulfillment operations across Germany and EU hubs.</p>",
      remote: false,
      url: "https://www.arbeitnow.com/jobs/ops-manager-berlin",
      location: "Berlin, Germany",
      created_at: 1733000000,
    });
    assert.ok(item);
    assert.equal(item.provider, "arbeitnow");
    assert.equal(item.location, "Berlin, Germany");
    assert.equal(item.remoteType, "ANY");
  });

  it("normalizes a Remotive job item", () => {
    const item = normalizeRemotiveItem({
      id: 9812,
      url: "https://remotive.com/remote-jobs/marketing/growth-lead-9812",
      title: "Growth Marketing Lead",
      company_name: "FlowCraft",
      category: "Marketing",
      candidate_required_location: "Worldwide",
      publication_date: "2026-12-01T10:00:00",
      description: "<p>Own lifecycle marketing and international acquisition campaigns globally.</p>",
    });
    assert.ok(item);
    assert.equal(item.provider, "remotive");
    assert.equal(item.remoteType, "REMOTE_ONLY");
    assert.equal(item.location, "Worldwide");
  });
});

describe("SMB & international ATS adapters", () => {
  it("normalizes Workable, SmartRecruiters, and Recruitee postings", () => {
    const workable = normalizeWorkableJob(
      {
        shortcode: "ABC123",
        title: "Finance Controller",
        remote: false,
        workplace: "hybrid",
        location: { city: "Lagos", country: "Nigeria" },
        department: ["Finance"],
      },
      "paystack-demo"
    );
    assert.ok(workable);
    assert.equal(workable.remoteType, "HYBRID");
    assert.equal(workable.location, "Lagos, Nigeria");
    assert.equal(workable.atsPlatform, "WORKABLE");

    const sr = normalizeSmartRecruitersJob(
      {
        id: "sr-42",
        name: "Customer Success Lead",
        company: { name: "GlobalPay" },
        location: { city: "London", country: "gb", remote: true },
      },
      "globalpay"
    );
    assert.ok(sr);
    assert.equal(sr.remoteType, "REMOTE_ONLY");
    assert.equal(sr.location, "London, GB");
    assert.equal(sr.atsPlatform, "SMARTRECRUITERS");

    const recruitee = normalizeRecruiteeOffer(
      {
        id: 55,
        title: "Product Designer",
        description: "<p>Design mobile banking experiences across Africa.</p>",
        location: "Nairobi, Kenya",
        remote: false,
        hybrid: true,
      },
      "kopo"
    );
    assert.ok(recruitee);
    assert.equal(recruitee.remoteType, "HYBRID");
    assert.equal(recruitee.location, "Nairobi, Kenya");
    assert.equal(recruitee.atsPlatform, "RECRUITEE");
  });
});

describe("ingestionSourceSchema international platforms", () => {
  it("accepts Workable, SmartRecruiters, and Recruitee boards", () => {
    for (const platform of ["WORKABLE", "SMARTRECRUITERS", "RECRUITEE"] as const) {
      const parsed = ingestionSourceSchema.safeParse({ platform, board: "acme-corp" });
      assert.equal(parsed.success, true, platform);
    }
    assert.equal(ingestionSourceSchema.safeParse({ platform: "WORKABLE", board: "Acme Corp" }).success, false);
  });
});

describe("fetchPublicBoard dispatch", () => {
  const respond = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

  it("fetches a Workable board as one terminal batch", async () => {
    const requested: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      requested.push(String(input));
      return respond({ results: [{ shortcode: "S1", title: "Operations Lead", location: { city: "Lagos", country: "NG" }, department: ["Ops"] }] });
    };
    const batch = await fetchPublicBoard({ platform: "WORKABLE", board: "acme" }, fakeFetch);
    assert.equal(requested.length, 1);
    assert.match(requested[0], /^https:\/\/apply\.workable\.com\/api\/v3\/accounts\/acme\/jobs$/);
    assert.equal(batch.jobs.length, 1);
    assert.equal(batch.jobs[0].atsPlatform, "WORKABLE");
    assert.equal(batch.incomplete, false);
    assert.equal(batch.nextOffset, null);
  });

  it("fetches a Recruitee board from its subdomain", async () => {
    const requested: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      requested.push(String(input));
      return respond({ offers: [{ id: 7, title: "Product Designer", description: "Design mobile banking experiences across Africa." }] });
    };
    const batch = await fetchPublicBoard({ platform: "RECRUITEE", board: "kopo" }, fakeFetch);
    assert.match(requested[0], /^https:\/\/kopo\.recruitee\.com\/api\/offers\/$/);
    assert.equal(batch.jobs[0].atsPlatform, "RECRUITEE");
  });

  it("rejects a continuation offset for single-page boards", async () => {
    const fakeFetch: typeof fetch = async () => respond({ results: [] });
    await assert.rejects(fetchPublicBoard({ platform: "WORKABLE", board: "acme" }, fakeFetch, 200), BoardRequestError);
  });
});
