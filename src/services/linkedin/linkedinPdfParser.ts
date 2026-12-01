/**
 * Hunt Deck — LinkedIn "Save to PDF" Parsing Adapter
 *
 * Implements PRD Module 12.4.1 Step 3:
 * - Extracts text from a LinkedIn "Save to PDF" export fully in memory with
 *   `unpdf` (V8-isolate compatible — no local filesystem storage).
 * - Splits the flattened text into LinkedIn sections (Summary, Experience,
 *   Education, Top Skills, Certifications, …) using deterministic heuristics.
 *
 * The parser is intentionally conservative: it never fabricates values it did
 * not find in the document, and it exposes `warnings` so the UI can tell the
 * user which sections could not be detected.
 */

import { normalizeExtractedText, parsePdfBuffer } from "@/services/parsing/resumeParser";
import type { RawLinkedInProfile } from "@/services/linkedin/profileScorer";

export interface ParsedLinkedInExperience {
  title: string;
  company: string;
  startDate?: string;
  endDate?: string;
  bullets: string[];
}

export interface ParsedLinkedInEducation {
  school: string;
  degree?: string;
  fieldOfStudy?: string;
}

export interface ParsedLinkedInCertification {
  name: string;
  authority?: string;
}

export interface ParsedLinkedInProject {
  name: string;
  description?: string;
}

export interface ParsedLinkedInPdf {
  name?: string;
  headline?: string;
  about?: string;
  location?: string;
  industry?: string;
  customUrl?: string;
  openToWork: boolean;
  skills: Array<{ name: string; endorsementsCount?: number }>;
  experience: ParsedLinkedInExperience[];
  education: ParsedLinkedInEducation[];
  certifications: ParsedLinkedInCertification[];
  projects: ParsedLinkedInProject[];
  rawText: string;
  pageCount: number;
  /** Human-readable notes about sections that could not be detected. */
  warnings: string[];
}

const SECTION_ALIASES: Record<string, string> = {
  summary: "summary",
  about: "summary",
  experience: "experience",
  education: "education",
  "top skills": "skills",
  skills: "skills",
  certifications: "certifications",
  "licenses & certifications": "certifications",
  "licenses and certifications": "certifications",
  languages: "languages",
  projects: "projects",
  "honors & awards": "honors",
  "honors and awards": "honors",
  publications: "publications",
  volunteering: "volunteering",
  organizations: "organizations",
  industry: "industry",
  contact: "contact",
};

