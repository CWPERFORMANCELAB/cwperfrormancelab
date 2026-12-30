/**
 * Admin auth (DECISIONS.md #2, #50): bcrypt password, DB-backed sessions in an httpOnly cookie. No two-factor step
 * (removed at the client's request, 2026-12-30): a correct password signs straight in.
 * Everything auth-related lives in this folder so it can be swapped for Supabase Auth later.
 */
import "server-only";
import bcrypt from "bcryptjs";
import { and, eq, gt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { adminSessions, adminUsers, type AdminUser } from "@/db/schema";
import { randomToken, sha256 } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { checkRateLimit } from "@/lib/rate-limit";
import { ensureAdminUser } from "./bootstrap";

export const SESSION_COOKIE = "cw_admin";

let _dummy: string | null = null;
const dummyHash = () => (_dummy ??= bcrypt.hashSync("timing-equaliser", 12));
const SESSION_HOURS = 12;

async function clientIp() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
}

export async function login(email: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = await getDb();
  await ensureAdminUser(db);
  const ip = await clientIp();
  const rl = await checkRateLimit(db, `login:${ip}`, { limit: 8, windowSec: 900 });
  if (!rl.ok) return { ok: false, error: "Too many attempts. Try again in 15 minutes." };

  const [user] = await db.select().from(adminUsers).where(eq(adminUsers.email, email.trim().toLowerCase()));
  // Compare against a dummy hash when the user doesn't exist to keep timing uniform.
  const ok = await bcrypt.compare(password, user?.passwordHash ?? dummyHash());
  if (!user || !ok) {
    await audit(db, { actor: email, action: "auth.login_failed", entityType: "admin", ip });
    return { ok: false, error: "Email or password is incorrect." };
  }
  const token = randomToken();
  const h = await headers();
  await db.insert(adminSessions).values({
    userId: user.id,
    tokenHash: sha256(token),
    mfaVerified: true, // column kept from the 2FA era; every session is complete once the password is right
    ip,
    userAgent: h.get("user-agent")?.slice(0, 200) ?? null,
    expiresAt: new Date(Date.now() + SESSION_HOURS * 3_600_000),
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_HOURS * 3600,
  });
  await db.update(adminUsers).set({ previousLoginAt: user.lastLoginAt, lastLoginAt: new Date() }).where(eq(adminUsers.id, user.id));
  await audit(db, { actor: user.email, action: "auth.login", entityType: "admin", ip });
  return { ok: true };
}

/** Deduplicated per request (React cache), so every page and data function can check auth for one DB query. */
export const currentSession = cache(async function currentSession() {
  await connection(); // always per-request (never prerendered)
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const [row] = await db
    .select({ s: adminSessions, u: adminUsers })
    .from(adminSessions)
    .innerJoin(adminUsers, eq(adminUsers.id, adminSessions.userId))
    .where(and(eq(adminSessions.tokenHash, sha256(token)), gt(adminSessions.expiresAt, new Date())));
  return row ?? null;
});

/**
 * Use at the top of EVERY admin page's data component, server action and admin data function — never rely on the
 * layout (layouts and pages render in parallel; layouts don't re-run on client navigation). Redirects to the login
 * page unless the session is valid.
 */
export async function requireAdmin(): Promise<AdminUser> {
  const s = await currentSession();
  if (!s) redirect("/admin/login");
  return s.u;
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const db = await getDb();
    await db.delete(adminSessions).where(eq(adminSessions.tokenHash, sha256(token)));
  }
  jar.delete(SESSION_COOKIE);
}

export async function changePassword(userId: string, current: string, next: string) {
  const db = await getDb();
  const [u] = await db.select().from(adminUsers).where(eq(adminUsers.id, userId));
  if (!u || !(await bcrypt.compare(current, u.passwordHash))) return { ok: false, error: "Current password is incorrect." };
  if (next.length < 12) return { ok: false, error: "Use at least 12 characters." };
  await db.update(adminUsers).set({ passwordHash: await bcrypt.hash(next, 12) }).where(eq(adminUsers.id, userId));
  await db.delete(adminSessions).where(eq(adminSessions.userId, userId));
  await audit(db, { actor: u.email, action: "auth.password_changed", entityType: "admin" });
  return { ok: true };
}
