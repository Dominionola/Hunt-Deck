/**
 * Mailbox abstraction for the feedback-guess loop.
 * Production uses Gmail OAuth (credentials in the secret manager via env);
 * tests and local replays use the in-memory mailbox.
 */

export interface MailboxSendInput {
  to: string;
  subject: string;
  body: string;
  /** Deterministic RFC 5322 Message-ID header, e.g. <feedback-loop-case123@huntdeck.app>. */
  rfcMessageId: string;
  /** Reply inside an existing thread when provided (if still readable). */
  threadId?: string;
  /** RFC Message-ID of the message being replied to (original first email). */
  inReplyTo?: string;
}

export interface MailboxSentRef {
  mailbox: string;
  messageId: string;
  threadId: string;
}

export interface MailboxSentCopy extends MailboxSentRef {
  to: string;
  subject: string;
  body: string;
}

export interface MailboxThreadMessage {
  messageId: string;
  from: string;
  body: string;
}

export interface MailboxThreadStatus {
  threadId: string;
  /** True when the thread exists and is readable in the mailbox. */
  readable: boolean;
  replyFound: boolean;
  replyMessageId: string | null;
  /** All messages currently in the thread, including our sent copy. */
  messages: MailboxThreadMessage[];
}

export interface FeedbackMailbox {
  readonly name: string;
  sendMessage(input: MailboxSendInput): Promise<MailboxSentRef>;
  getSentMessage(messageId: string): Promise<MailboxSentCopy | null>;
  findSentByRfcMessageId(rfcMessageId: string): Promise<MailboxSentRef | null>;
  checkThread(threadId: string, sentMessageId: string): Promise<MailboxThreadStatus>;
}

export function deterministicRfcMessageId(caseId: string, domain = "huntdeck.app"): string {
  return `<feedback-loop-${caseId}@${domain}>`;
}

export function normalizeBodyForComparison(body: string): string {
  return body.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

/** True when the sent copy's recipient, subject and body match the approved draft. */
export function sentCopyMatches(
  sent: MailboxSentCopy | null,
  expected: { to: string; subject: string; body: string },
): boolean {
  if (!sent) return false;
  if (sent.to.trim().toLowerCase() !== expected.to.trim().toLowerCase()) return false;
  if (sent.subject.trim() !== expected.subject.trim()) return false;
  return normalizeBodyForComparison(sent.body) === normalizeBodyForComparison(expected.body);
}

// ---------------------------------------------------------------------------
// In-memory mailbox (tests, replay, local dry runs)
// ---------------------------------------------------------------------------

export interface MemoryMailbox extends FeedbackMailbox {
  readonly sent: Array<MailboxSentCopy & { rfcMessageId: string }>;
  sendCalls: number;
  /** Simulate an uncertain send: store the message, then throw (client timeout). */
  failNextSendAfterStore(): void;
  /** Simulate a reply arriving in the sent thread. */
  deliverReply(threadId: string, reply: { from: string; body: string }): { messageId: string; threadId: string };
}

export function createMemoryMailbox(options?: { name?: string }): MemoryMailbox {
  const name = options?.name ?? "gmail";
  type ThreadEntry = {
    messageId: string;
    from: string;
    body: string;
    sent: boolean;
    rfcMessageId?: string;
    replies: Array<{ messageId: string; from: string; body: string }>;
  };
  const messages: Array<MailboxSentCopy & { rfcMessageId: string; threadId: string; replies: Array<{ messageId: string; from: string; body: string }> }> = [];
  const threads = new Map<string, Map<string, ThreadEntry>>();
  let messageSeq = 0;
  let failNextAfterStore = false;

  const threadEntries = (threadId: string) => {
    let map = threads.get(threadId);
    if (!map) {
      map = new Map();
      threads.set(threadId, map);
    }
    return map;
  };

  const mailbox: MemoryMailbox = {
    name,
    sent: messages,
    sendCalls: 0,
    failNextSendAfterStore() {
      failNextAfterStore = true;
    },
    deliverReply(threadId, reply) {
      const entries = threads.get(threadId);
      if (!entries) throw new Error("Thread not found.");
      const messageId = `reply-${messageSeq + entries.size + 1}`;
      const entry: ThreadEntry = { messageId, from: reply.from, body: reply.body, sent: false, replies: [] };
      entries.set(messageId, entry);
      const target = messages.find((message) => message.threadId === threadId);
      target?.replies.push({ messageId, from: reply.from, body: reply.body });
      return { messageId, threadId };
    },
    async sendMessage(input) {
      mailbox.sendCalls++;
      messageSeq++;
      let threadId = `thread-${messageSeq}`;
      if (input.threadId && threads.has(input.threadId)) {
        threadId = input.threadId;
      }
      const stored = {
        mailbox: name,
        messageId: `msg-${messageSeq}`,
        threadId,
        to: input.to,
        subject: input.subject,
        body: normalizeBodyForComparison(input.body),
        rfcMessageId: input.rfcMessageId,
        replies: [] as Array<{ messageId: string; from: string; body: string }>,
      };
      messages.push(stored);
      threadEntries(threadId).set(stored.messageId, {
        messageId: stored.messageId,
        from: "me",
        body: stored.body,
        sent: true,
        rfcMessageId: input.rfcMessageId,
        replies: stored.replies,
      });
      if (failNextAfterStore) {
        failNextAfterStore = false;
        throw new Error("Mailbox send timed out after accepting the message.");
      }
      return { mailbox: name, messageId: stored.messageId, threadId: stored.threadId };
    },
    async getSentMessage(messageId) {
      const found = messages.find((message) => message.messageId === messageId);
      if (!found) return null;
      return {
        mailbox: found.mailbox,
        messageId: found.messageId,
        threadId: found.threadId,
        to: found.to,
        subject: found.subject,
        body: found.body,
      };
    },
    async findSentByRfcMessageId(rfcMessageId) {
      const found = messages.find((message) => message.rfcMessageId === rfcMessageId);
      if (!found) return null;
      return { mailbox: found.mailbox, messageId: found.messageId, threadId: found.threadId };
    },
    async checkThread(threadId, sentMessageId) {
      const entries = threads.get(threadId);
      if (!entries) return { threadId, readable: false, replyFound: false, replyMessageId: null, messages: [] };
      const all = [...entries.values()].map((entry) => ({
        messageId: entry.messageId,
        from: entry.from,
        body: entry.body,
      }));
      const reply = all.find((message) => message.messageId !== sentMessageId && !entries.get(message.messageId)?.sent) ?? null;
      return {
        threadId,
        readable: true,
        replyFound: Boolean(reply),
        replyMessageId: reply?.messageId ?? null,
        messages: all,
      };
    },
  };
  return mailbox;
}

// ---------------------------------------------------------------------------
// Gmail API mailbox (OAuth refresh token from the secret manager)
// ---------------------------------------------------------------------------

export interface GmailMailboxConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  userEmail: string;
  /** Optional verified Gmail send-as alias (for example alerts@huntdeck.app). */
  fromEmail?: string;
  fetcher?: typeof fetch;
  tokenEndpoint?: string;
  apiBase?: string;
}

