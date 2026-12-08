import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthPage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { getPageTenant } from "@/lib/app-auth";
import { ESTIMATE_SCOPE, grantedScopes, openaiMcpResourceUrl, validateAuthorizeRequest } from "@/lib/oauth/server";
import { holdsWorkspaceAdmin } from "@/lib/section-permissions";
import { isWritable } from "@/lib/billing/enforcement";
import { tenantPlanAllows } from "@/lib/billing/plan-features";
import { CHATGPT_REDIRECT_URI, CHATGPT_TOOL_NAMES } from "@/lib/mcp/chatgpt";
import { ConsentButtons } from "./ConsentButtons";
import { THE_PLAN } from "@/lib/billing/catalog";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Connect an assistant · Production Engine",
  robots: { index: false, follow: false },
};

async function signedIn() {
  try {
    return await getPageTenant();
  } catch {
    return null;
  }
}

function toParams(query: Record<string, string | string[] | undefined>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === "string") params.set(key, value);
    else if (Array.isArray(value)) for (const item of value) params.append(key, item);
  }
  return params;
}

/**
 * Where Claude (or another MCP client) sends someone to connect Production
 * Engine. Signed out, it goes through sign-in and comes back here. Signed in,
 * it says plainly what the app will be able to read and asks once.
 */
export default async function AuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = toParams(await searchParams);
  const checked = await validateAuthorizeRequest(params);
  if (!checked.ok) {
    return (
      <AuthPage title="This connection can't continue" lead={checked.message}>
        <p className={site.formText}>Close this tab and start again from the app you were connecting.</p>
      </AuthPage>
    );
  }

  const page = await signedIn();
  if (!page) redirect(`/oauth/sign-in?${params.toString()}`);

  const { request } = checked;
  const returnHost = new URL(request.redirectUri).hostname;
  const workspace = page.ctx.tenantName;
  const isChatGPT = request.redirectUri === CHATGPT_REDIRECT_URI;
  const productionOnly = isChatGPT || request.resource === openaiMcpResourceUrl();
  const canEstimate = grantedScopes(request.scope).has(ESTIMATE_SCOPE);

  if (!holdsWorkspaceAdmin(page.ctx.role)) {
    return (
      <AuthPage title={`Connect ${request.clientName}`} lead={`Only an owner or admin of ${workspace} can connect apps.`}>
        <p className={site.formText}>
          You are signed in as {page.email}. Ask an owner of {workspace} to connect it, or switch to a workspace you
          manage and start again from {request.clientName}.
        </p>
      </AuthPage>
    );
  }

  if (!isWritable(page.ctx.status)) {
    return (
      <AuthPage title={`Connect ${request.clientName}`} lead={`${workspace} doesn't have an active plan.`}>
        <p className={site.formText}>
          Connecting {request.clientName} is part of a Production Engine plan or free trial. Choose a plan in Settings
          under Plan &amp; Billing, then start again from {request.clientName}.
        </p>
        <p className={site.formText}>
          <Link href="/app/settings" className={site.inlineLink}>Go to Settings</Link>
        </p>
      </AuthPage>
    );
  }

  if (!(await tenantPlanAllows("connector", page.ctx.tenantId))) {
    return (
      <AuthPage title={`Connect ${request.clientName}`} lead={`${workspace}'s plan doesn't include connected assistants.`}>
        <p className={site.formText}>
          Connecting {request.clientName} comes with the {THE_PLAN.name} plan. Choose it in Settings under Plan &amp;
          Billing, then start again from {request.clientName}.
        </p>
        <p className={site.formText}>
          <Link href="/app/settings" className={site.inlineLink}>Go to Settings</Link>
        </p>
      </AuthPage>
    );
  }

  return (
    <AuthPage
      title={`Connect ${request.clientName} to Production Engine`}
      lead={`${request.clientName} is asking to read ${workspace}.`}
      aside={
        <p className={site.authAside}>
          Signed in as {page.email}. Wrong workspace? Switch to it in Production Engine, then connect again.
        </p>
      }
    >
      <div className={site.form}>
        <p className={site.formText}>If you allow it, {request.clientName} can:</p>
        <ul className={`${site.formText} list-disc pl-5`}>
          <li>Read projects, schedules, call sheets, crew, deliverables and bids</li>
          <li>Read budgets, actuals, purchase orders, bills and client invoices</li>
          <li>{productionOnly ? "Read vendors and client contacts" : "Read vendors, client contacts and the connected bank feed"}</li>
          {canEstimate && (
            <li>Start AI estimates from a job description, which adds a draft brief, scope and estimate and uses your AI allowance</li>
          )}
        </ul>
        {productionOnly && (
          <p className={site.formText}>
            The records you request will be shared with {isChatGPT ? "ChatGPT" : request.clientName}.
            {" "}This connection provides {CHATGPT_TOOL_NAMES.size} read-only production tools and excludes bank feeds and third-party integrations.
          </p>
        )}
        <p className={site.formText}>
          {canEstimate
            ? "Apart from starting estimates, it can't change anything."
            : "It can't change anything."}{" "}
          It acts as you, and you can disconnect it any time in Company Settings, then
          Integrations. After you choose, you go back to {returnHost}.
        </p>
      </div>
      <ConsentButtons query={params.toString()} clientName={request.clientName} expectedTenantId={page.ctx.tenantId} expectedUserId={page.ctx.userId!} />
    </AuthPage>
  );
}
