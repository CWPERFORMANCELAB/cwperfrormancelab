/**
 * `next build` must never depend on the database: on Vercel it may be unreachable from the build machine (and
 * parallel build workers used to race to bootstrap it). During the build the public catalog comes from
 * config/seed-settings.ts; at runtime it's read from the database.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDb, type Db } from "@/db/client";
import { adminUsers } from "@/db/schema";
import { ensureAdminUser } from "@/lib/auth/bootstrap";
import { seedCatalog, toCatalog } from "@/lib/data/public";
import { isBuildPhase } from "@/lib/env";
import { listServices, loadSettings } from "@/lib/settings";
import { freshDb } from "./helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(() => {
  delete process.env.NEXT_PHASE;
});

describe("build phase", () => {
  it("getDb() refuses during `next build`, so build-time code can't quietly depend on the database", async () => {
    process.env.NEXT_PHASE = "phase-production-build";
    expect(isBuildPhase()).toBe(true);
    await expect(getDb()).rejects.toThrow(/next build/);
    delete process.env.NEXT_PHASE;
    await expect(getDb()).resolves.toBeTruthy();
  });

  it("the build-time catalog (from config) matches what a freshly seeded database serves", async () => {
    const [services, settings] = await Promise.all([listServices(db), loadSettings(db)]);
    expect(seedCatalog()).toEqual(toCatalog(services, settings));
  });
});

describe("first admin user", () => {
  it("is race-safe: instances bootstrapping at once create exactly one login and none of them fails", async () => {
    await db.delete(adminUsers);
    const saved = process.env.ADMIN_PASSWORD;
    process.env.ADMIN_PASSWORD = "a-real-temporary-password-123";
    try {
      // Simulate the race past the "does one exist?" check: every caller reaches the insert.
      const results = await Promise.all([ensureAdminUser(db), ensureAdminUser(db), ensureAdminUser(db)]);
      expect(results.filter(Boolean).length).toBeGreaterThanOrEqual(1);
      expect(await db.select().from(adminUsers)).toHaveLength(1);
    } finally {
      if (saved === undefined) delete process.env.ADMIN_PASSWORD;
      else process.env.ADMIN_PASSWORD = saved;
    }
  });
});