interface GmailMessagePart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailMessagePart[];
}

function decodeBase64Url(data: string): string {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function extractPlainText(payload: GmailMessagePart | undefined): string {
  if (!payload) return "";
  if (payload.mimeType === "text/plain" && payload.body?.data) return decodeBase64Url(payload.body.data);
  for (const part of payload.parts ?? []) {
    const text = extractPlainText(part);
    if (text) return text;
  }
  if (payload.body?.data) return decodeBase64Url(payload.body.data);
  return "";
}

function headerValue(headers: Array<{ name?: string; value?: string }> | undefined, name: string): string {
  return headers?.find((header) => header.name?.toLowerCase() === name.toLowerCase())?.value ?? "";
}

function encodeHeader(value: string): string {
  return /^[\x20-\x7E]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

export function createGmailMailbox(config: GmailMailboxConfig): FeedbackMailbox {
  const fetcher = config.fetcher ?? globalThis.fetch;
  const apiBase = (config.apiBase ?? "https://gmail.googleapis.com/gmail/v1").replace(/\/+$/, "");
  const tokenEndpoint = config.tokenEndpoint ?? "https://oauth2.googleapis.com/token";
  let cachedToken: { value: string; expiresAt: number } | null = null;

  async function accessToken(): Promise<string> {
    const now = Date.now();
    if (cachedToken && cachedToken.expiresAt > now + 30_000) return cachedToken.value;
    const response = await fetcher(tokenEndpoint, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: config.refreshToken,
      }).toString(),
    });
    if (!response.ok) throw new Error(`Gmail OAuth token refresh failed with status ${response.status}.`);
    const json = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) throw new Error("Gmail OAuth response did not include an access token.");
    cachedToken = { value: json.access_token, expiresAt: now + (json.expires_in ?? 3600) * 1000 };
    return cachedToken.value;
  }

  async function gmailFetch(path: string, init?: RequestInit): Promise<Response> {
    const token = await accessToken();
    return fetcher(`${apiBase}${path}`, {
      ...init,
      signal: AbortSignal.timeout(15_000),
      headers: {
        ...(init?.headers ?? {}),
        Authorization: `Bearer ${token}`,
      },
    });
  }

  async function rawMessage(messageId: string): Promise<{
    id: string;
    threadId: string;
    labelIds?: string[];
    snippet?: string;
    payload?: {
      headers?: Array<{ name?: string; value?: string }>;
      body?: { data?: string };
      parts?: GmailMessagePart[];
    };
  } | null> {
    const response = await gmailFetch(`/users/me/messages/${encodeURIComponent(messageId)}?format=full`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Gmail message lookup failed with status ${response.status}.`);
    return (await response.json()) as Awaited<ReturnType<typeof rawMessage>>;
  }

  const mailbox: FeedbackMailbox = {
    name: "gmail",
    async sendMessage(input) {
      const fromAddress = config.fromEmail?.trim() || config.userEmail;
      const lines = [`From: ${fromAddress}`, `To: ${input.to}`, `Subject: ${encodeHeader(input.subject)}`, `Message-ID: ${input.rfcMessageId}`];
      if (input.inReplyTo) {
        lines.push(`In-Reply-To: ${input.inReplyTo}`, `References: ${input.inReplyTo}`);
      }
      lines.push("MIME-Version: 1.0", 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: 8bit", "", input.body, "");
      const raw = Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
      const response = await gmailFetch("/users/me/messages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input.threadId ? { raw, threadId: input.threadId } : { raw }),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new Error(`Gmail send failed with status ${response.status}.`);
      }
      const json = (await response.json()) as { id?: string; threadId?: string };
      if (!json.id || !json.threadId) throw new Error("Gmail send response was missing message or thread IDs.");
      return { mailbox: "gmail", messageId: json.id, threadId: json.threadId };
    },
    async getSentMessage(messageId) {
      const message = await rawMessage(messageId);
      if (!message) return null;
      const headers = message.payload?.headers;
      const to = headerValue(headers, "To");
      const subject = headerValue(headers, "Subject");
      const body = extractPlainText(message.payload);
      const effectiveBody = body || message.snippet || "";
      return {
        mailbox: "gmail",
        messageId: message.id,
        threadId: message.threadId,
        to,
        subject,
        body: normalizeBodyForComparison(effectiveBody),
      };
    },
    async findSentByRfcMessageId(rfcMessageId) {
      const query = `in:sent rfc822msgid:${rfcMessageId}`;
      const response = await gmailFetch(`/users/me/messages?q=${encodeURIComponent(query)}`);
      if (!response.ok) throw new Error(`Gmail Sent lookup failed with status ${response.status}.`);
      const json = (await response.json()) as { messages?: Array<{ id?: string; threadId?: string }> };
      const first = json.messages?.[0];
      if (!first?.id || !first.threadId) return null;
      return { mailbox: "gmail", messageId: first.id, threadId: first.threadId };
    },
    async checkThread(threadId, sentMessageId) {
      const response = await gmailFetch(`/users/me/threads/${encodeURIComponent(threadId)}?format=full`);
      if (!response.ok) throw new Error(`Gmail thread lookup failed with status ${response.status}.`);
      const json = (await response.json()) as {
        id?: string;
        messages?: Array<{
          id?: string;
          payload?: { headers?: Array<{ name?: string; value?: string }>; body?: { data?: string }; parts?: GmailMessagePart[] };
          snippet?: string;
        }>;
      };
      const readable = Boolean(json.id);
      const messages: MailboxThreadMessage[] = [];
      for (const message of json.messages ?? []) {
        if (!message.id) continue;
        const body = extractPlainText(message.payload) || message.snippet || "";
        messages.push({
          messageId: message.id,
          from: headerValue(message.payload?.headers, "From"),
          body: normalizeBodyForComparison(body),
        });
      }
      const reply = messages.find((message) => message.messageId !== sentMessageId) ?? null;
      return {
        threadId,
        readable,
        replyFound: Boolean(reply),
        replyMessageId: reply?.messageId ?? null,
        messages,
      };
    },
  };
  return mailbox;
}

export function createGmailMailboxFromEnv(
  env: Record<string, string | undefined> = process.env,
  fetcher?: typeof fetch,
): FeedbackMailbox | null {
  const clientId = env.GMAIL_CLIENT_ID?.trim();
  const clientSecret = env.GMAIL_CLIENT_SECRET?.trim();
  const refreshToken = env.GMAIL_REFRESH_TOKEN?.trim();
  const userEmail = env.GMAIL_USER_EMAIL?.trim();
  const fromEmail = env.GMAIL_FROM_EMAIL?.trim() || undefined;
  if (!clientId || !clientSecret || !refreshToken || !userEmail) return null;
  return createGmailMailbox({ clientId, clientSecret, refreshToken, userEmail, fromEmail, fetcher });
}
