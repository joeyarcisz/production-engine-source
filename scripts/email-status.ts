/**
 * What PE knows about the emails it sent, read from the EmailSend ledger.
 *
 *   npx tsx scripts/email-status.ts --email <addr> [--limit 10]
 *   npx tsx scripts/email-status.ts --recent [--limit 20]
 *
 * --email prints that address's most recent sends, newest first: sent time
 * (local), subject, refKind, a plain-words status (lib/email-ledger.ts), and
 * open/click counts. --recent prints the latest sends across every address
 * instead of one. --limit defaults to 10.
 *
 * Read-only. It never writes to EmailSend and never prints a secret.
 *
 * Standalone tsx scripts do not load .env files. Source the one for the
 * database you mean first (set -a; source <env file>; set +a), the same as
 * scripts/provision-user.ts. It needs POSTGRES_PRISMA_URL.
 */
import { prismaUnsafe } from "../lib/prisma";
import { describeEmailSend } from "../lib/email-ledger";

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

function formatRow(row: {
  sentAt: Date;
  toEmail: string;
  subject: string;
  refKind: string | null;
  status: string;
  openedAt: Date | null;
  clickedAt: Date | null;
  failReason: string | null;
  openCount: number;
  clickCount: number;
}, includeRecipient: boolean): string {
  const when = row.sentAt.toLocaleString();
  const ref = row.refKind ?? "(none)";
  const status = describeEmailSend(row);
  const counts = `opens=${row.openCount} clicks=${row.clickCount}`;
  const who = includeRecipient ? `${row.toEmail}  ` : "";
  return `${when}  ${who}${row.subject}  [${ref}]  ${status}  (${counts})`;
}

async function main(): Promise<number> {
  const email = arg("email");
  const recent = process.argv.includes("--recent");
  const limitArg = arg("limit");
  const limit = limitArg ? Number(limitArg) : recent ? 20 : 10;

  if (!email && !recent) {
    console.error("Usage: --email <addr> [--limit N]  or  --recent [--limit N]");
    return 1;
  }
  if (!Number.isFinite(limit) || limit <= 0) {
    console.error("--limit must be a positive number");
    return 1;
  }

  const rows = await prismaUnsafe.emailSend.findMany({
    where: email ? { toEmail: email.trim().toLowerCase() } : undefined,
    orderBy: { sentAt: "desc" },
    take: limit,
  });

  if (rows.length === 0) {
    console.log(email ? `No sends recorded for ${email}.` : "No sends recorded.");
    return 0;
  }

  console.log(email ? `Most recent sends for ${email}:` : "Most recent sends across all addresses:");
  for (const row of rows) {
    console.log(formatRow(row, !email));
  }
  return 0;
}

main()
  .then(async (code) => {
    await prismaUnsafe.$disconnect();
    process.exit(code);
  })
  .catch(async (err) => {
    console.error(err);
    await prismaUnsafe.$disconnect();
    process.exit(1);
  });