const DATE_RANGE_PATTERN =
  /((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{4}|\d{4})\s*[-–—]\s*((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{4}|present|\d{4})/i;

const INSTITUTION_PATTERN =
  /(university|college|institute|school|academy|polytechnic|conservatory)/i;

const TITLE_PATTERN =
  /(engineer|developer|manager|designer|analyst|lead|intern|consultant|director|architect|scientist|specialist|coordinator|founder|president|officer|administrator|researcher|professor|teacher|accountant|recruiter|marketer|writer|editor|producer|strategist)/i;

const CONTACT_NOISE_PATTERN =
  /(linkedin\.com|https?:\/\/|@|^\(\s*linkedin\s*\)$|^contact$|^www\.)/i;

function normalizeHeader(line: string): string {
  return line
    .replace(/[:\u00a0]+$/g, "")
    .trim()
    .toLowerCase();
}

function sectionForLine(line: string): string | undefined {
  return SECTION_ALIASES[normalizeHeader(line)];
}

function looksLikeLocation(line: string): boolean {
  const value = line.trim();
  if (!value || value.length > 80) return false;
  if (CONTACT_NOISE_PATTERN.test(value)) return false;
  if (DATE_RANGE_PATTERN.test(value)) return false;
  return (
    value.includes(",") ||
    /\b(area|region|metro|remote|hybrid|onsite)\b/i.test(value) ||
    /^[A-Za-z .'-]+,\s*[A-Za-z .'-]+$/.test(value)
  );
}

/** Splits normalized PDF text into recognized LinkedIn sections. */
export function splitLinkedInSections(text: string): {
  headerLines: string[];
  sections: Record<string, string[]>;
} {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const sections: Record<string, string[]> = {};
  const headerLines: string[] = [];
  let current: string | undefined;

  for (const line of lines) {
    const section = sectionForLine(line);
    if (section) {
      current = section;
      if (!sections[current]) sections[current] = [];
      continue;
    }

    if (current) {
      sections[current].push(line);
    } else {
      headerLines.push(line);
    }
  }

  return { headerLines, sections };
}

function splitSkillLine(line: string): string[] {
  return line
    .split(/[·•,|]/)
    .map((part) => part.trim())
    .filter(
      (part) =>
        part.length > 0 &&
        part.length <= 60 &&
        !/^\d+$/.test(part) &&
        !/endorsement/i.test(part),
    );
}

function parseSkills(lines: string[]): Array<{ name: string }> {
  const seen = new Set<string>();
  const skills: Array<{ name: string }> = [];

  for (const line of lines) {
    for (const skill of splitSkillLine(line)) {
      const key = skill.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        skills.push({ name: skill });
      }
    }
  }

  return skills;
}

function parseExperience(lines: string[]): ParsedLinkedInExperience[] {
  if (lines.length === 0) return [];

  const isContentLine = (line: string) =>
    line.startsWith("•") ||
    line.startsWith("-") ||
    line.startsWith("–") ||
    looksLikeLocation(line) ||
    /^\d+\s*(yrs?|years?|mos?|months?)/i.test(line);

  // LinkedIn exports put the company/title *before* the date range line:
  //   Acme Corp
  //   Senior Software Engineer
  //   Jan 2021 - Present · 4 yrs
  //   San Francisco, CA
  //   • Achievement bullet
  // So each date line closes the header of its entry; the two non-content
  // lines immediately before it are the company and title.
  const dateIndices: number[] = [];
  lines.forEach((line, index) => {
    if (DATE_RANGE_PATTERN.test(line)) dateIndices.push(index);
  });

  if (dateIndices.length === 0) {
    // Some exports omit dates entirely — fall back to pairing lines.
    const identityLines = lines.filter((line) => !isContentLine(line));
    const experiences: ParsedLinkedInExperience[] = [];
    for (let index = 0; index + 1 < identityLines.length; index += 2) {
      experiences.push({
        title: identityLines[index + 1],
        company: identityLines[index],
        bullets: [],
      });
    }
    return experiences;
  }

  interface DraftEntry {
    identity: string[];
    dateLine: string;
    content: string[];
  }

  const drafts: DraftEntry[] = [];
  let previousDateIndex = -1;

  for (const dateIndex of dateIndices) {
    const betweenRaw = lines.slice(previousDateIndex + 1, dateIndex);
    const contentLines = betweenRaw.filter((line) => isContentLine(line));
    const identityCandidates = betweenRaw.filter(
      (line) => !isContentLine(line),
    );

    const identity = identityCandidates.slice(-2);
    const previousEntryContent = [
      ...contentLines,
      ...identityCandidates.slice(0, Math.max(0, identityCandidates.length - 2)),
    ];

    if (drafts.length > 0 && previousEntryContent.length > 0) {
      drafts[drafts.length - 1].content.push(...previousEntryContent);
    }

    drafts.push({
      identity,
      dateLine: lines[dateIndex],
      content: [],
    });

    previousDateIndex = dateIndex;
  }

  if (drafts.length > 0) {
    drafts[drafts.length - 1].content.push(
      ...lines.slice(previousDateIndex + 1),
    );
  }

  return drafts.map((draft) => {
    const [first = "Unknown role", second = ""] = draft.identity;

    let title = first;
    let company = second;

    // Company lines frequently carry an employment-type suffix:
    // "Acme Corp · Full-time".
    if (second.includes("·")) {
      title = first;
      company = second;
    } else if (TITLE_PATTERN.test(second) && !TITLE_PATTERN.test(first)) {
      title = second;
      company = first;
    }

    const bulletLines = draft.content
      .filter(
        (line) =>
          line.startsWith("•") || line.startsWith("-") || line.startsWith("–"),
      )
      .map((line) => line.replace(/^[•\-–]\s*/, "").trim())
      .filter((line) => line.length > 0);

    // Fallback for LinkedIn profiles that use paragraph descriptions instead of • bullets.
    const paragraphLines =
      bulletLines.length > 0
        ? bulletLines
        : draft.content
            .filter(
              (line) =>
                !looksLikeLocation(line) &&
                !/^\d+\s*(yrs?|years?|mos?|months?)/i.test(line) &&
                !/^page\s+\d+\s+of\s+\d+$/i.test(line) &&
                line.length > 15,
            )
            .map((line) => line.trim());

    const dateMatch = draft.dateLine.match(DATE_RANGE_PATTERN);

    return {
      title: title.replace(/\s*·.*$/, "").trim(),
      company: company.replace(/\s*·.*$/, "").trim(),
      startDate: dateMatch?.[1],
      endDate: dateMatch?.[2],
      bullets: paragraphLines,
    };
  });
}

function parseEducation(lines: string[]): ParsedLinkedInEducation[] {
  if (lines.length === 0) return [];

  const entries: ParsedLinkedInEducation[] = [];
  let current: ParsedLinkedInEducation | undefined;

  for (const line of lines) {
    if (INSTITUTION_PATTERN.test(line) || !current) {
      current = { school: line };
      entries.push(current);
      continue;
    }

    if (!current.degree) {
      current.degree = line;
    } else if (!current.fieldOfStudy) {
      current.fieldOfStudy = line;
    }
  }

  return entries;
}

function parseCertifications(lines: string[]): ParsedLinkedInCertification[] {
  return lines
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^licenses?\b/i.test(line))
    .map((line) => {
      const [name, ...rest] = line.split(/,\s*|\s+—\s+|\s+-\s+/);
      const authority = rest.join(", ").trim();
      return {
        name: name.trim(),
        ...(authority ? { authority } : {}),
      };
    })
    .filter((certification) => certification.name.length > 0);
}

