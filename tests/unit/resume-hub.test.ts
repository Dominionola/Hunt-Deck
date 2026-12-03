import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { countQuantifiedBullets } from "../../src/services/tailor/loadResumeHub";

describe("countQuantifiedBullets", () => {
  it("counts bullets containing metrics vs unquantified bullets", () => {
    const res = countQuantifiedBullets({
      fullName: "Ada Lovelace",
      skills: ["TypeScript"],
      experience: [
        {
          company: "Acme",
          title: "Engineer",
          startDate: "Jan 2023",
          isCurrent: true,
          bullets: [
            "Reduced API latency by 42% across checkout endpoints.",
            "Worked on frontend components with the product team.",
            "Served 120k monthly active users with 99.9% uptime.",
          ],
        },
      ],
      education: [],
      projects: [],
    });

    assert.equal(res.totalBullets, 3);
    assert.equal(res.quantifiedBullets, 2);
  });
});
