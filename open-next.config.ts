// default open-next.config.ts file created by @opennextjs/cloudflare
import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";

// defineCloudflareConfig returns OpenNextConfig which includes buildCommand
// We cast to any to bypass CloudflareOverrides type restriction
const config = defineCloudflareConfig({
	incrementalCache: r2IncrementalCache,
} as any);

// Override default buildCommand (which is `npm run build`) to avoid recursion:
// opennextjs-cloudflare build calls buildCommand → npm run build → opennextjs-cloudflare build → ...
config.buildCommand = "next build --webpack";

export default config;