function parseProjects(lines: string[]): ParsedLinkedInProject[] {
  const projects: ParsedLinkedInProject[] = [];
  let current: ParsedLinkedInProject | undefined;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^page\s+\d+\s+of\s+\d+$/i.test(line)) continue;
    if (DATE_RANGE_PATTERN.test(line)) continue;

    if (!current || (line.length <= 70 && !/[.!?]$/.test(line) && current.description)) {
      current = { name: line };
      projects.push(current);
    } else if (!current.description) {
      current.description = line;
    } else {
      current.description = `${current.description} ${line}`;
    }
  }

  return projects;
}

function extractLinkedInCustomUrl(text: string): string | undefined {
  // LinkedIn PDFs often wrap long slugs across lines right before "(LinkedIn)".
  const joined = text.replace(/-\s*\n\s*/g, "-").replace(/\s*\n\s*(?=\(LinkedIn\))/gi, "");
  const match = joined.match(
    /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/([a-zA-Z0-9_-]+)/i,
  );
  if (!match?.[1]) return undefined;
  return `https://www.linkedin.com/in/${match[1]}`;
}

/**
 * Pure, synchronous parser over already-extracted PDF text. Exposed for unit
 * tests and for callers that already have the text.
 */
export function parseLinkedInPdfText(
  rawText: string,
  pageCount = 1,
): ParsedLinkedInPdf {
  const text = normalizeExtractedText(rawText);
  const { headerLines, sections } = splitLinkedInSections(text);
  const warnings: string[] = [];

  const cleanHeaderLines = headerLines.filter(
    (line) => !CONTACT_NOISE_PATTERN.test(line) && !/^page\s+\d+\s+of\s+\d+$/i.test(line),
  );
  const allNonBodyCandidates = [
    ...cleanHeaderLines,
    ...(sections.certifications ?? []),
  ].filter(
    (line) => !CONTACT_NOISE_PATTERN.test(line) && !/^page\s+\d+\s+of\s+\d+$/i.test(line),
  );

  const name = cleanHeaderLines[0] ?? headerLines[0];
  const headlineCandidate = cleanHeaderLines[1] ?? headerLines[1];

  const headline =
    headlineCandidate &&
    !CONTACT_NOISE_PATTERN.test(headlineCandidate) &&
    !looksLikeLocation(headlineCandidate)
      ? headlineCandidate
      : allNonBodyCandidates.find(
          (line) =>
            line !== name &&
            !looksLikeLocation(line) &&
            (TITLE_PATTERN.test(line) || line.includes("|") || line.includes("·")),
        );

  const location =
    cleanHeaderLines
      .slice(1, 5)
      .find((line) => line !== headline && looksLikeLocation(line)) ??
    allNonBodyCandidates.find((line) => line !== headline && looksLikeLocation(line));

  const industryLine = sections.industry?.[0];
  const industry = industryLine
    ? industryLine.replace(/^industry[:\s]*/i, "").trim() || undefined
    : undefined;

  const aboutLines = (sections.summary ?? []).filter(
    (line) =>
      !/^open to work$/i.test(line) &&
      !/^#opentowork$/i.test(line) &&
      !/^show all$/i.test(line),
  );
  const about = aboutLines.length > 0 ? aboutLines.join("\n") : undefined;

  const customUrl = extractLinkedInCustomUrl(text);
  const skills = parseSkills(sections.skills ?? []);
  const experience = parseExperience(sections.experience ?? []);
  const education = parseEducation(sections.education ?? []);
  const certifications = parseCertifications(sections.certifications ?? []);
  const projects = parseProjects(sections.projects ?? []);

  if (!headline) warnings.push("Headline could not be detected from the PDF header.");
  if (!about) warnings.push("Summary/About section was not found in the PDF.");
  if (skills.length === 0) warnings.push("Top Skills section was not found in the PDF.");
  if (experience.length === 0) warnings.push("Experience section could not be parsed.");
  if (education.length === 0) warnings.push("Education section could not be parsed.");

  return {
    name,
    headline,
    about,
    location,
    industry,
    customUrl,
    openToWork: /open to work|#opentowork/i.test(text),
    skills,
    experience,
    education,
    certifications,
    projects,
    rawText: text,
    pageCount,
    warnings,
  };
}

