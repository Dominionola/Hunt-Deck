import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AsyncLocalStorage } from "node:async_hooks";
import type { PrismaClient } from "@prisma/client";
import { createRequestScopedDbProxy } from "../../src/lib/db";
import { getRoleTitleCatalog } from "../../src/services/matching/roleTitleIndex";
import { getRoleCatalog } from "../../src/services/matching/roleCatalog";
import { normalizeCatalogText } from "../../src/services/matching/roleText";

describe("Workers Request-Scoped DB Proxy", () => {
  it("creates and disposes an isolated client around each operation when no scope is active", async () => {
    let created = 0;
    let closed = 0;
    const proxy = createRequestScopedDbProxy("postgresql://u:p@localhost:5432/db", {
      getScopedClient: () => undefined,
      createClient: () => {
        created++;
        const mockClient = {
          user: {
            findUnique: async ({ where }: { where: { id: string } }) => ({ id: where.id }),
          },
          $queryRaw: async () => [{ ok: 1 }],
          $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
            fn({ resume: { upsert: async () => ({ id: "r1" }) } }),
        } as unknown as PrismaClient;
        return {
          client: mockClient,
          close: async () => {
            closed++;
          },
        };
      },
    });

    const user = await (proxy as unknown as { user: { findUnique: (a: unknown) => Promise<{ id: string }> } }).user.findUnique({ where: { id: "u1" } });
    assert.equal(user.id, "u1");
    assert.equal(created, 1);
    assert.equal(closed, 1);

    const raw = await (proxy as unknown as { $queryRaw: () => Promise<Array<{ ok: number }>> }).$queryRaw();
    assert.equal(raw[0].ok, 1);
    assert.equal(created, 2);
    assert.equal(closed, 2);

    const txResult = await (proxy as unknown as { $transaction: (fn: (tx: { resume: { upsert: () => Promise<{ id: string }> } }) => Promise<{ id: string }>) => Promise<{ id: string }> }).$transaction(
      async (tx) => tx.resume.upsert(),
    );
    assert.equal(txResult.id, "r1");
    assert.equal(created, 3);
    assert.equal(closed, 3);
  });

  it("reuses a single scoped client inside a request session without closing between queries", async () => {
    const storage = new AsyncLocalStorage<PrismaClient>();
    let created = 0;
    let closed = 0;
    const proxy = createRequestScopedDbProxy("postgresql://u:p@localhost:5432/db", {
      getScopedClient: () => storage.getStore(),
      createClient: () => {
        created++;
        return {
          client: {} as PrismaClient,
          close: async () => {
            closed++;
          },
        };
      },
    });

    const scoped = {
      user: { findUnique: async () => ({ id: "scoped" }) },
      profile: { findUnique: async () => ({ userId: "scoped" }) },
    } as unknown as PrismaClient;

    await storage.run(scoped, async () => {
      const u = await (proxy as unknown as { user: { findUnique: () => Promise<{ id: string }> } }).user.findUnique();
      const p = await (proxy as unknown as { profile: { findUnique: () => Promise<{ userId: string }> } }).profile.findUnique();
      assert.equal(u.id, "scoped");
      assert.equal(p.userId, "scoped");
    });

    assert.equal(created, 0);
    assert.equal(closed, 0);
  });
});

describe("Lightweight ESCO Title Index", () => {
  it("matches full catalog title expansion and role search results identically", async () => {
    const slim = await getRoleTitleCatalog();
    const full = await getRoleCatalog();

    assert.equal(slim.version, full.snapshot.version);
    assert.equal(slim.occupations.length, full.occupations.length);
    assert.deepEqual(slim.expandTitles(["SWE", "Custom Role"]), full.expandTitles(["SWE", "Custom Role"]));
    assert.deepEqual(slim.search("data analyst", 8), full.search("data analyst", 8));
    assert.deepEqual(slim.search("SWE", 8), full.search("SWE", 8));
  });

  it("normalizes ASCII and accented Unicode inputs cleanly", () => {
    assert.equal(
      normalizeCatalogText("Senior Software & Systems Engineer (C++/C#)"),
      "senior software and systems engineer c++ c#",
    );
    assert.equal(normalizeCatalogText("Développeur Café"), "developpeur cafe");
  });
});
