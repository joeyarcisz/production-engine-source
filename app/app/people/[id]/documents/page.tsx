import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { loadPersonDetail } from "@/lib/people/detail-loader";
import { getTenant } from "@/lib/tenant-context";
import { describeEmailSend } from "@/lib/email-ledger";
import W9RequestAction, { type W9RequestSummary } from "./W9RequestAction";
import { taxClassificationLabel } from "@/lib/tax-classification";

export const metadata = { title: "Contact documents · Production Engine" };

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Created",
  SENT: "Ready",
  VIEWED: "Viewed",
  COMPLETED: "Completed",
  EXPIRED: "Expired",
  CANCELLED: "Removed",
};

const STATUS_CLASSES: Record<string, string> = {
  DRAFT: "bg-zinc-800 text-zinc-300",
  SENT: "bg-blue-950/60 text-blue-300",
  VIEWED: "bg-yellow-950/60 text-yellow-300",
  COMPLETED: "bg-green-950/60 text-green-300",
  EXPIRED: "bg-red-950/60 text-red-300",
  CANCELLED: "bg-zinc-800 text-zinc-400",
};

const W9_STATUS_LABELS: Record<string, string> = {
  LINK_READY: "Link ready",
  EMAIL_SENT: "Emailed",
  EMAIL_FAILED: "Email issue",
  VIEWED: "Link opened",
  RECEIVED: "Received",
  CANCELLED: "Closed",
  EXPIRED: "Expired",
};

const W9_STATUS_CLASSES: Record<string, string> = {
  LINK_READY: "bg-zinc-800 text-zinc-300",
  EMAIL_SENT: "bg-blue-950/60 text-blue-300",
  EMAIL_FAILED: "bg-red-950/60 text-red-300",
  VIEWED: "bg-yellow-950/60 text-yellow-300",
  RECEIVED: "bg-green-950/60 text-green-300",
  CANCELLED: "bg-zinc-800 text-zinc-400",
  EXPIRED: "bg-red-950/60 text-red-300",
};

function documentStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

function w9StatusLabel(status: string): string {
  return W9_STATUS_LABELS[status] ?? status;
}

function effectiveW9Status(request: {
  status: string;
  expiresAt: Date | null;
}): string {
  if (
    (request.status === "REQUESTED" || request.status === "VIEWED") &&
    request.expiresAt &&
    request.expiresAt.getTime() < Date.now()
  ) {
    return "EXPIRED";
  }
  return request.status;
}

function displayedW9Status(request: {
  status: string;
  expiresAt: Date | null;
  lastEmailSentAt: Date | null;
  lastEmailError: string | null;
}): string {
  const effective = effectiveW9Status(request);
  if (request.lastEmailError && effective !== "RECEIVED") return "EMAIL_FAILED";
  if (effective !== "REQUESTED") return effective;
  return request.lastEmailSentAt ? "EMAIL_SENT" : "LINK_READY";
}

function dateLabel(value: Date | null): string {
  if (!value) return "-";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(value);
}

function documentTitle(doc: {
  template: { name: string; slug?: string };
  formData: unknown;
}) {
  if (
    doc.template.slug === "internal-strategy-document" &&
    doc.formData &&
    typeof doc.formData === "object" &&
    "title" in doc.formData &&
    typeof doc.formData.title === "string" &&
    doc.formData.title.trim()
  ) {
    return doc.formData.title.trim();
  }
  return doc.template.name;
}

function serializeW9Request(
  request: {
    id: string;
    token: string;
    status: string;
    recipientEmail: string | null;
    lastEmailSentAt: Date | null;
    lastEmailError: string | null;
    uploadedAt: Date | null;
    expiresAt: Date | null;
    fileName: string | null;
  } | null,
): W9RequestSummary | null {
  if (!request) return null;
  return {
    id: request.id,
    token: request.token,
    status: effectiveW9Status(request),
    recipientEmail: request.recipientEmail,
    lastEmailSentAt: request.lastEmailSentAt?.toISOString() ?? null,
    lastEmailError: request.lastEmailError,
    uploadedAt: request.uploadedAt?.toISOString() ?? null,
    expiresAt: request.expiresAt?.toISOString() ?? null,
    fileName: request.fileName,
  };
}

