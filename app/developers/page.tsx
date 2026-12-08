import Link from "next/link";
import { apiV1Enabled } from "@/lib/api-v1/flag";
import { developerDocPath, publishedDocPages } from "@/lib/developer-docs/pages";
import { DocArticle, DocSection, RefTable, docMetadata } from "./_components/Doc";
import styles from "./developers.module.css";

export const metadata = docMetadata("");

export default function DevelopersOverviewPage() {
  return (
    <DocArticle
      slug=""
      title="Build on Production Engine"
      lead="Production Engine exposes a workspace to AI assistants and other software through a Model Context Protocol server, OAuth 2.1 sign-in, workspace API tokens and signed webhooks."
    >
      <DocSection id="surfaces" title="What you can build with">
        <RefTable
          head={["Surface", "What it does", "Direction"]}
          rows={[
            [
              <Link key="mcp" href="/developers/mcp">MCP server</Link>,
              "Answers questions about projects, budgets, shoot days, crew, deliverables, invoices and the pipeline. One tool can start an AI estimate.",
              "Your client calls Production Engine",
            ],
            [
              <Link key="auth" href="/developers/authentication">OAuth 2.1</Link>,
              "Lets a person connect an assistant by signing in and clicking Allow. PKCE and dynamic client registration.",
              "Your client calls Production Engine",
            ],
            [
              <Link key="tokens" href="/developers/authentication#api-tokens">API tokens</Link>,
              "A workspace token for MCP clients that take a header instead of a sign-in, such as Claude Code.",
              "Your client calls Production Engine",
            ],
            [
              <Link key="hooks" href="/developers/webhooks">Webhooks</Link>,
              "A signed JSON POST when an invoice is paid, an estimate is accepted, a project is created, a call sheet is sent or a bank alert fires.",
              "Production Engine calls you",
            ],
          ]}
        />
        {apiV1Enabled() ? (
          <p>
            Assistants read workspace data through the MCP server at{" "}
            <code>https://production-engine.com/api/mcp</code>, which speaks
            JSON-RPC 2.0 over HTTPS. Other software reads it through the{" "}
            <Link href="/developers/rest">REST API</Link> at{" "}
            <code>https://production-engine.com/api/v1</code> with a scoped
            token.
          </p>
        ) : (
          <p>
            There is no separate REST API. Workspace data is read through the
            MCP server at <code>https://production-engine.com/api/mcp</code>,
            which speaks JSON-RPC 2.0 over HTTPS. The{" "}
            <Link href="/developers/endpoints">HTTP endpoints</Link> page lists
            every public endpoint.
          </p>
        )}
      </DocSection>

      <DocSection id="principles" title="How access works">
        <ul>
          <li>
            Every connection acts as one workspace owner or admin. Their
            membership and role are checked again on every call, so removing
            them or lowering their role ends their connections at once.
          </li>
          <li>
            Connections need the workspace&apos;s plan in good standing:
            active, trialing, or past due within the grace period.
          </li>
          <li>
            Tools only read, with one exception: <code>start_estimate</code>,
            offered only when the person approved estimates while connecting.
          </li>
          <li>
            Money is integer cents in <code>amount</code>, with a formatted{" "}
            <code>display</code> string beside it.
          </li>
          <li>Only SHA-256 hashes of tokens and authorization codes are stored.</li>
        </ul>
      </DocSection>

      <DocSection id="pages" title="Documentation">
        <ul className={styles.index}>
          {publishedDocPages().filter((page) => page.slug && !page.slug.includes("/")).map((page) => (
            <li key={page.slug}>
              <Link href={developerDocPath(page.slug)} className={styles.indexLink}>
                <span className={styles.indexTitle}>{page.title}</span>
                <span className={styles.indexDek}>{page.description}</span>
                <span className={styles.indexArrow} aria-hidden="true">
                  →
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </DocSection>
    </DocArticle>
  );
}
