/**
 * Release lookup for feedback-recheck: a proposed fix counts only when the PR
 * is merged AND the release actually contains its merge commit. A merged
 * change alone never proves the release includes it.
 */

export interface ReleaseInclusionResult {
  /** Lookup completed (true) vs API/parse failure (false -> hold). */
  ok: boolean;
  merged: boolean;
  includedInRelease: boolean;
  detail: string;
  mergeCommitSha?: string;
  releaseRef?: string;
}

export interface ReleaseLookup {
  checkIncluded(input: { fixProposalRef: string; releaseVersion: string }): Promise<ReleaseInclusionResult>;
}

export interface ParsedPullRequestRef {
  owner: string;
  repo: string;
  number: number;
}

export function parsePullRequestRef(fixProposalRef: string, defaultRepo: string): ParsedPullRequestRef | null {
  const ref = fixProposalRef.trim();
  const defaultParts = defaultRepo.split("/");
  if (defaultParts.length !== 2) return null;
  const [defaultOwner, defaultRepoName] = defaultParts;

  const urlMatch = ref.match(/github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)/i);
  if (urlMatch) {
    return { owner: urlMatch[1], repo: urlMatch[2], number: Number.parseInt(urlMatch[3], 10) };
  }
  const fullMatch = ref.match(/^([^/\s#]+)\/([^/\s#]+)#(\d+)$/);
  if (fullMatch) {
    return { owner: fullMatch[1], repo: fullMatch[2], number: Number.parseInt(fullMatch[3], 10) };
  }
  const shortMatch = ref.match(/^(?:#|PR\s*#?)?(\d+)$/i);
  if (shortMatch) {
    return { owner: defaultOwner, repo: defaultRepoName, number: Number.parseInt(shortMatch[1], 10) };
  }
  return null;
}

export interface GitHubReleaseLookupConfig {
  repo: string;
  token?: string;
  apiBase?: string;
  fetcher?: typeof fetch;
}

export function createGitHubReleaseLookup(config: GitHubReleaseLookupConfig): ReleaseLookup {
  const apiBase = (config.apiBase ?? "https://api.github.com").replace(/\/+$/, "");
  const fetcher = config.fetcher ?? globalThis.fetch;

  async function githubGet(path: string): Promise<Response> {
    return fetcher(`${apiBase}${path}`, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "huntdeck-feedback-recheck",
        ...(config.token ? { Authorization: `Bearer ${config.token}` } : {}),
      },
      signal: AbortSignal.timeout(15_000),
    });
  }

  return {
    async checkIncluded({ fixProposalRef, releaseVersion }): Promise<ReleaseInclusionResult> {
      const parsed = parsePullRequestRef(fixProposalRef, config.repo);
      if (!parsed) {
        return { ok: false, merged: false, includedInRelease: false, detail: "invalid_pr_reference" };
      }
      try {
        const prResponse = await githubGet(`/repos/${parsed.owner}/${parsed.repo}/pulls/${parsed.number}`);
        if (!prResponse.ok) {
          return { ok: false, merged: false, includedInRelease: false, detail: `pr_lookup_${prResponse.status}` };
        }
        const pr = (await prResponse.json()) as {
          merged?: boolean;
          merged_at?: string | null;
          merge_commit_sha?: string | null;
        };
        const mergeCommitSha = pr.merge_commit_sha ?? undefined;
        const merged = Boolean(pr.merged && pr.merged_at && mergeCommitSha);
        if (!merged || !mergeCommitSha) {
          return { ok: true, merged: false, includedInRelease: false, detail: "not_merged" };
        }

        let releaseRef = releaseVersion;
        const releaseResponse = await githubGet(
          `/repos/${parsed.owner}/${parsed.repo}/releases/tags/${encodeURIComponent(releaseVersion)}`,
        );
        if (releaseResponse.ok) {
          const release = (await releaseResponse.json()) as { tag_name?: string };
          if (release.tag_name) releaseRef = release.tag_name;
        } else {
          await releaseResponse.body?.cancel().catch(() => {});
          // Allow releaseVersion to be a plain tag or commit SHA too.
        }

        const compareResponse = await githubGet(
          `/repos/${parsed.owner}/${parsed.repo}/compare/${mergeCommitSha}...${encodeURIComponent(releaseRef)}`,
        );
        if (!compareResponse.ok) {
          return {
            ok: false,
            merged: true,
            includedInRelease: false,
            detail: `release_compare_${compareResponse.status}`,
            mergeCommitSha,
            releaseRef,
          };
        }
        const compare = (await compareResponse.json()) as { status?: string };
        const included = compare.status === "ahead" || compare.status === "identical";
        return {
          ok: true,
          merged: true,
          includedInRelease: included,
          detail: included ? `included_in_${releaseRef}` : `release_${releaseRef}_does_not_contain_fix`,
          mergeCommitSha,
          releaseRef,
        };
      } catch {
        return { ok: false, merged: false, includedInRelease: false, detail: "release_lookup_error" };
      }
    },
  };
}

export function createGitHubReleaseLookupFromEnv(
  env: Record<string, string | undefined> = process.env,
  fetcher?: typeof fetch,
): ReleaseLookup {
  const repo = env.GITHUB_REPOSITORY?.trim() || "Dominionola/Hunt-Deck";
  return createGitHubReleaseLookup({ repo, token: env.GITHUB_TOKEN?.trim() || undefined, fetcher });
}
