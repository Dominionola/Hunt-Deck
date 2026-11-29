import type { RoleSearchItem } from "@/lib/validations/roleCatalog";
import { normalizeCatalogText } from "./roleText";

export interface SlimRoleOccupation {
  id: string;
  title: string;
  isco: string;
  aliases: string[];
}

export interface RoleTitleSnapshot {
  source: string;
  version: string;
  language: string;
  occupations: SlimRoleOccupation[];
}

const ABBREVIATIONS: Record<string, string[]> = {
  swe: ["software developer"],
  qa: ["quality assurance"],
  ux: ["user experience"],
  ui: ["user interface"],
  hr: ["human resources"],
  cto: ["chief technology officer"],
  cfo: ["chief financial officer"],
  ceo: ["chief executive officer"],
  pm: ["project manager", "product manager"],
  sysadmin: ["system administrator"],
  devops: ["devops engineer"],
};

/**
 * Lightweight ESCO occupation title index (~1.2 MB vs 8.4 MB full skill graph).
 * Indexes lazily on demand so cold-start routes like `/api/jobs` expand target
 * titles without parsing 13,475 skills or validating Zod schemas at runtime.
 */
export class RoleTitleCatalog {
  readonly occupations: SlimRoleOccupation[];
  readonly version: string;
  private titleIndex: Map<string, SlimRoleOccupation[]> | undefined;
  private searchRows:
    | { occupation: SlimRoleOccupation; title: string; aliases: string[] }[]
    | undefined;

  constructor(readonly snapshot: RoleTitleSnapshot) {
    this.occupations = snapshot.occupations;
    this.version = snapshot.version;
  }

  private getTitleIndex(): Map<string, SlimRoleOccupation[]> {
    if (this.titleIndex) return this.titleIndex;
    const index = new Map<string, SlimRoleOccupation[]>();
    for (const occupation of this.occupations) {
      const labels = [occupation.title, ...occupation.aliases];
      for (const label of labels) {
        const key = normalizeCatalogText(label);
        const list = index.get(key);
        if (list) list.push(occupation);
        else index.set(key, [occupation]);
      }
    }
    this.titleIndex = index;
    return index;
  }

  private getSearchRows() {
    if (this.searchRows) return this.searchRows;
    this.searchRows = this.occupations.map((occupation) => ({
      occupation,
      title: normalizeCatalogText(occupation.title),
      aliases: occupation.aliases.map(normalizeCatalogText),
    }));
    return this.searchRows;
  }

  resolve(title: string): SlimRoleOccupation[] {
    const index = this.getTitleIndex();
    const key = normalizeCatalogText(title);
    const direct = index.get(key);
    if (direct) {
      const canonical = direct.filter((role) => normalizeCatalogText(role.title) === key);
      return canonical.length ? canonical : direct;
    }
    const base = key.replace(/^(senior|junior|lead|principal|staff)\s+/, "");
    const aliases = ABBREVIATIONS[key] ?? ABBREVIATIONS[base] ?? [base];
    const resolved = new Map<string, SlimRoleOccupation>();
    for (const alias of aliases) {
      for (const role of index.get(alias) ?? []) {
        resolved.set(role.id, role);
      }
    }
    return [...resolved.values()];
  }

  expandTitles(titles: string[]): string[] {
    if (!titles.length) return [];
    const labels: string[] = [];
    for (const title of titles.slice(0, 20)) {
      const resolved = this.resolve(title);
      if (resolved.length === 1) {
        labels.push(title, resolved[0].title, ...resolved[0].aliases.slice(0, 20));
      } else {
        labels.push(title);
      }
    }
    const deduped = new Map<string, string>();
    for (const label of labels) {
      if (label.trim().length > 1 && label.length <= 120) {
        deduped.set(normalizeCatalogText(label), label);
      }
    }
    return [...deduped.values()].slice(0, 100);
  }

  search(text: string, limit = 8): { items: RoleSearchItem[]; total: number } {
    const query = normalizeCatalogText(text);
    if (query.length < 2) return { items: [], total: 0 };
    const queries = ABBREVIATIONS[query] ?? [query];
    const found: { row: { occupation: SlimRoleOccupation; title: string; aliases: string[] }; score: number; matchedAlias?: string }[] = [];

    for (const row of this.getSearchRows()) {
      let score = 0;
      let matchedAlias: string | undefined;
      for (const q of queries) {
        const words = q.split(" ");
        const grade = (label: string) =>
          label === q
            ? 1000
            : label.startsWith(q)
              ? 800
              : words.every((word) => label.split(" ").some((part) => part.startsWith(word)))
                ? 600
                : label.includes(q)
                  ? 400
                  : 0;
        const titleScore = grade(row.title) + (grade(row.title) ? 10 : 0);
        if (titleScore > score) {
          score = titleScore;
          matchedAlias = undefined;
        }
        for (let i = 0; i < row.aliases.length; i++) {
          const aliasScore = grade(row.aliases[i]);
          if (aliasScore > score) {
            score = aliasScore;
            matchedAlias = row.occupation.aliases[i];
          }
        }
      }
      if (score > 0) {
        found.push({ row, score, matchedAlias });
      }
    }

    found.sort((a, b) => b.score - a.score || a.row.occupation.title.localeCompare(b.row.occupation.title));
    return {
      total: found.length,
      items: found.slice(0, Math.min(12, Math.max(1, limit))).map(({ row, matchedAlias }) => ({
        id: row.occupation.id,
        title: row.occupation.title,
        isco: row.occupation.isco,
        ...(matchedAlias ? { matchedAlias } : {}),
      })),
    };
  }
}

let titleCatalog: RoleTitleCatalog | undefined;

/**
 * Lazily imports the compact ESCO title snapshot inside request handlers so
 * Worker script startup does not parse JSON outside the event loop.
 */
export async function getRoleTitleCatalog(): Promise<RoleTitleCatalog> {
  if (!titleCatalog) {
    const mod = await import("@/data/roles/esco-titles.json");
    titleCatalog = new RoleTitleCatalog(mod.default as RoleTitleSnapshot);
  }
  return titleCatalog;
}
