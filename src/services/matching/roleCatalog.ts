import type { RoleCatalogData } from "@/lib/validations/roleCatalog";
import { RoleCatalog } from "./catalogIndex";

export { RoleCatalog } from "./catalogIndex";

let catalog: RoleCatalog | undefined;

/**
 * Lazily loads the full ESCO occupation + skill graph on demand so Cloudflare
 * Workers script startup stays well under startup CPU limits.
 * Static snapshot integrity is verified at build/test time (`npm run catalog:check`).
 */
export async function getRoleCatalog(): Promise<RoleCatalog> {
  if (!catalog) {
    const mod = await import("@/data/roles/esco-en.json");
    catalog = new RoleCatalog(mod.default as RoleCatalogData);
  }
  return catalog;
}
