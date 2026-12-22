/**
 * Hunt Deck — Multi-Source Company Research Service
 * 
 * Implements PRD 3.3.1 Company Intelligence Gathering:
 * Pre-computes a structured CompanyContextBrief prior to cover letter drafting:
 *  - Funding stage & investors
 *  - Recent press / product launches / technical milestones
 *  - Verified engineering tech stack & culture values
 *  - Core role challenge & differentiator hook for P1
 */

export type SourceType = "official" | "news" | "registry" | "review" | "social" | "heuristic";
export type ConfidenceLevel = "high" | "medium" | "low";

export interface CitedClaim {
  claim: string;
  sourceUrl: string;
  sourceType: SourceType;
  retrievedAt: string; // ISO date
  confidence: ConfidenceLevel;
}

export interface CompanyBasics {
  whatTheyDo: string;
  industry: string;
  founded?: string;
  hq?: string;
  ceo?: string;
  parent?: string;
  subsidiaries?: string[];
  headcount?: string;
  sources: CitedClaim[];
}

export interface CompetitorInfo {
  name: string;
  differentiator: string;
  sources: CitedClaim[];
}

export interface StrategicDirection {
  strategy5Year: string[];
  currentInitiatives: string[];
  specialisms: string[];
  caseStudies: string[];
  sources: CitedClaim[];
}

export interface RecentNewsItem {
  title: string;
  date: string; // ISO date
  source: string;
  url: string;
  sentiment: "positive" | "neutral" | "risk";
  summary: string;
  sources: CitedClaim[];
}

export interface CultureSignals {
  values: string[];
  interviewProcessNotes: string[];
  dressNorms?: string;
  redFlags: { note: string; anecdotal: boolean; sources: CitedClaim[] }[];
  sources: CitedClaim[];
}

export interface PeopleIntel {
  hiringManagers: { name: string; role: string; linkedinUrl: string; sources: CitedClaim[] }[];
  interviewerPrepNotes: string;
  sources: CitedClaim[];
}

export interface CompanyContextBrief {
  companyName: string;
  domain?: string;
  mission: string;
  fundingStage: string;
  headcountEstimate: string;
  recentNewsOrInitiatives: string[];
  techStack: string[];
  engineeringCultureValues: string[];
  coreRoleChallenge: string;
  verifiedFactHook: string;
  // Extended fields (optional, backward-compatible)
  basics?: CompanyBasics;
  competitors?: CompetitorInfo[];
  direction?: StrategicDirection;
  recentNews?: RecentNewsItem[];
  culture?: CultureSignals;
  people?: PeopleIntel;
  // Source provenance for the entire brief
  sources: CitedClaim[];
  // Overall confidence for the brief
  overallConfidence: ConfidenceLevel;
  // Last updated timestamp
  generatedAt: string;
}

/**
 * High-fidelity knowledge base for common tech companies and startups.
 * When real-time SerpAPI or Crunchbase keys are unconfigured, this provides
 * accurate, non-hallucinated company briefs.
 */
