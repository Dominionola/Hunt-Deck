import { AsyncLocalStorage } from "node:async_hooks";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

/**
 * Prisma Client Singleton (Node.js) and Request-Scoped Client (Cloudflare Workers).
 *
 * In Cloudflare Workers (workerd), TCP sockets opened to PostgreSQL inside one request
 * belong exclusively to that request's I/O context. Sharing a module-level pg.Pool
 * across requests causes the Workers runtime to cancel subsequent requests as hung.
 */

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  pgPool: Pool | undefined;
};

const requestDbStorage = new AsyncLocalStorage<PrismaClient>();

export function isCloudflareWorkersRuntime(): boolean {
  return (
    typeof navigator !== "undefined" &&
    navigator.userAgent === "Cloudflare-Workers"
  );
}

export interface RequestScopedDbDeps {
  getScopedClient: () => PrismaClient | undefined;
  createClient: () => {
    client: PrismaClient;
    close: () => Promise<void>;
  };
}

function createShortLivedClient(connectionString: string): {
  client: PrismaClient;
  close: () => Promise<void>;
} {
  const pool = new Pool({
    connectionString,
    max: 2,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 500,
  });
  const adapter = new PrismaPg(pool);
  const client = new PrismaClient({ adapter, log: [] });
  return {
    client,
    close: async () => {
      await client.$disconnect().catch(() => {});
      await pool.end().catch(() => {});
    },
  };
}

const RAW_OR_LIFECYCLE_METHODS = new Set([
  "$queryRaw",
  "$executeRaw",
  "$queryRawUnsafe",
  "$executeRawUnsafe",
]);

/**
 * Create a PrismaClient proxy that never leaks TCP sockets across Cloudflare Worker requests.
 * Reuses an active request-scoped client when called inside `runWithDbSession`, or creates
 * and disposes an isolated client around each operation / `$transaction`.
 */
export function createRequestScopedDbProxy(
  connectionString: string,
  overrides?: Partial<RequestScopedDbDeps>,
): PrismaClient {
  const deps: RequestScopedDbDeps = {
    getScopedClient: () => requestDbStorage.getStore(),
    createClient: () => createShortLivedClient(connectionString),
    ...overrides,
  };

  async function withIsolatedClient<T>(fn: (client: PrismaClient) => Promise<T>): Promise<T> {
    const active = deps.getScopedClient();
    if (active) {
      return fn(active);
    }
    const { client, close } = deps.createClient();
    try {
      return await fn(client);
    } finally {
      await close();
    }
  }

  return new Proxy({} as PrismaClient, {
    get(_target, prop) {
      if (prop === "then" || typeof prop === "symbol") {
        return undefined;
      }

      if (prop === "$disconnect" || prop === "$connect") {
        return async () => {};
      }

      if (prop === "$transaction") {
        return (arg: unknown, options?: unknown) =>
          withIsolatedClient((client) => {
            if (typeof arg !== "function") {
              throw new Error(
                "Array-form db.$transaction is not supported in Cloudflare Workers request-scoped mode; use callback form.",
              );
            }
            return (client.$transaction as (fn: unknown, opts?: unknown) => Promise<unknown>)(
              arg,
              options,
            );
          });
      }

      if (typeof prop === "string" && RAW_OR_LIFECYCLE_METHODS.has(prop)) {
        return (...args: unknown[]) =>
          withIsolatedClient((client) => {
            const method = (client as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[prop];
            return Reflect.apply(method, client, args);
          });
      }

      // Model delegate (e.g. db.user.findUnique, db.resume.count, ...)
      return new Proxy(
        {},
        {
          get(_modelTarget, methodProp) {
            if (typeof methodProp !== "string" || methodProp === "then") {
              return undefined;
            }
            return (...args: unknown[]) =>
              withIsolatedClient((client) => {
                const delegate = (client as unknown as Record<string, Record<string, (...a: unknown[]) => Promise<unknown>>>)[
                  String(prop)
                ];
                return Reflect.apply(delegate[methodProp], delegate, args);
              });
          },
        },
      );
    },
  });
}

function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    return new PrismaClient({ log: [] });
  }

  if (isCloudflareWorkersRuntime()) {
    return createRequestScopedDbProxy(connectionString);
  }

  const pool = globalForPrisma.pgPool ?? new Pool({ connectionString });
  if (process.env.NODE_ENV !== "production") {
    globalForPrisma.pgPool = pool;
  }

  const adapter = new PrismaPg(pool);
  return new PrismaClient({
    adapter,
    log: [],
  });
}

export const db = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production" && !isCloudflareWorkersRuntime()) {
  globalForPrisma.prisma = db;
}

/**
 * Share a single short-lived PostgreSQL connection pool across multiple `db.*` calls
 * within one HTTP request on Cloudflare Workers, closing it cleanly before return.
 */
export async function runWithDbSession<T>(fn: () => Promise<T>): Promise<T> {
  if (!isCloudflareWorkersRuntime() || requestDbStorage.getStore()) {
    return fn();
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    return fn();
  }
  const { client, close } = createShortLivedClient(connectionString);
  try {
    return await requestDbStorage.run(client, fn);
  } finally {
    await close();
  }
}
