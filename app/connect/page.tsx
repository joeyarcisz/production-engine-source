import type { Metadata } from "next";
import Link from "next/link";
import { buildPageMetadata } from "@/lib/seo";
import { PLATFORM_SUPPORT_EMAIL } from "@/lib/platform/mail";
import { CHATGPT_DIRECTORY_URL, CLAUDE_DIRECTORY_URL } from "@/lib/entity";
import { PLAN_CATALOG } from "@/lib/billing/catalog";
import { minimumPlanTier } from "@/lib/billing/plan-feature-tiers";
import { serializeJsonLd } from "@/lib/json-ld";
import { faqJsonLd } from "@/lib/structured-data";
import { LegalDocument, Section, List } from "@/components/marketing/LegalContent";
import site from "@/components/marketing/site.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "Claude and ChatGPT connector | Production Engine",
  description:
    "Production Engine is listed in Claude's connector directory and ChatGPT's plugin directory. Ask what's shooting, what's over budget and who owes paperwork.",
  path: "/connect",
});

/** The cheapest plan that includes the connector, from the rule that gates it. */
const CONNECTOR_PLAN = PLAN_CATALOG[minimumPlanTier("connector")].name;

/**
 * The questions people ask an assistant before connecting. Rendered on the
 * page and as FAQPage JSON-LD from this one list, so the markup can never say
 * something the page does not.
 */
const QUESTIONS: { q: string; a: string }[] = [
  {
    q: "Can I use Production Engine inside Claude?",
    a: "Yes. Production Engine is listed in Claude's connector directory. Open the listing, click Connect, sign in to Production Engine and click Allow. Then ask Claude about your jobs in plain language.",
  },
  {
    q: "Can I use Production Engine inside ChatGPT?",
    a: "Yes. Production Engine is listed in ChatGPT's plugin directory. Add it from the listing, sign in to Production Engine and click Allow. In ChatGPT the connection is read-only.",
  },
  {
    q: "What can I ask?",
    a: "What's shooting this week, how a job is tracking, whether it is over budget, which invoices are outstanding, who still owes crew paperwork, what deliverables are due and where your bids stand.",
  },
  {
    q: "Can the assistant change anything in my workspace?",
    a: "No, with one exception. In Claude, if you allow it when you connect, you can describe a job and Claude starts a priced estimate in Production Engine. Nothing else can be created, changed, approved, sent or paid from the chat.",
  },
  {
    q: "Who can connect, and on which plan?",
    a: `A workspace owner or admin on an active ${CONNECTOR_PLAN} plan.`,
  },
  {
    q: "How do I disconnect?",
    a: "In Production Engine, open Company Settings, then Integrations, and click Disconnect next to the connection. You can also remove it in Claude or ChatGPT.",
  },
];

export default function ConnectPage() {
  return (
    <LegalDocument
      title="Use Production Engine in Claude and ChatGPT"
      dateLine="Updated December 7, 2026"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(faqJsonLd(QUESTIONS)) }}
      />

      <Section title="What it does">
        <p>
          Connect Production Engine to Claude or ChatGPT and ask about your
          work in plain language, right in the chat. For example,
          &quot;What&apos;s shooting this week?&quot;, &quot;Is the Willow
          job over budget?&quot; or &quot;Who hasn&apos;t signed their deal
          memo?&quot;
        </p>
        <List
          items={[
            "A daily brief: shoot days, deliverables, tasks, holds and permits coming up.",
            "Job health: risks, blockers and what's not ready yet.",
            "Shoot days: call times, crew, locations and equipment.",
            "Crew paperwork and what you still owe crew.",
            "Budgets against actuals, purchase orders and invoices.",
            "Deliverables, who owes you, what you owe, and your bid pipeline.",
            "The connected bank feed (Claude only).",
          ]}
        />
        <p>
          In Claude you can also approve estimates when you connect. Then
          you can describe a job and Claude starts a priced estimate in
          Production Engine, which uses your workspace&apos;s AI allowance.
          Apart from that, the assistant cannot create, change, approve,
          send or pay anything.
        </p>
      </Section>

      <Section title="Who can connect">
        <p>
          A workspace owner or admin on an active {CONNECTOR_PLAN} plan. No
          workspace yet?{" "}
          <Link href="/pricing">See plans</Link>.
        </p>
      </Section>

      <Section title="Connect in Claude">
        <p>Production Engine is listed in Claude&apos;s connector directory.</p>
        <p>
          <a href={CLAUDE_DIRECTORY_URL} className={`${site.button} ${site.buttonPrimary}`}>
            Connect to Claude
          </a>
        </p>
        <List
          items={[
            "On the listing in Claude, click Connect.",
            "Sign in to Production Engine and click Allow.",
          ]}
        />
        <p>
          On a Claude Team or Enterprise plan, an owner adds the connector
          for your organization first.
        </p>
      </Section>

      <Section title="Connect in ChatGPT">
        <p>Production Engine is listed in ChatGPT&apos;s plugin directory.</p>
        <p>
          <a href={CHATGPT_DIRECTORY_URL} className={`${site.button} ${site.buttonPrimary}`}>
            Connect to ChatGPT
          </a>
        </p>
        <List
          items={[
            "On the listing in ChatGPT, add Production Engine.",
            "Sign in to Production Engine and click Allow.",
          ]}
        />
        <p>
          A ChatGPT connection is read-only and does not include the bank
          feed or estimates.
        </p>
      </Section>

      <Section title="Questions">
        {QUESTIONS.map(({ q, a }) => (
          <div key={q} className={site.documentQuestion}>
            <h3>{q}</h3>
            <p>{a}</p>
          </div>
        ))}
      </Section>

      <Section title="Privacy">
        <p>
          Your data is only read when you ask a question, and the assistant
          only sees the one workspace you approved. Read our{" "}
          <Link href="/privacy">Privacy Policy</Link> and{" "}
          <Link href="/terms">Terms</Link>.
        </p>
      </Section>

      <Section title="Support">
        <p>
          Questions or trouble connecting? Email{" "}
          <a href={`mailto:${PLATFORM_SUPPORT_EMAIL}`}>
            {PLATFORM_SUPPORT_EMAIL}
          </a>
          .
        </p>
      </Section>
    </LegalDocument>
  );
}