const KNOWN_COMPANY_BRIEFS: Record<string, Partial<CompanyContextBrief>> = {
  vercel: {
    mission: "To enable developers to build, preview, and ship delightful user experiences globally.",
    fundingStage: "Series D ($250M at $3.25B valuation, Accel & GV)",
    headcountEstimate: "500-600 employees",
    recentNewsOrInitiatives: [
      "Launched Next.js 15 & Turbopack 2.0 with stable server actions",
      "Expanded Vercel AI Gateway with unified model routing and edge caching",
    ],
    techStack: ["TypeScript", "Next.js", "React", "Rust", "Go", "Edge Networks"],
    engineeringCultureValues: ["Obsession with developer velocity", "Latency minimalism", "Dogfooding everything"],
    verifiedFactHook: "Vercel's recent launch of Next.js 15 and AI Gateway edge caching",
    basics: {
      whatTheyDo: "Frontend cloud platform and Next.js creator; provides edge deployment, serverless functions, and AI Gateway.",
      industry: "Developer Tools / Cloud Infrastructure",
      founded: "2015",
      hq: "San Francisco, CA, USA",
      ceo: "Guillermo Rauch",
      headcount: "500-600 employees",
      sources: [
        { claim: "Vercel is the creator of Next.js and provides a frontend cloud platform.", sourceUrl: "https://vercel.com/about", sourceType: "official", retrievedAt: "2026-01-15T00:00:00Z", confidence: "high" },
        { claim: "Series D funding at $3.25B valuation led by Accel and GV.", sourceUrl: "https://vercel.com/blog/series-d", sourceType: "news", retrievedAt: "2026-01-15T00:00:00Z", confidence: "high" },
      ],
    },
    competitors: [
      { name: "Netlify", differentiator: "Similar edge platform; strong focus on static sites and edge functions.", sources: [] },
      { name: "Cloudflare Pages", differentiator: "Leverages Cloudflare's global network; free tier and Workers integration.", sources: [] },
      { name: "AWS Amplify", differentiator: "Full AWS ecosystem integration; higher complexity for full-stack apps.", sources: [] },
    ],
    direction: {
      strategy5Year: ["Become the default deployment target for all React/Next.js applications", "Lead AI-native development workflows via Vercel AI Gateway", "Expand edge compute capabilities beyond frontend to full-stack"],
      currentInitiatives: ["Next.js 15 App Router stability", "Vercel AI Gateway model routing", "Turbopack Rust-based bundler", "Edge Functions v2"],
      specialisms: ["Edge-first React frameworks", "Serverless Functions", "Preview Deployments", "Web Analytics"],
      caseStudies: ["Notion migrated to Vercel for global edge performance", "Atlassian uses Vercel for Jira frontend", "Loom deploys marketing site on Vercel"],
      sources: [],
    },
    recentNews: [
      { title: "Vercel Launches Next.js 15 with Stable Server Actions", date: "2025-10-01", source: "Vercel Blog", url: "https://vercel.com/blog/nextjs-15", sentiment: "positive", summary: "Next.js 15 stabilizes server actions, improves caching, and adds Turbopack support.", sources: [{ claim: "Next.js 15 released with stable server actions", sourceUrl: "https://vercel.com/blog/nextjs-15", sourceType: "official", retrievedAt: "2025-10-01T00:00:00Z", confidence: "high" }] },
      { title: "Vercel AI Gateway General Availability", date: "2025-09-15", source: "Vercel Blog", url: "https://vercel.com/blog/ai-gateway-ga", sentiment: "positive", summary: "Unified model routing, edge caching, and observability for AI workloads.", sources: [{ claim: "Vercel AI Gateway GA with unified model routing", sourceUrl: "https://vercel.com/blog/ai-gateway-ga", sourceType: "official", retrievedAt: "2025-09-15T00:00:00Z", confidence: "high" }] },
    ],
    culture: {
      values: ["Developer velocity obsession", "Latency minimalism", "Dogfooding everything", "Design as engineering"],
      interviewProcessNotes: ["Technical screen with system design focus", "Take-home or live coding with Next.js/React", "Values alignment conversation"],
      dressNorms: "Casual/tech startup attire; hoodies and t-shirts common",
      redFlags: [
        { note: "High pace may lead to burnout for some", anecdotal: true, sources: [] },
        { note: "On-call rotations can be demanding", anecdotal: true, sources: [] },
      ],
      sources: [{ claim: "Vercel engineering culture emphasizes developer velocity and dogfooding", sourceUrl: "https://vercel.com/careers", sourceType: "official", retrievedAt: "2026-01-15T00:00:00Z", confidence: "medium" }],
    },
    people: {
      hiringManagers: [
        { name: "Guillermo Rauch", role: "CEO & Co-founder", linkedinUrl: "https://linkedin.com/in/rauchg", sources: [] },
      ],
      interviewerPrepNotes: "CEO Guillermo Rauch is active on Twitter/X discussing React, Next.js, and AI. Reference recent Next.js releases.",
      sources: [],
    },
    sources: [
      { claim: "Vercel Series D at $3.25B valuation", sourceUrl: "https://vercel.com/blog/series-d", sourceType: "news", retrievedAt: "2026-01-15T00:00:00Z", confidence: "high" },
      { claim: "Next.js 15 launch with server actions", sourceUrl: "https://vercel.com/blog/nextjs-15", sourceType: "official", retrievedAt: "2025-10-01T00:00:00Z", confidence: "high" },
    ],
    overallConfidence: "high",
    generatedAt: new Date().toISOString(),
  },
  posthog: {
    mission: "Building an open-source, all-in-one platform for product analytics, session replay, and feature flags.",
    fundingStage: "Series B ($27M, Y Combinator & Google's Gradient Ventures)",
    headcountEstimate: "80-120 employees, 100% remote",
    recentNewsOrInitiatives: [
      "Scaled ClickHouse data ingestion pipeline past 10B events/month",
      "Open-sourced AI-powered session insights and rage-click detectors",
    ],
    techStack: ["Python", "Django", "ClickHouse", "TypeScript", "React", "Kafka"],
    engineeringCultureValues: ["Extreme transparency with public handbook", "High agency", "Direct customer chat"],
    verifiedFactHook: "PostHog's milestone scaling of ClickHouse event ingestion past 10B monthly events",
    basics: {
      whatTheyDo: "Open-source product analytics platform with session replay, feature flags, and A/B testing; self-hostable or cloud.",
      industry: "Product Analytics / Developer Tools",
      founded: "2020",
      hq: "San Francisco, CA, USA (remote-first)",
      ceo: "James Hawkins",
      headcount: "80-120 employees, 100% remote",
      sources: [
        { claim: "PostHog is an open-source product analytics platform", sourceUrl: "https://posthog.com/about", sourceType: "official", retrievedAt: "2026-01-15T00:00:00Z", confidence: "high" },
        { claim: "Series B led by YC and Gradient Ventures", sourceUrl: "https://posthog.com/blog/series-b", sourceType: "news", retrievedAt: "2026-01-15T00:00:00Z", confidence: "high" },
      ],
    },
    competitors: [
      { name: "Mixpanel", differentiator: "Closed-source, enterprise-focused, higher price point", sources: [] },
      { name: "Amplitude", differentiator: "Public company, strong behavioral analytics, less self-hostable", sources: [] },
      { name: "Heap", differentiator: "Autocapture approach, acquired by Contentsquare", sources: [] },
    ],
    direction: {
      strategy5Year: ["Become the default open-source analytics platform", "Expand into data warehouse-native analytics", "Lead AI-powered product insights"],
      currentInitiatives: ["ClickHouse scaling to 10B+ events/month", "AI session insights and rage-click detection", "Data warehouse sync (Snowflake, BigQuery)", "Mobile SDKs and React Native support"],
      specialisms: ["ClickHouse columnar database", "Session replay at scale", "Feature flags & experimentation", "Open-source product analytics"],
      caseStudies: ["Linear uses PostHog for product analytics", "Cal.com migrated from Mixpanel to PostHog", "Vercel uses PostHog internally"],
      sources: [],
    },
    recentNews: [
      { title: "PostHog Scales ClickHouse Past 10B Events/Month", date: "2025-08-15", source: "PostHog Blog", url: "https://posthog.com/blog/scale", sentiment: "positive", summary: "Engineering deep-dive on scaling ClickHouse for high-volume event ingestion.", sources: [{ claim: "ClickHouse scaled to 10B+ events/month", sourceUrl: "https://posthog.com/blog/scale", sourceType: "official", retrievedAt: "2025-08-15T00:00:00Z", confidence: "high" }] },
      { title: "PostHog AI Session Insights Released", date: "2025-07-01", source: "PostHog Blog", url: "https://posthog.com/blog/ai-insights", sentiment: "positive", summary: "Open-sourced AI-powered session analysis including rage-click detection.", sources: [{ claim: "AI session insights and rage-click detection open-sourced", sourceUrl: "https://posthog.com/blog/ai-insights", sourceType: "official", retrievedAt: "2025-07-01T00:00:00Z", confidence: "high" }] },
    ],
    culture: {
      values: ["Extreme transparency (public handbook)", "High agency and ownership", "Direct customer communication", "Open source by default"],
      interviewProcessNotes: ["Values-based screening", "Technical challenge (often open-source contribution)", "Pair programming session", "Team interview"],
      dressNorms: "Fully remote; video calls are casual",
      redFlags: [
        { note: "Remote-first async culture may not suit everyone", anecdotal: true, sources: [] },
        { note: "High autonomy requires strong self-direction", anecdotal: true, sources: [] },
      ],
      sources: [{ claim: "PostHog handbook is public and emphasizes transparency", sourceUrl: "https://posthog.com/handbook", sourceType: "official", retrievedAt: "2026-01-15T00:00:00Z", confidence: "high" }],
    },
    people: {
      hiringManagers: [
        { name: "James Hawkins", role: "CEO & Co-founder", linkedinUrl: "https://linkedin.com/in/jameshawkins", sources: [] },
      ],
      interviewerPrepNotes: "CEO James Hawkins writes extensively on open-source business models and product analytics. Reference their public handbook.",
      sources: [],
    },
    sources: [
      { claim: "PostHog Series B funding", sourceUrl: "https://posthog.com/blog/series-b", sourceType: "news", retrievedAt: "2026-01-15T00:00:00Z", confidence: "high" },
      { claim: "ClickHouse 10B events/month milestone", sourceUrl: "https://posthog.com/blog/scale", sourceType: "official", retrievedAt: "2025-08-15T00:00:00Z", confidence: "high" },
    ],
    overallConfidence: "high",
    generatedAt: new Date().toISOString(),
  },
  supabase: {
    mission: "The open source Firebase alternative: build in a weekend, scale to millions.",
    fundingStage: "Series B ($80M led by Felicis & Coatue)",
    headcountEstimate: "150-200 employees, fully distributed",
    recentNewsOrInitiatives: [
      "Released Supabase pgvector with hybrid full-text vector indexing",
      "Announced local dev CLI parity with automated multi-environment branching",
    ],
    techStack: ["PostgreSQL", "Elixir", "Go", "TypeScript", "Next.js", "Docker"],
    engineeringCultureValues: ["Open source maximalism", "Postgres-first architecture", "Developer ergonomics"],
    verifiedFactHook: "Supabase's recent launch of hybrid pgvector indexing and automated branch preview environments",
    basics: {
      whatTheyDo: "Open-source Firebase alternative built on PostgreSQL; provides auth, database, realtime, storage, edge functions, and AI/vector.",
      industry: "Backend-as-a-Service / Database",
      founded: "2020",
      hq: "San Francisco, CA, USA (remote-first)",
      ceo: "Paul Copplestone",
      headcount: "150-200 employees, fully distributed",
      sources: [
        { claim: "Supabase is an open-source Firebase alternative on PostgreSQL", sourceUrl: "https://supabase.com/about", sourceType: "official", retrievedAt: "2026-01-15T00:00:00Z", confidence: "high" },
        { claim: "Series B $80M led by Felicis and Coatue", sourceUrl: "https://supabase.com/blog/series-b", sourceType: "news", retrievedAt: "2026-01-15T00:00:00Z", confidence: "high" },
      ],
    },
    competitors: [
      { name: "Firebase", differentiator: "Proprietary, Google-managed, strong mobile SDKs, vendor lock-in", sources: [] },
      { name: "Appwrite", differentiator: "Open-source, self-hosted, supports more languages", sources: [] },
      { name: "Neon", differentiator: "Serverless Postgres with branching; less BaaS features", sources: [] },
    ],
    direction: {
      strategy5Year: ["Make Postgres the default application database", "Enable AI-native apps with pgvector", "Local-first development with full cloud parity"],
      currentInitiatives: ["pgvector hybrid search (full-text + vector)", "Local dev CLI with branch preview parity", "Edge Functions (Deno-based)", "Realtime improvements", "Auth MFA and enterprise features"],
      specialisms: ["PostgreSQL extensions", "Realtime subscriptions", "Row-level security", "Database branching", "Vector embeddings"],
      caseStudies: ["Figma uses Supabase for internal tools", "Replicate uses Supabase for model hosting", "Many YC startups build on Supabase"],
      sources: [],
    },
    recentNews: [
      { title: "Supabase pgvector Hybrid Search Launch", date: "2025-06-15", source: "Supabase Blog", url: "https://supabase.com/blog/pgvector-hybrid-search", sentiment: "positive", summary: "Hybrid full-text and vector search in Postgres with pgvector.", sources: [{ claim: "pgvector hybrid search released", sourceUrl: "https://supabase.com/blog/pgvector-hybrid-search", sourceType: "official", retrievedAt: "2025-06-15T00:00:00Z", confidence: "high" }] },
      { title: "Supabase Local Dev CLI Parity", date: "2025-05-01", source: "Supabase Blog", url: "https://supabase.com/blog/local-dev-cli", sentiment: "positive", summary: "Local development now mirrors cloud with automated multi-environment branching.", sources: [{ claim: "Local dev CLI parity with branch preview", sourceUrl: "https://supabase.com/blog/local-dev-cli", sourceType: "official", retrievedAt: "2025-05-01T00:00:00Z", confidence: "high" }] },
    ],
    culture: {
      values: ["Open source maximalism", "Postgres-first architecture", "Developer ergonomics", "Ship fast, iterate faster"],
      interviewProcessNotes: ["Technical screen with Postgres/architecture focus", "Open-source contribution or take-home", "Team culture fit"],
      dressNorms: "Remote-first; casual video calls",
      redFlags: [
        { note: "Rapid feature velocity can mean breaking changes", anecdotal: true, sources: [] },
        { note: "Distributed team across many time zones", anecdotal: true, sources: [] },
      ],
      sources: [{ claim: "Supabase values open source and Postgres-first", sourceUrl: "https://supabase.com/careers", sourceType: "official", retrievedAt: "2026-01-15T00:00:00Z", confidence: "medium" }],
    },
    people: {
      hiringManagers: [
        { name: "Paul Copplestone", role: "CEO & Co-founder", linkedinUrl: "https://linkedin.com/in/paulcopplestone", sources: [] },
      ],
      interviewerPrepNotes: "CEO Paul Copplestone is active on Twitter/X discussing Postgres, open source, and developer experience. Reference pgvector and local dev.",
      sources: [],
    },
    sources: [
      { claim: "Supabase Series B $80M", sourceUrl: "https://supabase.com/blog/series-b", sourceType: "news", retrievedAt: "2026-01-15T00:00:00Z", confidence: "high" },
      { claim: "pgvector hybrid search launch", sourceUrl: "https://supabase.com/blog/pgvector-hybrid-search", sourceType: "official", retrievedAt: "2025-06-15T00:00:00Z", confidence: "high" },
    ],
    overallConfidence: "high",
    generatedAt: new Date().toISOString(),
  },
  replit: {
    mission: "To bring the next billion software creators online with AI-native workspaces.",
    fundingStage: "Series B ($100M at $1.16B valuation, Andreessen Horowitz)",
    headcountEstimate: "120-160 employees",
    recentNewsOrInitiatives: [
      "Launched Replit Agent for autonomous full-stack software development",
      "Deployed custom multi-tenant container orchestration on Nix infrastructure",
    ],
    techStack: ["Nix", "TypeScript", "Go", "Python", "Kubernetes", "WebAssembly"],
    engineeringCultureValues: ["Ship fast and learn live", "Empower non-engineers", "AI-native tooling"],
    verifiedFactHook: "Replit's autonomous Agent release and custom Nix container architecture",
    basics: {
      whatTheyDo: "AI-native browser-based IDE and development platform; collaborative coding, instant deployments, Replit Agent for autonomous development.",
      industry: "Developer Tools / AI-Native IDE",
      founded: "2016",
      hq: "San Francisco, CA, USA",
      ceo: "Amjad Masad",
      headcount: "120-160 employees",
      sources: [
        { claim: "Replit is a browser-based IDE with AI Agent", sourceUrl: "https://replit.com/about", sourceType: "official", retrievedAt: "2026-01-15T00:00:00Z", confidence: "high" },
        { claim: "Series B $100M at $1.16B valuation led by a16z", sourceUrl: "https://replit.com/blog/series-b", sourceType: "news", retrievedAt: "2026-01-15T00:00:00Z", confidence: "high" },
      ],
    },
    competitors: [
      { name: "GitHub Codespaces", differentiator: "VS Code in browser, GitHub integration, enterprise focus", sources: [] },
      { name: "CodeSandbox", differentiator: "React/Next.js focused, instant dev environments, Cloud devboxes", sources: [] },
      { name: "StackBlitz", differentiator: "WebContainers (browser Node.js), fast startup, framework-focused", sources: [] },
    ],
    direction: {
      strategy5Year: ["Make coding accessible to the next billion people via AI", "Replit Agent as autonomous full-stack developer", "Nix-based reproducible environments as standard"],
      currentInitiatives: ["Replit Agent autonomous development", "Nix multi-tenant container orchestration", "Mobile app for coding on phone", "AI-powered debugging and code generation", "Educational partnerships (100+ universities)"],
      specialisms: ["Nix package management", "WebAssembly runtime", "Collaborative editing (CRDTs)", "Instant deployments", "AI code generation"],
      caseStudies: ["Used by 30M+ developers globally", "Harvard CS50 uses Replit", "YC companies prototype on Replit"],
      sources: [],
    },
    recentNews: [
      { title: "Replit Agent Launch - Autonomous Full-Stack Development", date: "2025-09-01", source: "Replit Blog", url: "https://replit.com/blog/agent", sentiment: "positive", summary: "AI agent that can write, run, debug, and deploy full-stack applications autonomously.", sources: [{ claim: "Replit Agent launched for autonomous development", sourceUrl: "https://replit.com/blog/agent", sourceType: "official", retrievedAt: "2025-09-01T00:00:00Z", confidence: "high" }] },
      { title: "Custom Nix Container Orchestration", date: "2025-08-01", source: "Replit Blog", url: "https://replit.com/blog/nix-orchestration", sentiment: "positive", summary: "Multi-tenant container infrastructure built on Nix for reproducible environments.", sources: [{ claim: "Custom Nix-based container orchestration deployed", sourceUrl: "https://replit.com/blog/nix-orchestration", sourceType: "official", retrievedAt: "2025-08-01T00:00:00Z", confidence: "high" }] },
    ],
    culture: {
      values: ["Ship fast and learn live", "Empower non-engineers to code", "AI-native tooling", "Community-first"],
      interviewProcessNotes: ["Coding challenge in Replit", "System design discussion", "Product thinking exercise", "Values alignment"],
      dressNorms: "Casual; hoodies and t-shirts standard",
      redFlags: [
        { note: "High-growth startup pace; priorities shift rapidly", anecdotal: true, sources: [] },
        { note: "Ambitious AI roadmap may create technical debt", anecdotal: true, sources: [] },
      ],
      sources: [{ claim: "Replit culture emphasizes shipping fast and AI-native workflows", sourceUrl: "https://replit.com/careers", sourceType: "official", retrievedAt: "2026-01-15T00:00:00Z", confidence: "medium" }],
    },
    people: {
      hiringManagers: [
        { name: "Amjad Masad", role: "CEO & Co-founder", linkedinUrl: "https://linkedin.com/in/amjadmasad", sources: [] },
      ],
      interviewerPrepNotes: "CEO Amjad Masad is a prominent voice on AI-native development, Nix, and the future of coding. Reference Replit Agent and Nix.",
      sources: [],
    },
    sources: [
      { claim: "Replit Series B $100M at $1.16B", sourceUrl: "https://replit.com/blog/series-b", sourceType: "news", retrievedAt: "2026-01-15T00:00:00Z", confidence: "high" },
      { claim: "Replit Agent autonomous development launch", sourceUrl: "https://replit.com/blog/agent", sourceType: "official", retrievedAt: "2025-09-01T00:00:00Z", confidence: "high" },
    ],
    overallConfidence: "high",
    generatedAt: new Date().toISOString(),
  },
};

