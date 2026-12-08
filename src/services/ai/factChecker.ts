import type { ResumeParsedData } from "@/lib/validations/resume";
import { extractKeywordsFromText } from "@/services/matching/fitScoreEngine";

export interface FactCheckResult {
  passed: boolean;
  unverifiedNumbers: string[];
  unverifiedTechnologies: string[];
  warnings: string[];
}

function extractNumericTokens(text: string): string[] {
  const matches = text.match(/\$?\d+(?:[.,]\d+)?%?(?:\s*[kKmMxX])?/g);
  return matches ? matches.map((m) => m.trim().toLowerCase()) : [];
}

/**
 * Deterministic post-LLM fact-checker inspired by Resume-Matcher.
 * Ensures rewritten bullets do not invent numbers, metrics, or technologies
 * absent from the candidate's verified Master Resume (or explicit user input).
 */
export function verifyNoHallucinations(
  source: ResumeParsedData,
  rewrittenText: string,
  userProvidedContext = ""
): FactCheckResult {
  const sourceCorpus = [
    source.summary ?? "",
    ...(source.skills ?? []),
    ...(source.experience ?? []).flatMap((e) => [e.title, e.company, ...(e.bullets ?? [])]),
    ...(source.projects ?? []).flatMap((p) => [p.name, p.description, ...(p.technologies ?? [])]),
    userProvidedContext,
  ]
    .join(" \n ")
    .toLowerCase();

  const sourceNumbers = new Set(extractNumericTokens(sourceCorpus));
  const rewrittenNumbers = extractNumericTokens(rewrittenText);
  const unverifiedNumbers = rewrittenNumbers.filter((n) => !sourceNumbers.has(n));

  const sourceTech = new Set(
    [
      ...(source.skills ?? []).map((s) => s.toLowerCase()),
      ...extractKeywordsFromText(sourceCorpus).map((k) => k.toLowerCase()),
    ]
  );
  const rewrittenTech = extractKeywordsFromText(rewrittenText);
  const unverifiedTechnologies = rewrittenTech.filter(
    (t) => !sourceTech.has(t.toLowerCase()) && !sourceCorpus.includes(t.toLowerCase())
  );

  const warnings: string[] = [];
  if (unverifiedNumbers.length > 0) {
    warnings.push(`Unverified metric(s) detected: ${unverifiedNumbers.join(", ")}`);
  }
  if (unverifiedTechnologies.length > 0) {
    warnings.push(`Unverified tech skill(s) detected: ${unverifiedTechnologies.join(", ")}`);
  }

  return {
    passed: warnings.length === 0,
    unverifiedNumbers,
    unverifiedTechnologies,
    warnings,
  };
}
