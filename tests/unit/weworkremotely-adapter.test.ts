import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseWwrFeed, pickDirectPostingUrl, splitWwrTitle } from "../../src/services/jobs/adapters/weWorkRemotelyAdapter";
import { applyLinkLabel, getJobBoardSource } from "../../src/services/jobs/applySource";

const board = "https://weworkremotely.com/remote-jobs/okx/institutional-relationship-management";

const fixture = `<?xml version="1.0"?><rss><channel>
<item>
  <title>OKX: Institutional Relationship Management</title>
  <link>${board}</link>
  <guid>${board}</guid>
  <pubDate>Mon, 22 Dec 2026 10:00:00 GMT</pubDate>
  <description>&lt;p&gt;Drive institutional partnerships worldwide.&lt;/p&gt;&lt;p&gt;&lt;strong&gt;To apply:&lt;/strong&gt; &lt;a href="${board}?utm_source=rss"&gt;${board}&lt;/a&gt;&lt;/p&gt;</description>
  <category>Business</category>
  <region>Anywhere in the World</region>
</item>
<item>
  <title>garden3d: Motion Designer</title>
  <link>https://weworkremotely.com/remote-jobs/garden3d-motion-designer</link>
  <guid>https://weworkremotely.com/remote-jobs/garden3d-motion-designer</guid>
  <pubDate>Sun, 21 Dec 2026 09:00:00 GMT</pubDate>
  <description>&lt;p&gt;Animate everything we ship. &lt;a href="https://garden3d.notion.site/Motion-Designer-439131"&gt;Original job posting link&lt;/a&gt;&lt;/p&gt;</description>
  <category>Design</category>
  <region>Worldwide</region>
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

describe("pickDirectPostingUrl", () => {
  it("prefers an explicit original-job-posting link and ignores the WWR self-link", () => {
    const html = `<p><a href="https://weworkremotely.com/remote-jobs/x">To apply</a> <a href="https://garden3d.notion.site/Motion-Designer-439131">Original job posting link</a></p>`;
    assert.equal(pickDirectPostingUrl(html), "https://garden3d.notion.site/Motion-Designer-439131");
  });

  it("accepts ATS postings and rejects generic careers indexes", () => {
    assert.equal(
      pickDirectPostingUrl(`<a href="https://boards.greenhouse.io/acme/jobs/123">Apply now</a>`),
      "https://boards.greenhouse.io/acme/jobs/123"
    );
    assert.equal(pickDirectPostingUrl(`<a href="https://www.redditinc.com/careers/">Careers</a>`), null);
  });

  it("returns null when only the WWR listing exists", () => {
    assert.equal(pickDirectPostingUrl(`<a href="https://weworkremotely.com/remote-jobs/x">https://weworkremotely.com/remote-jobs/x</a>`), null);
  });
});

describe("parseWwrFeed", () => {
  it("falls back to the WWR listing when no direct posting link exists", () => {
    const jobs = parseWwrFeed(fixture);
    assert.equal(jobs.length, 3);
    assert.equal(jobs[0]!.company, "OKX");
    assert.equal(jobs[0]!.title, "Institutional Relationship Management");
    assert.equal(jobs[0]!.applicationUrl, board);
    assert.equal(jobs[0]!.location, "Anywhere in the World");
    assert.equal(jobs[0]!.remoteType, "REMOTE_ONLY");
  });

  it("uses the direct employer posting link when the item carries one", () => {
    const jobs = parseWwrFeed(fixture);
    assert.equal(jobs[1]!.applicationUrl, "https://garden3d.notion.site/Motion-Designer-439131");
    assert.equal(jobs[2]!.company, "We Work Remotely");
  });
});

describe("applySource labels", () => {
  it("labels job-board links honestly and leaves direct links to the fallback", () => {
    assert.equal(getJobBoardSource(board), "We Work Remotely");
    assert.equal(applyLinkLabel(board, "View posting"), "Apply on We Work Remotely");
    assert.equal(applyLinkLabel("https://boards.greenhouse.io/acme/jobs/123", "View posting"), "View posting");
  });
});
