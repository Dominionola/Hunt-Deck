/**
 * Africa hiring directory source registry (CSV ids 54-120).
 *
 * Durable record of every employer evaluated for ingestion: canonical
 * board/API URL (where reverse-engineering found one), hookup path, and
 * status — so future work never redoes discovery from scratch. Keep this
 * in sync when a source is hooked up (schedule/curated entry) or blocked.
 *
 * status:
 *  - "scheduled": refreshes automatically via job_source_schedules
 *  - "scheduled-blocked": scheduled, but the source rejects server fetches (HTTP 429)
 *  - "in-db": roles in DB via a working prod path, not yet scheduled
 *  - "api-discovered": public API/board located, adapter not built yet
 *  - "browser-harvested": roles in DB from a one-off browser capture; not refreshable server-side
 *  - "blocked": bot protection / origin errors server-side (browser may pass)
 *  - "dead": URL/domain no longer valid (404, parked, upstream down)
 *  - "not-solved": reachable, but extraction/API not yet identified
 */

export type SourceRegistryStatus =
  | "scheduled"
  | "scheduled-blocked"
  | "in-db"
  | "api-discovered"
  | "browser-harvested"
  | "blocked"
  | "dead"
  | "not-solved";

export interface SourceRegistryEntry {
  id: number;
  name: string;
  /** URL as listed in the CSV directory. */
  url: string;
  /** Canonical board/API/search URL to scrape or schedule (when different). */
  canonicalUrl?: string;
  status: SourceRegistryStatus;
  note?: string;
}

