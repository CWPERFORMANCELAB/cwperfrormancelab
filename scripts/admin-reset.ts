/**
 * npm run admin:reset -- --email christopher@example.com
 *
 * Break-glass recovery when the admin has lost their password.
 * Sets a random temporary password (printed once), revokes every session, and writes to the audit log. Needs the production DATABASE_URL — see RUNBOOK.md.
 */
import "./env";
import os from "node:os";
import { getDb } from "../src/db/client";
import { resetAdmin } from "../src/lib/auth/reset";

const args = process.argv.slice(2);
const emailIdx = args.indexOf("--email");
const email = emailIdx >= 0 ? args[emailIdx + 1] : undefined;
if (!email || email.startsWith("--")) {
  console.error("Usage: npm run admin:reset -- --email <admin email>");
  process.exit(1);
}

getDb()
  .then((db) => resetAdmin(db, { email, operator: os.userInfo().username }))
  .then((r) => {
    console.log(`\n✓ Admin account reset: ${r.email}`);
    console.log(`  Temporary password (shown once): ${r.temporaryPassword}`);
    console.log(`  Sessions revoked: ${r.sessionsRevoked}`);
    console.log("\n  Give the password to the admin over a separate channel (phone call), and ask them to change it");
    console.log("  in Dashboard → Settings → Account straight after signing in.\n");
    process.exit(0);
  })
  .catch((e) => {
    console.error("✗", e.message ?? e);
    process.exit(1);
  });
