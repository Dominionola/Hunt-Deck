import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { directoryRowToEnriched, mergeContacts, toDirectoryRow } from "../../src/services/contacts/contactDirectoryService";
import type { EnrichedContact } from "../../src/services/contacts/contactIntelligenceService";
import {
  buildPeopleSearchShortcuts,
  extractCleanRoleFocus,
  parseLinkedInSnippet,
  tregPersonMatchesCompany,
} from "../../src/services/contacts/linkedInDiscovery";
import type { CompanyContact } from "@prisma/client";

function contact(partial: Partial<EnrichedContact>): EnrichedContact {
  return {
    id: "c1",
    fullName: "Jane Doe",
    title: "Engineering Manager",
    companyName: "Acme",
    linkedinUrl: "https://www.linkedin.com/in/janedoe",
    roleType: "hiring_manager",
    department: "Engineering",
    summarySnippet: "",
    email: "jane.doe@acme.com",
    emailPatternUsed: "{first}.{last}",
    confidenceTier: "unverified",
    confidenceScore: 62,
    source: "pattern_inferred",
    isDismissed: false,
    ...partial,
  };
}

describe("toDirectoryRow", () => {
  it("maps pattern-inferred contacts to LINKEDIN/unverified", () => {
    const row = toDirectoryRow(contact({}), "Acme");
    assert.ok(row);
    assert.equal(row.source, "LINKEDIN");
    assert.equal(row.verified, false);
    assert.equal(row.email, "jane.doe@acme.com");
    assert.equal(row.emailConfidence, 62);
  });

  it("marks only JD-printed emails as verified DIRECT", () => {
    const row = toDirectoryRow(contact({ source: "job_description", confidenceTier: "verified" }), "Acme");
    assert.equal(row?.source, "DIRECT");
    assert.equal(row?.verified, true);
  });

  it("nulls placeholder emails and rejects nameless rows", () => {
    const row = toDirectoryRow(contact({ email: "Not provided" }), "Acme");
    assert.equal(row?.email, null);
    assert.equal(row?.emailConfidence, null);
    assert.equal(toDirectoryRow(contact({ fullName: "  " }), "Acme"), null);
  });
});

describe("directoryRowToEnriched + mergeContacts", () => {
  const savedRow: CompanyContact = {
    id: "row1",
    companyName: "Acme",
    fullName: "Jane Doe",
    title: "Engineering Manager",
    email: "jane.doe@acme.com",
    emailConfidence: 62,
    linkedinUrl: "https://www.linkedin.com/in/janedoe",
    department: "Engineering",
    source: "LINKEDIN",
    verified: false,
    createdAt: new Date(),
  };

  it("round-trips a saved row with the saved flag", () => {
    const enriched = directoryRowToEnriched(savedRow);
    assert.equal(enriched.saved, true);
    assert.equal(enriched.id, "saved-row1");
  });

  it("marks fresh duplicates as saved and appends saved-only contacts", () => {
    const saved = directoryRowToEnriched(savedRow);
    const otherSaved = directoryRowToEnriched({ ...savedRow, id: "row2", fullName: "John Smith", title: "CTO" });
    const merged = mergeContacts([saved, otherSaved], [contact({})]);
    assert.equal(merged.length, 2);
    assert.equal(merged[0]?.saved, true);
    assert.equal(merged[1]?.fullName, "John Smith");
    assert.equal(merged[1]?.saved, true);
  });
});

describe("linkedInDiscovery company verification & query sanitization", () => {
  it("strips parenthetical tech stacks and vendor names from role focus and LinkedIn shortcuts", () => {
    assert.equal(extractCleanRoleFocus("Senior Backend Engineer (Postgres & Supabase)"), "Backend Engineer");
    assert.equal(extractCleanRoleFocus("Staff Frontend Engineer - React / Next.js"), "Frontend Engineer");

    const shortcuts = buildPeopleSearchShortcuts(
      "InstaSupply",
      "Senior Backend Engineer (Postgres & Supabase)"
    );
    assert.equal(shortcuts.length, 3);
    for (const s of shortcuts) {
      assert.ok(!decodeURIComponent(s.linkedInSearchUrl).includes("Supabase"));
      assert.ok(!decodeURIComponent(s.linkedInSearchUrl).includes("Postgres"));
      assert.ok(decodeURIComponent(s.linkedInSearchUrl).includes("InstaSupply"));
    }
  });

  it("rejects Treg results from a third-party vendor mentioned in the job title", () => {
    assert.equal(
      tregPersonMatchesCompany(
        {
          full_name: "Alex Ives",
          title: "Engineering Manager, Multigres Core",
          company: "Supabase",
          company_domain: "supabase.com",
        },
        "InstaSupply",
        "instasupply.ca"
      ),
      false
    );

    assert.equal(
      tregPersonMatchesCompany(
        {
          full_name: "Matt Allen",
          title: "Talent Acquisition - Engineering (Core & Databases)",
          headline: "Talent at Supabase",
        },
        "InstaSupply",
        "instasupply.ca"
      ),
      false
    );

    assert.equal(
      tregPersonMatchesCompany(
        {
          full_name: "Jordan Lee",
          title: "Engineering Manager",
          company_name: "InstaSupply Inc.",
        },
        "InstaSupply",
        "instasupply.ca"
      ),
      true
    );
  });

  it("rejects LinkedIn dork snippets belonging to a different company", () => {
    const wrongCompany = parseLinkedInSnippet(
      {
        title: "Alex Ives - Engineering Manager, Multigres Core - Supabase | LinkedIn",
        link: "https://www.linkedin.com/in/alexives",
        snippet: "Engineering Manager at Supabase working on Postgres.",
        sourceDomain: "linkedin.com",
        isAtsDirect: false,
        isLinkedInProfile: true,
      },
      "InstaSupply"
    );
    assert.equal(wrongCompany, null);

    const rightCompany = parseLinkedInSnippet(
      {
        title: "Jordan Lee - Engineering Manager - InstaSupply | LinkedIn",
        link: "https://www.linkedin.com/in/jordanlee",
        snippet: "Engineering Manager at InstaSupply building backend systems.",
        sourceDomain: "linkedin.com",
        isAtsDirect: false,
        isLinkedInProfile: true,
      },
      "InstaSupply"
    );
    assert.ok(rightCompany);
    assert.equal(rightCompany.fullName, "Jordan Lee");
  });
});
