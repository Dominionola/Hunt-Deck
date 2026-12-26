import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseWwrFeed, splitWwrTitle } from "../../src/services/jobs/adapters/weWorkRemotelyAdapter";

const fixture = `<?xml version="1.0"?><rss><channel>
<item>
  <title>OKX: Institutional Relationship Management</title>
  <link>https://weworkremotely.com/remote-jobs/okx/institutional-relationship-management</link>
  <guid>https://weworkremotely.com/remote-jobs/okx/institutional-relationship-management</guid>
  <pubDate>Mon, 22 Dec 2026 10:00:00 GMT</pubDate>
  <description>&lt;p&gt;Drive institutional partnerships worldwide.&lt;/p&gt;</description>
  <category>Business</category>
  <region>Anywhere in the World</region>
</item>
<item>
  <title>Senior React Engineer, Growth: Core Platform: Team</title>
  <link>https://weworkremotely.com/remote-jobs/acme/senior-react-engineer</link>
  <guid>https://weworkremotely.com/remote-jobs/acme/senior-react-engineer</guid>
  <pubDate>Sun, 21 Dec 2026 09:00:00 GMT</pubDate>
  <description><![CDATA[<p>Build React platforms for growth.</p>]]></description>
  <category>Programming</category>
  <region>Worldwide</region>
</item>
<item><title>Broken</title></item>
</channel></rss>`;

describe("splitWwrTitle", () => {
  it("splits bounded company prefixes only", () => {
    assert.deepEqual(splitWwrTitle("OKX: Institutional Relationship Management"), {
      company: "OKX",
      title: "Institutional Relationship Management",
    });
    assert.equal(splitWwrTitle("Senior React Engineer, Growth: Core Platform").company, null);
  });
});

describe("parseWwrFeed", () => {
  it("parses items, dedupes, and skips broken entries", () => {
    const jobs = parseWwrFeed(fixture);
    assert.equal(jobs.length, 2);
    assert.equal(jobs[0]!.company, "OKX");
    assert.equal(jobs[0]!.title, "Institutional Relationship Management");
    assert.equal(jobs[0]!.location, "Anywhere in the World");
    assert.equal(jobs[0]!.remoteType, "REMOTE_ONLY");
    assert.match(jobs[0]!.description, /institutional partnerships/);
    assert.equal(jobs[1]!.company, "We Work Remotely");
  });
});
