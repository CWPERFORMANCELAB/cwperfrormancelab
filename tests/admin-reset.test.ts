/** PRE-DEPLOY-FIXES #9: break-glass admin reset. */
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { adminSessions, adminUsers, auditLog } from "@/db/schema";
import { ensureAdminUser } from "@/lib/auth/bootstrap";
import { resetAdmin } from "@/lib/auth/reset";
import { addMinutes } from "@/lib/time";
import { freshDb } from "./helpers";

let db: Db;
let adminId: string;
beforeEach(async () => {
  db = await freshDb();
  await ensureAdminUser(db);
  const [a] = await db.select().from(adminUsers);
  adminId = a.id;
  await db.insert(adminSessions).values([
    { userId: adminId, tokenHash: "t1", mfaVerified: true, expiresAt: addMinutes(new Date(), 60) },
    { userId: adminId, tokenHash: "t2", mfaVerified: true, expiresAt: addMinutes(new Date(), 60) },
  ]);
});

describe("admin:reset", () => {
  it("sets a strong temporary password, revokes sessions and audits it", async () => {
    const [before] = await db.select().from(adminUsers);
    const r = await resetAdmin(db, { email: before.email.toUpperCase(), operator: "ops" });
    expect(r.temporaryPassword).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    expect(r.sessionsRevoked).toBe(2);

    const [after] = await db.select().from(adminUsers);
    expect(await bcrypt.compare(r.temporaryPassword, after.passwordHash)).toBe(true);
    expect(await bcrypt.compare("change-me-now", after.passwordHash)).toBe(false);
    expect(await db.select().from(adminSessions)).toHaveLength(0);

    const [log] = await db.select().from(auditLog).where(eq(auditLog.action, "auth.admin_reset"));
    expect(log).toMatchObject({ actor: "cli:ops", entityId: adminId });
  });

  it("refuses an unknown email", async () => {
    await expect(resetAdmin(db, { email: "nobody@example.com" })).rejects.toThrow(/No admin account/);
  });
});

describe("first admin user", () => {
  it("never gets the default password on a real database, even from a laptop script (not strict mode)", async () => {
    await db.delete(adminSessions);
    await db.delete(auditLog);
    await db.delete(adminUsers);
    const saved = { url: process.env.DATABASE_URL, mig: process.env.MIGRATION_DATABASE_URL, pw: process.env.ADMIN_PASSWORD };
    try {
      delete process.env.ADMIN_PASSWORD;
      process.env.MIGRATION_DATABASE_URL = "postgresql://u:p@db.example.supabase.co:5432/postgres";
      await expect(ensureAdminUser(db)).rejects.toThrow(/ADMIN_PASSWORD/);
      expect(await db.select().from(adminUsers)).toHaveLength(0);
      process.env.ADMIN_PASSWORD = "a-real-temporary-password-123";
      await expect(ensureAdminUser(db)).resolves.toBe(true);
    } finally {
      for (const [k, v] of [["DATABASE_URL", saved.url], ["MIGRATION_DATABASE_URL", saved.mig], ["ADMIN_PASSWORD", saved.pw]] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
