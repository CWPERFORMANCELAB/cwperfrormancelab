import bcrypt from "bcryptjs";
import { business } from "@config/business";
import type { Db } from "@/db/client";
import { adminUsers } from "@/db/schema";
import { isStrict } from "@/lib/env";

/** Creates the single admin user on first run from ADMIN_EMAIL / ADMIN_PASSWORD. He changes the password after first sign-in. */
export async function ensureAdminUser(db: Db) {
  const [existing] = await db.select({ id: adminUsers.id }).from(adminUsers).limit(1);
  if (existing) return false;
  const email = (process.env.ADMIN_EMAIL || business.contact.email).toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "change-me-now";
  // The default password is only for the throwaway local database. Refuse it for any real Postgres too, so running a
  // script on a laptop against Supabase can't create a production login with a publicly known password.
  const realDatabase = Boolean(process.env.DATABASE_URL || process.env.MIGRATION_DATABASE_URL);
  if ((isStrict() || realDatabase) && password === "change-me-now") {
    throw new Error("Set ADMIN_PASSWORD before creating the admin user on a real database");
  }
  // Two instances can get here at once on a fresh database: the loser's insert is a no-op instead of an error.
  const inserted = await db
    .insert(adminUsers)
    .values({
      email,
      name: process.env.ADMIN_NAME || business.practitioner.name,
      passwordHash: await bcrypt.hash(password, 12),
    })
    .onConflictDoNothing({ target: adminUsers.email })
    .returning({ id: adminUsers.id });
  return inserted.length > 0;
}