/**
 * Parses a LinkedIn "Save to PDF" export from in-memory bytes.
 * Accepts a `File`, `ArrayBuffer`, `Buffer`, or `Uint8Array`.
 */
export async function parseLinkedInPdf(
  input: File | ArrayBuffer | Buffer | Uint8Array,
): Promise<ParsedLinkedInPdf> {
  let bytes: Uint8Array;

  if (typeof File !== "undefined" && input instanceof File) {
    bytes = new Uint8Array(await input.arrayBuffer());
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else if (input instanceof Uint8Array) {
    // Covers Node Buffer as well (Buffer extends Uint8Array). Copy so pdf.js
    // can transfer the bytes without detaching the caller's buffer.
    bytes = new Uint8Array(input);
  } else {
    throw new TypeError(
      "Unsupported LinkedIn PDF input. Expected File, ArrayBuffer, Buffer, or Uint8Array.",
    );
  }

  if (bytes.byteLength === 0) {
    throw new Error("The uploaded PDF file is empty.");
  }

  const { text, pageCount } = await parsePdfBuffer(bytes);
  return parseLinkedInPdfText(text, pageCount);
}

/**
 * Maps a parsed LinkedIn PDF onto the `RawLinkedInProfile` shape consumed by
 * the scoring engine and the optimizer UI.
 */
export function toRawLinkedInProfile(
  parsed: ParsedLinkedInPdf,
): RawLinkedInProfile {
  return {
    headline: parsed.headline,
    about: parsed.about,
    location: parsed.location,
    industry: parsed.industry,
    customUrl: parsed.customUrl,
    openToWork: parsed.openToWork,
    skills: parsed.skills,
    experience: parsed.experience.map((experience) => ({
      title: experience.title,
      company: experience.company,
      startDate: experience.startDate,
      endDate: experience.endDate,
      bullets: experience.bullets,
    })),
    education: parsed.education,
    certifications: parsed.certifications,
    projects: parsed.projects,
  };
}