async function PersonDocumentsTabPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await loadPersonDetail(id);
  if (!data) notFound();

  const [documents, w9Requests] = await Promise.all([
    prisma.document.findMany({
      where: {
        personId: id,
        status: { not: "CANCELLED" },
      },
      orderBy: { createdAt: "desc" },
      include: {
        template: {
          select: {
            name: true,
            slug: true,
            category: true,
            isExternal: true,
            requiresSignature: true,
          },
        },
        project: { select: { id: true, name: true } },
        signatures: {
          select: { agreedAt: true, signerName: true },
          orderBy: { agreedAt: "desc" },
          take: 1,
        },
      },
    }),
    prisma.w9Request.findMany({
      where: {
        personId: id,
        status: { not: "CANCELLED" },
      },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        token: true,
        taxClassification: true,
        status: true,
        recipientEmail: true,
        lastEmailSentAt: true,
        lastEmailError: true,
        uploadedAt: true,
        expiresAt: true,
        fileName: true,
        createdAt: true,
      },
    }),
  ]);

  // What happened to the latest email for each request: delivered, opened,
  // bounced. EmailSend is a platform table, so the tenant filter is explicit.
  const tenantId = getTenant()?.tenantId;
  const emailSends =
    tenantId && w9Requests.length > 0
      ? await prisma.emailSend.findMany({
          where: {
            senderTenantId: tenantId,
            refKind: "w9Request",
            refId: { in: w9Requests.map((r) => r.id) },
          },
          orderBy: { sentAt: "desc" },
          select: {
            refId: true,
            status: true,
            openedAt: true,
            clickedAt: true,
            failReason: true,
          },
        })
      : [];
  const emailByRequest = new Map<string, (typeof emailSends)[number]>();
  for (const send of emailSends) {
    if (send.refId && !emailByRequest.has(send.refId)) emailByRequest.set(send.refId, send);
  }

  const latestW9Request = w9Requests[0] ?? null;
  const showRows = documents.length > 0 || w9Requests.length > 0;

  const createParams = new URLSearchParams({
    personId: id,
    recipientName: data.person.displayName,
  });
  if (data.person.primaryEmail) {
    createParams.set("recipientEmail", data.person.primaryEmail);
  }

  return (
    <section className="space-y-4">
      <div className="rounded border border-card-border bg-card/40 px-5 py-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Documents
            </h2>
          </div>
          <div className="flex flex-col gap-2 sm:items-end">
            <div className="flex flex-wrap gap-2 sm:justify-end">
              <Link
                href={`/app/documents/new?${createParams.toString()}`}
                className="inline-flex items-center justify-center rounded border border-steel/70 px-4 py-2 text-[10px] uppercase tracking-widest text-steel hover:bg-steel/10 font-[family-name:var(--font-heading)] transition-colors"
              >
                + Add document
              </Link>
            </div>
            <W9RequestAction
              personId={id}
              recipientEmail={data.person.primaryEmail}
              currentRequest={serializeW9Request(latestW9Request)}
            />
          </div>
        </div>
      </div>

      {!showRows ? (
        <div className="rounded border border-card-border bg-card/30 px-5 py-8 text-center">
          <p className="text-sm text-chrome">
            No documents have been attached to this contact yet.
          </p>
          <Link
            href={`/app/documents/new?${createParams.toString()}`}
            className="mt-3 inline-flex text-sm text-steel hover:text-white"
          >
            Create one for {data.person.displayName}
          </Link>
        </div>
      ) : (
        <div className="overflow-hidden rounded border border-card-border bg-card/30">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-card-border">
                  <th className="px-4 py-3 text-left text-[10px] uppercase tracking-widest text-muted font-normal">
                    Document
                  </th>
                  <th className="hidden px-4 py-3 text-left text-[10px] uppercase tracking-widest text-muted font-normal md:table-cell">
                    Project
                  </th>
                  <th className="px-4 py-3 text-left text-[10px] uppercase tracking-widest text-muted font-normal">
                    Status
                  </th>
                  <th className="hidden px-4 py-3 text-left text-[10px] uppercase tracking-widest text-muted font-normal sm:table-cell">
                    Created
                  </th>
                  <th className="px-4 py-3 text-right text-[10px] uppercase tracking-widest text-muted font-normal">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {w9Requests.map((w9Request) => {
                  const effectiveStatus = effectiveW9Status(w9Request);
                  const displayStatus = displayedW9Status(w9Request);
                  return (
                    <tr
                      key={w9Request.id}
                      className="border-b border-card-border/50"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-steel">W-9</div>
                        <div className="mt-1 flex flex-wrap gap-2 text-[10px] uppercase tracking-wider text-muted">
                          <span>Tax document</span>
                          {w9Request.fileName ? (
                            <span>{w9Request.fileName}</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="hidden px-4 py-3 text-chrome md:table-cell">
                        -
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase ${W9_STATUS_CLASSES[displayStatus] ?? "bg-zinc-800 text-zinc-300"}`}
                        >
                          {w9StatusLabel(displayStatus)}
                        </span>
                        {w9Request.uploadedAt ? (
                          <div className="mt-1 text-[11px] text-muted">
                            Received {dateLabel(w9Request.uploadedAt)}
                            {w9Request.taxClassification
                              ? `. Declared: ${taxClassificationLabel(w9Request.taxClassification)}`
                              : ""}
                          </div>
                        ) : w9Request.lastEmailError ? (
                          <div className="mt-1 text-[11px] text-red-300">
                            Email was not delivered. Retry or copy the link.
                          </div>
                        ) : w9Request.lastEmailSentAt ? (
                          <div className="mt-1 text-[11px] text-muted">
                            Accepted for{" "}
                            {w9Request.recipientEmail ?? "recipient"} on{" "}
                            {dateLabel(w9Request.lastEmailSentAt)}
                          </div>
                        ) : (
                          <div className="mt-1 text-[11px] text-muted">
                            Secure upload link created
                          </div>
                        )}
                        {(() => {
                          const send = emailByRequest.get(w9Request.id);
                          if (!send || w9Request.uploadedAt) return null;
                          const bad = send.status === "bounced" || send.status === "complained";
                          return (
                            <div className={`mt-0.5 text-[11px] ${bad ? "text-red-300" : "text-muted"}`}>
                              Email: {describeEmailSend(send)}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="hidden px-4 py-3 text-xs text-chrome sm:table-cell">
                        {dateLabel(w9Request.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {effectiveStatus === "RECEIVED" ? (
                          <div className="flex justify-end gap-3">
                            <a
                              href={`/api/people/${id}/w9-request/${w9Request.id}/file`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs text-steel hover:text-white"
                            >
                              Open
                            </a>
                            <a
                              href={`/api/people/${id}/w9-request/${w9Request.id}/file?download=1`}
                              className="text-xs text-steel hover:text-white"
                            >
                              Download
                            </a>
                          </div>
                        ) : (
                          <span className="text-xs text-muted">Pending</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {documents.map((doc) => (
                  <tr
                    key={doc.id}
                    className="border-b border-card-border/50 last:border-b-0"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-steel">
                        {documentTitle(doc)}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-2 text-[10px] uppercase tracking-wider text-muted">
                        <span>{doc.template.category}</span>
                        {doc.template.requiresSignature ? (
                          <span>Signature</span>
                        ) : null}
                        {doc.template.isExternal ? <span>External</span> : null}
                      </div>
                    </td>
                    <td className="hidden px-4 py-3 text-chrome md:table-cell">
                      {doc.project ? (
                        <Link
                          href={`/app/production/projects/${doc.project.id}`}
                          className="hover:text-steel"
                        >
                          {doc.project.name}
                        </Link>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_CLASSES[doc.status] ?? "bg-zinc-800 text-zinc-300"}`}
                      >
                        {documentStatusLabel(doc.status)}
                      </span>
                      {doc.signatures[0] ? (
                        <div className="mt-1 text-[11px] text-muted">
                          Signed {dateLabel(doc.signatures[0].agreedAt)}
                        </div>
                      ) : null}
                    </td>
                    <td className="hidden px-4 py-3 text-xs text-chrome sm:table-cell">
                      {dateLabel(doc.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/app/documents/${doc.id}`}
                        className="text-xs text-steel hover:text-white"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function PersonDocumentsTabPageScoped(
  props: Parameters<typeof PersonDocumentsTabPage>[0],
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    PersonDocumentsTabPage(props),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