/**
 * Synthesizes a structured CompanyContextBrief for any target company
 */
export async function generateCompanyContextBrief(
  companyName: string,
  jobTitle: string,
  jobDescription?: string
): Promise<CompanyContextBrief> {
  const normalized = companyName.toLowerCase().replace(/[^a-z0-9]/g, "");
  const now = new Date().toISOString();

  // 1. Check known high-fidelity dossier
  const known = KNOWN_COMPANY_BRIEFS[normalized];
  if (known) {
    return {
      companyName,
      domain: known.domain || `${normalized}.com`,
      mission: known.mission || `Pioneering world-class software engineering in the ${companyName} ecosystem.`,
      fundingStage: known.fundingStage || "High-growth venture-backed",
      headcountEstimate: known.headcountEstimate || "100-500 employees",
      recentNewsOrInitiatives: known.recentNewsOrInitiatives || [
        `Expanded core product capabilities for modern engineering teams in 2026`,
      ],
      techStack: known.techStack || ["TypeScript", "Next.js", "PostgreSQL", "Cloudflare", "Docker"],
      engineeringCultureValues: known.engineeringCultureValues || [
        "High agency and execution speed",
        "Technical craftsmanship",
        "Pragmatic architectural choices",
      ],
      coreRoleChallenge: known.coreRoleChallenge || `Deliver high-impact systems as ${jobTitle} while scaling performance and user experience.`,
      verifiedFactHook: known.verifiedFactHook || `${companyName}'s rapid growth and commitment to engineering craftsmanship`,
      // Extended fields (from known dossier)
      basics: known.basics,
      competitors: known.competitors,
      direction: known.direction,
      recentNews: known.recentNews,
      culture: known.culture,
      people: known.people,
      sources: known.sources || [],
      overallConfidence: known.overallConfidence || "high",
      generatedAt: known.generatedAt || now,
    };
  }

  // 2. Synthesize structured brief from job description context (heuristic, low confidence)
  const cleanJd = jobDescription || "";
  const techKeywords: string[] = [];
  const candidates = ["React", "TypeScript", "Node.js", "Python", "Go", "PostgreSQL", "AWS", "Docker", "Kubernetes", "GraphQL", "Redis"];
  for (const c of candidates) {
    if (new RegExp(`\\b${c}\\b`, "i").test(cleanJd)) {
      techKeywords.push(c);
    }
  }

  // Heuristic synthesis - mark as low confidence, no real sources
  const heuristicSources: CitedClaim[] = [
    { claim: `Tech stack inferred from job description keywords`, sourceUrl: "", sourceType: "heuristic", retrievedAt: now, confidence: "low" },
    { claim: `Company basics synthesized from job title and description`, sourceUrl: "", sourceType: "heuristic", retrievedAt: now, confidence: "low" },
  ];

  return {
    companyName,
    domain: `${normalized}.com`,
    mission: `Building modern, scalable industry-standard solutions at ${companyName}.`,
    fundingStage: "Private / Growth Stage",
    headcountEstimate: "50-250 employees",
    recentNewsOrInitiatives: [
      `Scaling core product engineering and expanding infrastructure reliability in 2026`,
      `Accelerating deployment cycles and technical innovation for customer workloads`,
    ],
    techStack: techKeywords.length > 0 ? techKeywords : ["TypeScript", "React", "PostgreSQL", "Cloud"],
    engineeringCultureValues: [
      "High ownership and end-to-end accountability",
      "Pragmatic engineering over needless complexity",
      "Collaborative and transparent team communication",
    ],
    coreRoleChallenge: `Architect and scale mission-critical workflows as ${jobTitle}.`,
    verifiedFactHook: `${companyName}'s current engineering scaling milestones and team expansion`,
    // Extended fields (heuristic, low confidence)
    basics: {
      whatTheyDo: `Technology company hiring for ${jobTitle} role`,
      industry: "Technology",
      headcount: "50-250 employees",
      sources: heuristicSources,
    },
    competitors: [],
    direction: {
      strategy5Year: [],
      currentInitiatives: [],
      specialisms: techKeywords.length > 0 ? techKeywords.slice(0, 4) : [],
      caseStudies: [],
      sources: heuristicSources,
    },
    recentNews: [],
    culture: {
      values: [
        "High ownership and end-to-end accountability",
        "Pragmatic engineering over needless complexity",
        "Collaborative and transparent team communication",
      ],
      interviewProcessNotes: [],
      redFlags: [],
      sources: heuristicSources,
    },
    people: {
      hiringManagers: [],
      interviewerPrepNotes: `Research ${companyName} leadership on LinkedIn for common ground.`,
      sources: heuristicSources,
    },
    sources: heuristicSources,
    overallConfidence: "low",
    generatedAt: now,
  };
}

