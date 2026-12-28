/**
 * Gmail OAuth loopback helper (personal-mode Desktop OAuth client).
 *
 * Reads client credentials from:
 *   --client-id-file=<path>  or env GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET or
 *   %USERPROFILE%\.config\huntdeck\gmail-client.json  ({"clientId":"...","clientSecret":"..."})
 *
 * Requests only gmail.send + gmail.readonly, opens the browser, captures the
 * callback on 127.0.0.1, verifies the token against Gmail's profile endpoint,
 * and saves the refresh token OUTSIDE the repo in
 *   %USERPROFILE%\.config\huntdeck\gmail-oauth.json
 * Secrets are never printed. Use --push-fly to store them as Fly secrets for
 * huntdeck-job-worker (default app).
 */
import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";

const SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.readonly",
];
const CONFIG_DIR = join(homedir(), ".config", "huntdeck");
const CLIENT_FILE = join(CONFIG_DIR, "gmail-client.json");
const TOKEN_FILE = join(CONFIG_DIR, "gmail-oauth.json");

function argValue(name: string): string | null {
  const prefix = `--${name}=`;
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

interface ClientCreds {
  clientId: string;
  clientSecret: string;
}

function loadClient(): ClientCreds {
  const clientFile = argValue("client-id-file");
  if (clientFile && existsSync(clientFile)) {
    const parsed = JSON.parse(readFileSync(clientFile, "utf8")) as {
      clientId?: unknown;
      client_id?: unknown;
      clientSecret?: unknown;
      client_secret?: unknown;
      installed?: { client_id?: unknown; client_secret?: unknown };
    };
    const candidatesId = [parsed.clientId, parsed.client_id, parsed.installed?.client_id];
    const candidatesSecret = [parsed.clientSecret, parsed.client_secret, parsed.installed?.client_secret];
    const clientId = candidatesId.find((v): v is string => typeof v === "string" && v.length > 0);
    const clientSecret = candidatesSecret.find((v): v is string => typeof v === "string" && v.length > 0);
    if (clientId && clientSecret) return { clientId, clientSecret };
  }
  if (process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET) {
    return { clientId: process.env.GMAIL_CLIENT_ID, clientSecret: process.env.GMAIL_CLIENT_SECRET };
  }
  if (existsSync(CLIENT_FILE)) {
    const parsed = JSON.parse(readFileSync(CLIENT_FILE, "utf8")) as Partial<ClientCreds>;
    if (parsed.clientId && parsed.clientSecret) {
      return { clientId: parsed.clientId, clientSecret: parsed.clientSecret };
    }
  }
  throw new Error(
    `Missing OAuth client credentials. Create a Desktop OAuth client in personal mode and save {"clientId":"...","clientSecret":"..."} to ${CLIENT_FILE} (or pass --client-id-file).`,
  );
}

function base64url(buffer: Buffer): string {
  return buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function openBrowser(url: string) {
  try {
    if (process.platform === "win32") spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
    else if (process.platform === "darwin") spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    else spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
  } catch {
    // The URL is printed below as a fallback.
  }
}

async function main() {
  const client = loadClient();
  const state = randomBytes(24).toString("hex");
  const verifier = base64url(randomBytes(64));
  const challenge = base64url(createHash("sha256").update(verifier).digest());

  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not bind loopback callback port.");
  const redirectUri = `http://127.0.0.1:${address.port}`;

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", client.clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", SCOPES.join(" "));
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("prompt", "consent");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", challenge);
  authUrl.searchParams.set("code_challenge_method", "S256");

  const codePromise = new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timed out waiting for Google sign-in.")), 10 * 60 * 1000);
    server.on("request", (req, res) => {
      try {
        const url = new URL(req.url ?? "/", redirectUri);
        if (url.pathname !== "/") {
          res.writeHead(404).end("Not found");
          return;
        }
        const returnedState = url.searchParams.get("state");
        const error = url.searchParams.get("error");
        const code = url.searchParams.get("code");
        if (error) {
          res.writeHead(400, { "Content-Type": "text/plain" }).end(`Google sign-in was not completed (${error}). You can close this tab.`);
          clearTimeout(timeout);
          reject(new Error(`Google OAuth error: ${error}`));
          return;
        }
        if (!code || returnedState !== state) {
          res.writeHead(400, { "Content-Type": "text/plain" }).end("Invalid OAuth callback.");
          clearTimeout(timeout);
          reject(new Error("Invalid OAuth callback state or missing code."));
          return;
        }
        res.writeHead(200, { "Content-Type": "text/plain" }).end("Gmail connected. You can close this tab.");
        clearTimeout(timeout);
        resolve(code);
      } catch {
        res.writeHead(500).end("OAuth callback failed.");
      }
    });
  });

  console.log("Open this URL if the browser did not open:\n" + authUrl.toString());
  openBrowser(authUrl.toString());

  const code = await codePromise;
  server.close();

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: client.clientId,
      client_secret: client.clientSecret,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
  });
  const tokenJson = (await tokenResponse.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!tokenResponse.ok || !tokenJson.access_token) {
    throw new Error(`Token exchange failed: ${tokenJson.error ?? tokenResponse.status}`);
  }
  if (!tokenJson.refresh_token) {
    throw new Error("Google did not return a refresh token. Remove prior access at myaccount.google.com/permissions and retry.");
  }

  const profileResponse = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  if (!profileResponse.ok) throw new Error(`Gmail profile check failed (${profileResponse.status}).`);
  const profile = (await profileResponse.json()) as { emailAddress?: string; messagesTotal?: number; threadsTotal?: number };
  if (!profile.emailAddress) throw new Error("Gmail profile did not include an email address.");

  mkdirSync(CONFIG_DIR, { recursive: true });
  const record = {
    clientId: client.clientId,
    clientSecret: client.clientSecret,
    refreshToken: tokenJson.refresh_token,
    userEmail: profile.emailAddress,
    scopes: (tokenJson.scope ?? SCOPES.join(" ")).split(/\s+/),
    createdAt: new Date().toISOString(),
  };
  writeFileSync(TOKEN_FILE, JSON.stringify(record, null, 2), { encoding: "utf8", mode: 0o600 });

  const pushed: string[] = [];
  if (process.argv.includes("--push-fly")) {
    const app = argValue("app") ?? "huntdeck-job-worker";
    const lines = [
      `GMAIL_CLIENT_ID=${client.clientId}`,
      `GMAIL_CLIENT_SECRET=${client.clientSecret}`,
      `GMAIL_REFRESH_TOKEN=${tokenJson.refresh_token}`,
      `GMAIL_USER_EMAIL=${profile.emailAddress}`,
    ].join("\n");
    for (const key of ["GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN", "GMAIL_USER_EMAIL"]) {
      pushed.push(key);
    }
    const result = spawnSync("fly", ["secrets", "import", "-a", app], {
      input: lines,
      encoding: "utf8",
    });
    if (result.status !== 0) {
      throw new Error(`fly secrets import failed: ${(result.stderr ?? "").slice(0, 200)}`);
    }
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        userEmail: profile.emailAddress,
        scopes: record.scopes,
        mailbox: {
          messagesTotal: profile.messagesTotal ?? 0,
          threadsTotal: profile.threadsTotal ?? 0,
        },
        savedTo: TOKEN_FILE,
        pushedFlySecrets: pushed,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Gmail OAuth failed.");
  process.exitCode = 1;
});
