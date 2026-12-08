import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";
import { PLATFORM_SUPPORT_EMAIL } from "@/lib/platform/mail";
import { LegalDocument, Section, List } from "@/components/marketing/LegalContent";

export const metadata: Metadata = buildPageMetadata({
  title: "Status | Production Engine",
  description:
    "Production Engine's status page: how to check current platform health and how to report a suspected outage.",
  path: "/status",
});

const LAST_UPDATED = "July 31, 2026";

const PROVIDER_STATUS_PAGES: Array<{ name: string; role: string; href: string }> = [
  { name: "Vercel", role: "hosting", href: "https://www.vercel-status.com" },
  { name: "Neon", role: "database", href: "https://neonstatus.com" },
  { name: "Resend", role: "email delivery", href: "https://resend-status.com" },
  { name: "Stripe", role: "payments", href: "https://status.stripe.com" },
];

export default function ProductionEngineStatusPage() {
  return (
    <LegalDocument
      title="Status"
      dateLine={`Last updated ${LAST_UPDATED}`}
    >
      <Section title="How this page works">
        <p>
          This page is maintained by hand today, not by an automated
          uptime monitor. We are not going to put a fake &quot;all
          systems operational&quot; badge here that keeps saying that
          during a real outage. If you think Production Engine is down,
          the fastest way to check is the underlying providers&apos; own
          status pages below, since Production Engine&apos;s own availability
          depends directly on theirs.
        </p>
      </Section>

      <Section title="Provider status pages">
        <p>
          Production Engine runs on the following providers. Each
          publishes its own live status and incident history:
        </p>
        <List
          items={PROVIDER_STATUS_PAGES.map(
            (provider) => `${provider.name} (${provider.role}): ${provider.href}`,
          )}
        />
      </Section>

      <Section title="Known incidents">
        <p>
          No incidents have been logged on this page since it went live
          on {LAST_UPDATED}. This section will list any incident that
          affects Production Engine specifically, beyond what a
          provider&apos;s own status page already covers, once one occurs.
        </p>
      </Section>

      <Section title="Report a suspected outage">
        <p>
          Email{" "}
          <a href={`mailto:${PLATFORM_SUPPORT_EMAIL}`}>
            {PLATFORM_SUPPORT_EMAIL}
          </a>{" "}
          with what you&apos;re seeing and roughly when it started.
        </p>
      </Section>
    </LegalDocument>
  );
}
