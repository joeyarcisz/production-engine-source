import type { Metadata } from "next";
import Link from "next/link";
import { buildPageMetadata } from "@/lib/seo";
import { LegalDocument, Section, List } from "@/components/marketing/LegalContent";
import { PLATFORM_INTAKE_EMAIL } from "@/lib/platform/mail";
import {
  PLATFORM_LEGAL_ENTITY,
  PLATFORM_GOVERNING_LAW,
} from "@/lib/platform/legal";

export const metadata: Metadata = buildPageMetadata({
  title: "Data Processing Agreement | Production Engine",
  description:
    "Production Engine's data processing agreement: what personal data we process on a tenant's behalf, our subprocessors, and our obligations as processor.",
  path: "/dpa",
});

const EFFECTIVE_DATE = "July 31, 2026";

export default function ProductionEngineDpaPage() {
  return (
    <LegalDocument
      title="Data Processing Agreement"
      dateLine={`Effective ${EFFECTIVE_DATE}`}
    >
      <Section title="Purpose and scope">
        <p>
          This Data Processing Agreement (&quot;DPA&quot;) forms part of
          the agreement between {PLATFORM_LEGAL_ENTITY}{" "}
          (&quot;Processor&quot;, &quot;we&quot;) and the tenant using
          Production Engine (&quot;Controller&quot;, &quot;you&quot;). It
          describes how we process personal data on your behalf as part
          of providing the Production Engine service, and reflects the
          actual technical measures described on our{" "}
          <Link href="/security">
            Security
          </Link>{" "}
          page. Where a term isn&apos;t defined here, it has the meaning given
          in applicable data protection law.
        </p>
      </Section>

      <Section title="Roles">
        <p>
          For the personal data you or your team enter into your
          Production Engine workspace, such as client, crew, cast, and
          vendor contacts, you are the Controller and we are the
          Processor. We process that data only to provide the service,
          on your instructions as expressed through your use of the
          product, and not for our own independent purposes.
        </p>
      </Section>

      <Section title="Subject matter, duration, and nature of processing">
        <List
          items={[
            "Subject matter: hosting and operating the Production Engine workspace on your behalf.",
            "Duration: for as long as your subscription is active, plus the retention period described in our Privacy Policy.",
            "Nature and purpose: storage, retrieval, and display of the records you create (contacts, estimates, schedules, documents, and financial workflow), sending the transactional email your workflow triggers, and, where you use it, generating AI estimates.",
            "Categories of data subjects: your workspace users, and the crew, cast, clients, and vendors whose contact and production information you store.",
            "Categories of personal data: names, contact details, production-related records, uploaded documents (which may include tax forms such as a W-9), and technical data such as IP addresses in request logs.",
          ]}
        />
      </Section>

      <Section title="Subprocessors">
        <p>
          We use the subprocessors listed on our{" "}
          <Link href="/privacy">
            Privacy Policy
          </Link>{" "}
          to provide the service: currently Vercel (hosting and file
          storage), Neon (database), Resend (transactional email),
          Stripe (billing), the Vercel AI Gateway and its underlying
          model providers (AI estimate generation), and, if configured,
          PostHog (product analytics and session replay). You authorize our use of these
          subprocessors. If we add or replace a subprocessor that
          materially changes how your data is processed, we will update
          that page and, where practical, notify you.
        </p>
      </Section>

      <Section title="Security measures">
        <p>
          We maintain the technical and organizational measures
          described on our{" "}
          <Link href="/security">
            Security
          </Link>{" "}
          page, including AsyncLocalStorage-scoped tenant context, a
          database-layer scoping extension that fails closed, static
          analysis in CI that blocks known bypasses, scrypt password
          hashing, and signed, HttpOnly session cookies.
        </p>
      </Section>

      <Section title="Personnel and confidentiality">
        <p>
          Anyone we permit to access tenant data to operate or support
          Production Engine is bound by confidentiality obligations
          covering that data.
        </p>
      </Section>

      <Section title="Assistance with data subject requests">
        <p>
          Where your workspace users, or the crew, cast, clients, or
          vendors in your records, exercise a data subject right against
          you (such as access, correction, or deletion), we will provide
          reasonable assistance, including through the account tools
          available in the product and by responding to a request routed
          to us.
        </p>
      </Section>

      <Section title="Security incident notification">
        <p>
          If we become aware of a breach affecting your personal data, we
          will notify you without undue delay after we confirm it, with
          the information we have available at the time.
        </p>
      </Section>

      <Section title="International transfers">
        <p>
          Our subprocessors may process data in the United States and
          other countries where they operate, as described in our{" "}
          <Link href="/privacy">
            Privacy Policy
          </Link>
          . Where applicable law requires a specific transfer mechanism,
          such as standard contractual clauses, we rely on the mechanism
          our subprocessor makes available for that transfer.
        </p>
      </Section>

      <Section title="Audits">
        <p>
          On reasonable written request, and no more than once per year
          absent a specific security concern, we will provide the
          compliance information necessary to demonstrate our
          obligations under this DPA, which may take the form of this
          page, our{" "}
          <Link href="/security">
            Security
          </Link>{" "}
          page, and our subprocessors&apos; own published compliance
          documentation.
        </p>
      </Section>

      <Section title="Return or deletion on termination">
        <p>
          On termination of your subscription, your workspace becomes
          read-only rather than being deleted immediately, so you can
          still export your records. On your written request, we will
          delete your data, subject to what we are required to retain
          for security, billing, or legal reasons.
        </p>
      </Section>

      <Section title="Governing law">
        <p>
          This DPA is governed by the laws of {PLATFORM_GOVERNING_LAW},
          without regard to its conflict-of-law rules, and by the same
          governing law as our{" "}
          <Link href="/terms">
            Terms of Service
          </Link>
          .
        </p>
      </Section>

      <Section title="Requesting a signed copy">
        <p>
          This page is our standing DPA. If your organization requires a
          signed, executed copy for its own records, email{" "}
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
