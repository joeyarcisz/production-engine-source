/**
 * Email an owner-provisioned beta producer their first way in: a welcome with
 * a one-time link that sets a password and signs them in.
 *
 *   npx tsx scripts/send-beta-invite.ts --email <addr> \
 *     [--note "<one paragraph in your own words>"] [--dry-run]
 *
 * Run it AFTER scripts/provision-user.ts. It refuses an email with no user, and
 * a user with no active membership in an ACTIVE workspace, before it mints
 * anything. Minting kills the user's earlier unused links, so a refused run
 * leaves a link that still worked alone.
 *
 * --dry-run reads the user and the workspace, mints nothing, sends nothing, and
 * prints the rendered HTML with a placeholder where the token goes.
 *
 * A real run prints the expiry and the Resend message id. It never prints the
 * token: the only copy is in the email, and only its hash is stored, so a lost
 * link is replaced by running this again, never recovered.
 *
 * Send this through here, not through Gmail. The Gmail connector rewrites
 * every outgoing URL into a google.com/url redirect that lands on Google's
 * "Redirect Notice" page (proven from raw MIME, 2026-09-19). The mail and the
 * copy live in lib/platform/beta-invite.ts.
 *
 * Standalone tsx scripts do not load .env files. Source the one for the
 * database you mean first (set -a; source <env file>; set +a), the same as
 * scripts/provision-user.ts. It needs POSTGRES_PRISMA_URL and, for a real send,
 * RESEND_API_KEY and PE_MAIL_FROM. Run --dry-run first: it names the workspace
 * it found, which is the quickest proof of which database you are pointed at.
 */
import { sendBetaInvite } from "../lib/platform/beta-invite";
import { prismaUnsafe } from "../lib/prisma";

/** Replies to a welcome should reach the person who wrote the note. */
const BETA_INVITE_REPLY_TO = "joey@gearedlikeamachine.com";

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

async function main(): Promise<number> {
  const email = arg("email");
  if (!email) {
    console.error('Usage: --email <addr> [--note "<one paragraph>"] [--dry-run]');
    return 1;
  }
  const dryRun = process.argv.includes("--dry-run");

  const result = await sendBetaInvite({
    email,
    note: arg("note"),
    dryRun,
    replyTo: BETA_INVITE_REPLY_TO,
  });

  if (!result.ok) {
    console.error(`Refused   : ${result.message}`);
    return 1;
  }
  console.log(`Workspace : ${result.workspaceName}`);
  console.log(`To        : ${result.email}`);
  if (result.dryRun) {
    console.log(`Subject   : ${result.subject}`);
    console.log("Dry run   : nothing minted, nothing sent. Rendered HTML follows.\n");
    console.log(result.html);
    return 0;
  }
  console.log(`Reply-To  : ${BETA_INVITE_REPLY_TO}`);
  console.log(`Expires   : ${result.expiresAt.getUTCFullYear() >= 9999 ? "never (until used)" : result.expiresAt.toISOString()}`);
  console.log(`Resend id : ${result.messageId}`);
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
