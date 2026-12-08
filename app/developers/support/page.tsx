import Link from "next/link";
import { PLATFORM_SUPPORT_EMAIL } from "@/lib/platform/mail";
import { DocArticle, DocSection, docMetadata } from "../_components/Doc";

export const metadata = docMetadata("support");

export default function SupportPage() {
  return (
    <DocArticle
      slug="support"
      lead="Questions about an integration, a redirect URI you need allowed, or something that does not match these docs? Write to us."
    >
      <DocSection id="contact" title="Contact">
        <p>
          Email <a href={`mailto:${PLATFORM_SUPPORT_EMAIL}`}>{PLATFORM_SUPPORT_EMAIL}</a>.
        </p>
        <p>To help us answer quickly, include:</p>
        <ul>
          <li>What you are building, and which client or language it uses.</li>
          <li>The endpoint or tool, and the request you sent, with tokens and secrets removed.</li>
          <li>The response you got, including the status code and any error message.</li>
          <li>The <code>PE-Delivery</code> id, for a webhook question.</li>
        </ul>
        <p>Never send a token, a refresh token or a signing secret. If an API token has been exposed, revoke it in Company Settings, then Integrations, and make a new one.</p>
      </DocSection>

      <DocSection id="related" title="Related pages">
        <ul>
          <li><Link href="/connect">Use Production Engine in Claude</Link>, the short guide for producers.</li>
          <li><Link href="/security">Security</Link>, how Production Engine protects workspace data.</li>
          <li><Link href="/status">Status</Link>, for service availability.</li>
          <li><Link href="/privacy">Privacy Policy</Link> and <Link href="/terms">Terms</Link>.</li>
        </ul>
      </DocSection>
    </DocArticle>
  );
}
