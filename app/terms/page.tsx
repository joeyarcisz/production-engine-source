import type { Metadata } from "next";
import Link from "next/link";
import { buildPageMetadata } from "@/lib/seo";
import { LegalDocument, Section, List } from "@/components/marketing/LegalContent";
import { PLATFORM_INTAKE_EMAIL } from "@/lib/platform/mail";
import {
  PLATFORM_LEGAL_ENTITY,
  PLATFORM_LEGAL_ENTITY_DESCRIPTOR,
  PLATFORM_GOVERNING_LAW,
} from "@/lib/platform/legal";

export const metadata: Metadata = buildPageMetadata({
  title: "Terms of Service | Production Engine",
  description:
    "The terms that govern using Production Engine: what tenants are responsible for, billing, acceptable use, and liability.",
  path: "/terms",
});

const EFFECTIVE_DATE = "October 27, 2026";

export default function ProductionEngineTermsPage() {
  return (
    <LegalDocument
      title="Terms of Service"
      dateLine={`Effective ${EFFECTIVE_DATE}`}
    >
      <Section title="Agreement">
        <p>
          These terms govern use of Production Engine, provided by{" "}
          {PLATFORM_LEGAL_ENTITY}, {PLATFORM_LEGAL_ENTITY_DESCRIPTOR}.
          By creating a workspace or signing in, you agree to these
          terms on behalf of yourself and, if you are joining an existing
          workspace, on behalf of the tenant that invited you.
        </p>
      </Section>

      <Section title="What the service is">
        <p>
          Production Engine is provided for production companies and
          production teams to manage project operations: estimates,
          schedules, documents, financial workflows, and related tenant
          data. It is operational software, not a substitute for legal,
          insurance, tax, safety, payroll, or accounting review. Tenants
          remain responsible for final approvals and compliance on their
          own productions.
        </p>
      </Section>

      <Section title="Tenant responsibilities">
        <List
          items={[
            "You are responsible for the accuracy of your project data, the users you grant access to your workspace, your client-facing materials, and the files you upload.",
            "You are responsible for any production decisions made using estimates, schedules, or other output the service generates.",
            "If you invite crew, cast, clients, or vendors into workflows that collect their information (for example a W-9 request), you are responsible for having a lawful basis to collect and share that information with us.",
          ]}
        />
      </Section>

      <Section title="Acceptable use">
        <p>You may not:</p>
        <List
          items={[
            "Attempt to access another tenant's workspace or data, or attempt to bypass tenant isolation or other security controls.",
            "Interfere with the service, including by attempting to overwhelm rate-limited endpoints.",
            "Upload unlawful material or use Production Engine for any purpose outside your account's authorized production workflow.",
            "Use the AI estimator to generate content for a purpose unrelated to producing a genuine estimate.",
            "Copy, modify, reverse engineer, or decompile the service, or create derivative works of it, except where the law expressly allows.",
            "Resell, sublicense, rent, or share access to Production Engine, or let anyone other than your workspace's invited members use your account.",
            "Scrape, bulk-download, or automatically extract data or output from the service, except through the exports, API tokens, and connected assistants Production Engine provides for that purpose.",
            "Use the service, its output, or the AI estimator to build, train, or improve a competing product or model.",
          ]}
        />
      </Section>

      <Section title="Ownership">
        <p>
          Production Engine, including its software, AI estimator, rate
          data, templates, and design, is owned by {PLATFORM_LEGAL_ENTITY}{" "}
          and protected by intellectual property law. Your subscription
          gives you a limited, non-exclusive, non-transferable right to use
          the service for your own productions while your subscription is
          active. You keep ownership of the data you put into your
          workspace.
        </p>
      </Section>

      <Section title="Connected assistants">
        <p>
          You can connect an AI assistant, such as Claude or ChatGPT, to
          your workspace. A connected assistant acts with the access of the
          owner or admin who approved it, and everything it does is subject
          to these terms. Connections work only while your workspace is on
          an active or trial plan, and they are limited in how often they
          can be used. Data an assistant reads is shared with that
          assistant&apos;s provider under its own terms. You can disconnect
          an assistant at any time in Company Settings under Integrations.
        </p>
      </Section>

      <Section title="Billing">
        <p>
          Plans, trials and cancellation follow your plan and the records
          Stripe, our payment processor, keeps for your account. When a
          trial or subscription ends without a plan, your workspace moves
          to the Free plan while Free has room; otherwise it becomes
          read-only. A Free workspace that no one signs in to for 60 days
          also becomes read-only, so its spot can go to someone else. Its
          owners are emailed a week before, and an owner can reopen it on
          Free while Free has room. In every case, nothing is deleted. AI
          credits are paid
          up front and are not refundable, except where the law requires
          a refund. Credits you buy do not expire. Credits included with
          a paid plan are used first and expire at the end of the month
          after the month they are added. Access may also be limited, paused
          or terminated for abuse, security risk or violation of these
          terms.
        </p>
      </Section>

      <Section title="Data and security">
        <p>
          How we handle the data in your workspace, including tenant
          isolation and the subprocessors we use, is described in our{" "}
          <Link href="/privacy">
            Privacy Policy
          </Link>{" "}
          and{" "}
          <Link href="/security">
            Security
          </Link>{" "}
          pages. If your organization requires a data processing
          agreement, see{" "}
          <Link href="/dpa">
            Data Processing Agreement
          </Link>
          .
        </p>
      </Section>

      <Section title="Disclaimer and limitation of liability">
        <p>
          Production Engine is provided &quot;as is&quot; without
          warranties of any kind, express or implied. To the maximum
          extent permitted by law, Production Engine and its operator
          will not be liable for indirect, incidental, or consequential
          damages arising from use of the service. Nothing in this
          section limits liability where the law does not allow it to be
          limited.
        </p>
      </Section>

      <Section title="Changes to these terms">
        <p>
          We will update the effective date above when we make a
          material change to these terms. Continued use of Production
          Engine after a change takes effect means you accept the revised
          terms.
        </p>
      </Section>

      <Section title="Governing law">
        <p>
          These terms are governed by the laws of{" "}
          {PLATFORM_GOVERNING_LAW}, without regard to its conflict-of-law
          rules.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          For questions about these terms, email{" "}
          <a
            href={`mailto:${PLATFORM_INTAKE_EMAIL}`}
          >
            {PLATFORM_INTAKE_EMAIL}
          </a>
          .
        </p>
      </Section>
    </LegalDocument>
  );
}
