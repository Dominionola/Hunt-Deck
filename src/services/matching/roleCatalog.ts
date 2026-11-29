import type { RoleCatalogData } from "@/lib/validations/roleCatalog";
import { RoleCatalog } from "./catalogIndex";
import data from "@/data/roles/esco-en.json";

export { RoleCatalog } from "./catalogIndex";

let catalog: RoleCatalog | undefined;

/**
 * Returns the full ESCO occupation + skill graph.
 * Static snapshot integrity is verified at build/test time (`npm run catalog:check`),
 * avoiding expensive runtime Zod validation across 8.4 MB of JSON on cold starts.
 */
export function getRoleCatalog(): RoleCatalog {
  return (catalog ??= new RoleCatalog(data as RoleCatalogData));
}