export const AFRICA_DIRECTORY_SOURCES: SourceRegistryEntry[] = [
  { id: 54, name: "Carbon", url: "https://ng.getcarbon.co/careers", canonicalUrl: "https://careers.getcarbon.co/careers", status: "scheduled", note: "carbon-api adapter (/api/recruitment/jobs)" },
  { id: 55, name: "FairMoney", url: "https://fairmoney.io/careers", status: "dead", note: "CSV URL returns a real 404; actual careers URL unknown" },
  { id: 56, name: "Remita (SystemSpecs)", url: "https://systemspecs.com.ng/careers", status: "not-solved", note: "404 at /careers; WordPress with no job post type found" },
  { id: 57, name: "MAX (Metro Africa Xpress)", url: "https://www.maxdrive.ai/careers", canonicalUrl: "https://maxdrive.careers-page.com/", status: "scheduled", note: "Manatal board via detail-links" },
  { id: 58, name: "Nomba", url: "https://nomba.com/careers", canonicalUrl: "https://nomba.zohorecruit.com/jobs/Careers", status: "scheduled", note: "zoho-embedded adapter (#jobs JSON)" },
  { id: 59, name: "Renmoney", url: "https://www.renmoney.com/careers", status: "dead", note: "Origin down (Cloudflare 522) even in real browser" },
  { id: 60, name: "Helium Health", url: "https://heliumhealth.com/careers", status: "scheduled", note: "WP-REST app_career type works direct; safe-fetcher page fetch times out" },
  { id: 61, name: "Syndicate Bio", url: "https://syndicatebio.com/careers", status: "dead", note: "404; no WP-REST" },
  { id: 62, name: "Beacon Power Services", url: "https://www.beaconpowerservices.com/careers", status: "dead", note: "404; no WP-REST" },
  { id: 63, name: "Zipline", url: "https://www.flyzipline.com/careers", status: "not-solved", note: "Next.js; 'See open roles' target/API not yet captured" },
  { id: 64, name: "Nala", url: "https://www.nala.com/careers", status: "dead", note: "Redirects to deleted/private Notion page" },
  { id: 65, name: "Workpay", url: "https://www.myworkpay.com/careers", canonicalUrl: "https://workpay-2.careers-page.com/", status: "scheduled", note: "Manatal board via detail-links" },
  { id: 66, name: "Kopo Kopo", url: "https://kopokopo.co.ke/careers", status: "not-solved", note: "WP site, no job post type; careers page lists no anchors" },
  { id: 67, name: "Roam", url: "https://www.roam-electric.com/careers", status: "scheduled" },
  { id: 68, name: "Ilara Health", url: "https://www.ilarahealth.com/careers", status: "dead", note: "404 / WP-REST 403" },
  { id: 69, name: "Fuzu", url: "https://www.fuzu.com/careers", status: "blocked", note: "Cloudflare challenge server-side; real browser passes" },
  { id: 70, name: "Watu Credit", url: "https://watuafrica.com/careers", status: "scheduled", note: "wp-rest adapter (jobs type on watuafrica.com origin)" },
  { id: 71, name: "Living Goods", url: "https://livinggoods.org/careers", status: "not-solved", note: "WP site, no job post type found" },
  { id: 72, name: "4G Capital", url: "https://www.4g-capital.com/careers", status: "dead", note: "404; no WP-REST" },
  { id: 73, name: "Britam", url: "https://www.britam.com/careers", canonicalUrl: "https://britam.taleo.net/careersection/ke/jobsearch.ftl", status: "browser-harvested", note: "Taleo searchjobs API session-bound (500 server-side); 7 roles harvested via browser DOM" },
  { id: 74, name: "I&M Bank Group", url: "https://www.imbankgroup.com/ke/careers", status: "blocked", note: "HTTP 403 server-side" },
  { id: 75, name: "Canonical", url: "https://canonical.com/careers", canonicalUrl: "https://job-boards.greenhouse.io/canonical", status: "scheduled", note: "ats-board strategy via embedded Greenhouse board" },
  { id: 76, name: "Farmerline", url: "https://farmerline.co/careers", status: "scheduled", note: "detail-links (2 roles)" },
  { id: 77, name: "Jetstream Africa", url: "https://www.jetstreamafrica.com/careers", status: "dead", note: "404; no WP-REST" },
  { id: 78, name: "OZÉ", url: "https://www.oze.guru/careers", status: "not-solved", note: "WP site, no job post type found" },
  { id: 79, name: "KudiGo", url: "https://kudigo.com", status: "dead", note: "Domain now parked (slot site)" },
  { id: 80, name: "AgroCenta", url: "https://agrocenta.com", canonicalUrl: "https://agrocenta.com/careers.html", status: "scheduled", note: "Static page via AI fallback" },
  { id: 81, name: "Kudi Systems", url: "https://www.kudisystems.com", status: "blocked", note: "Cloudflare challenge server-side" },
  { id: 82, name: "DreamOval", url: "https://dreamoval.com/careers", status: "blocked", note: "HTTP 403 server-side" },
  { id: 83, name: "Aya Data", url: "https://www.ayadata.ai/careers", status: "dead", note: "404 + Cloudflare challenge" },
  { id: 84, name: "Discovery Limited", url: "https://www.discovery.co.za/corporate/careers", canonicalUrl: "https://careers.discovery.co.za/search/?createNewAlert=false&q=&locationsearch=", status: "scheduled", note: "SF RMK search page via detail-links" },
  { id: 85, name: "Capitec Bank", url: "https://www.capitecbank.co.za/about-us/careers", canonicalUrl: "https://careers.capitecbank.co.za/search/", status: "scheduled", note: "SF RMK search page via detail-links" },
  { id: 86, name: "Standard Bank Group", url: "https://www.standardbank.com/sbg/standard-bank-group/careers", status: "scheduled", note: "detail-links (2 roles)" },
  { id: 87, name: "FirstRand / FNB", url: "https://www.firstrand.co.za/careers", status: "not-solved", note: "Server fetch TLS errors locally; needs browser capture" },
  { id: 88, name: "Nedbank", url: "https://www.nedbank.co.za/content/nedbank/desktop/gt/en/careers.html", canonicalUrl: "https://jobs.nedbank.co.za/search/?createNewAlert=false&q=&locationsearch=", status: "scheduled", note: "SF RMK company C0001228596P via detail-links" },
  { id: 89, name: "Sanlam", url: "https://www.sanlam.com/careers.php", status: "not-solved", note: "Server fetch timeout locally; needs browser capture" },
  { id: 90, name: "Old Mutual", url: "https://www.oldmutual.com/careers", status: "blocked", note: "Workday-backed (pattern detected); server fetch 429 — tenant/site not yet captured" },
  { id: 91, name: "NTT DATA (Dimension Data)", url: "https://www.nttdata.com/global/en/careers", canonicalUrl: "nttglobaldatacenters.wd501.myworkdayjobs.com/External", status: "scheduled", note: "Workday board via admin sources; tenant fetches OK server-side" },
  { id: 92, name: "ShopriteX", url: "https://www.shopriteholdings.co.za/careers.html", status: "blocked", note: "HTTP 403 server-side" },
  { id: 93, name: "Stitch", url: "https://www.stitch.money/careers", status: "not-solved", note: "Careers page shows mailto only; no open listings observed" },
  { id: 94, name: "Peach Payments", url: "https://www.peachpayments.com/careers", status: "scheduled", note: "embedded-script strategy" },
  { id: 95, name: "VALR", url: "https://www.valr.com/careers", status: "not-solved", note: "DNS ENOTFOUND from this network; needs browser capture" },
  { id: 96, name: "Turing", url: "https://www.turing.com/jobs", canonicalUrl: "https://job-boards.greenhouse.io/turing", status: "scheduled", note: "Greenhouse board via admin sources" },
  { id: 97, name: "Deel", url: "https://www.deel.com/careers", canonicalUrl: "https://jobs.deel.com/deel/job-details/", status: "api-discovered", note: "219 roles; apply links on jobs.deel.com in RSC payload, cards are click-divs — API not yet captured" },
  { id: 98, name: "Remote", url: "https://remote.com/careers", canonicalUrl: "https://remote.com/openings", status: "api-discovered", note: "SPA listings render titles without anchors; API not yet captured" },
  { id: 99, name: "Airtel Africa", url: "https://airtel.africa/careers", status: "dead", note: "404 at CSV URL" },
  { id: 100, name: "Bolt", url: "https://bolt.eu/en/careers", canonicalUrl: "https://bolt.eu/en/careers/positions/", status: "scheduled", note: "Positions listing via detail-links" },
  { id: 101, name: "Microsoft (Africa Dev. Centre)", url: "https://careers.microsoft.com", status: "not-solved", note: "Phenom v2 site; search page/API not yet captured" },
  { id: 102, name: "Google (Sub-Saharan Africa)", url: "https://www.google.com/about/careers/applications", canonicalUrl: "https://www.google.com/about/careers/applications/jobs/results", status: "not-solved", note: "Bloom SPA (2,438 jobs); API not yet captured" },
  { id: 103, name: "Amazon / AWS Africa", url: "https://www.amazon.jobs", canonicalUrl: "https://atoz.amazon/apis/AmazonJobsJobseekerBFF/api/v1/search/mobile", status: "api-discovered", note: "BFF POST works unauthenticated (found=10000); no description/URL fields, pagination body unknown — adapter deferred" },
  { id: 104, name: "Unilever Africa", url: "https://careers.unilever.com", canonicalUrl: "unilever.wd3.myworkdayjobs.com/Unilever_Experienced_Professionals", status: "scheduled", note: "Workday board scheduled but tenant 429s server fetches; page schedule (careers.unilever.com) refreshes the 12 DB roles via detail-links" },
  { id: 105, name: "PwC Africa", url: "https://www.pwc.com/gx/en/careers.html", status: "not-solved", note: "AI fallback found 0; needs browser capture" },
  { id: 106, name: "Deloitte Africa", url: "https://www2.deloitte.com/za/en/careers.html", status: "scheduled", note: "detail-links (2 roles)" },
  { id: 107, name: "KPMG Africa", url: "https://kpmg.com/xx/en/home/careers.html", status: "scheduled", note: "detail-links (1 role)" },
  { id: 108, name: "EY (Ernst & Young) Africa", url: "https://www.ey.com/en_za/careers", status: "scheduled", note: "detail-links (1 role)" },
  { id: 109, name: "Dangote Group", url: "https://www.dangote.com/careers", status: "not-solved", note: "Server fetch timeout locally; needs browser capture" },
  { id: 110, name: "Access Bank Group", url: "https://www.accessbankplc.com/careers", status: "scheduled", note: "detail-links (1 role)" },
  { id: 111, name: "GTCO (Guaranty Trust)", url: "https://www.gtcoplc.com/careers", status: "dead", note: "404 at CSV URL" },
  { id: 112, name: "Zenith Bank", url: "https://www.zenithbank.com/careers", status: "not-solved", note: "Informational page only; jobs portal not located" },
  { id: 113, name: "Ecobank Transnational", url: "https://ecobank.com/group/careers", status: "dead", note: "Redirects to personal banking; too many redirects server-side" },
  { id: 114, name: "Equity Group Holdings", url: "https://equitygroupholdings.com/careers", status: "blocked", note: "HTTP 403 server-side" },
  { id: 115, name: "KCB Group", url: "https://ke.kcbgroup.com/about-us/careers", status: "blocked", note: "HTTP 403 server-side" },
  { id: 116, name: "Diageo / EABL", url: "https://www.diageo.com/en/careers", canonicalUrl: "diageo.wd3.myworkdayjobs.com/Diageo_Careers", status: "scheduled-blocked", note: "Workday tenant 429s server fetches (residential + Fly)" },
  { id: 117, name: "Absa Group", url: "https://www.absa.africa/absaafrica/careers", canonicalUrl: "absa.wd3.myworkdayjobs.com/ABSAcareersite", status: "scheduled-blocked", note: "Workday tenant 429s server fetches (residential + Fly)" },
  { id: 118, name: "Sasol", url: "https://www.sasol.com/careers", status: "not-solved", note: "AI fallback found 0; needs browser capture" },
  { id: 119, name: "Shell Companies in Africa", url: "https://www.shell.com/careers.html", status: "not-solved", note: "AI fallback found 0; needs browser capture" },
  { id: 120, name: "TotalEnergies Africa", url: "https://jobs.totalenergies.com", status: "not-solved", note: "AI fallback found 0; needs browser capture" },
];
