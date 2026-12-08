import type { Metadata } from "next";
import { formatAdminDateTimeWithZone } from "@/lib/dates";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { notFound } from "next/navigation";
import type { Prisma } from "@prisma/client";
import type { CSSProperties } from "react";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { getWorkspaceBrand, brandPageMetadata } from "@/lib/tenant-branding";
import { resolveDocumentToken } from "@/lib/public-tokens";
import { getPublicDocumentAccess } from "@/lib/public-document-access";
import { PublicDocumentForm } from "@/components/documents/PublicDocumentForm";
import { coerceLineItemRows, type FieldSchema } from "@/lib/document-types";

export const dynamic = "force-dynamic";

// resolveDocumentToken is a plain findUnique with no side effects, so
// resolving it again here for the tab title costs a second read, not a
// second view/expiry stamp (those updates happen in PublicDocument below).
export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const resolved = await resolveDocumentToken(token);
  if (!resolved) return {};
  const brand = await withTenant({ tenantId: resolved.tenantId }, () =>
    getWorkspaceBrand(),
  );
  return brandPageMetadata(brand, "Document");
}

interface FieldDefinition {
  name?: unknown;
  label?: unknown;
  helpText?: unknown;
  type?: unknown;
}

interface SectionDefinition {
  title?: unknown;
  description?: unknown;
  fields?: unknown;
}

function objectValue(value: Prisma.JsonValue): Record<string, Prisma.JsonValue> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, Prisma.JsonValue>)
    : {};
}

function sectionsFrom(value: Prisma.JsonValue): SectionDefinition[] {
  const sections = objectValue(value).sections;
  return Array.isArray(sections) ? (sections as SectionDefinition[]) : [];
}

/**
 * Money, as money. `displayValue` walks an unknown value and joins its keys,
 * which is right for an arbitrary field and wrong for a price: a client
 * opening their invoice read `qty: 2 · amount: 3600 · unitPrice: 1800` and had
 * no total anywhere on the page.
 */
function dollars(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

/**
 * A `yyyy-mm-dd` field is a calendar date, so it is parsed as local rather
 * than as UTC midnight. Parsed as UTC it renders a day early for every reader
 * west of Greenwich, which is every reader this product has.
 */
function calendarDate(value: Prisma.JsonValue | undefined): string | null {
  if (typeof value !== "string") return null;
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Priced rows, for the person paying them.
 *
 * The total is the sum of the amounts on screen rather than the stored
 * `totalDue`. Both are written by the editor and normally agree, but a client
 * reading an invoice adds the column up; a footer that disagrees with the rows
 * above it reads as an error or a hidden charge, which is worse than omitting
 * a discount the template never gave the client a field to see.
 *
 * Qty and Rate collapse into a subline under the description on a phone. Four
 * numeric columns at 375px either wrap mid-figure or force the page sideways.
 */
function LineItems({ label, value }: { label: string; value: Prisma.JsonValue | undefined }) {
  const rows = coerceLineItemRows(value);
  if (rows.length === 0) {
    return (
      <div className="min-w-0 sm:col-span-2">
        <dt className="text-[10px] uppercase tracking-[0.16em] text-muted">{label}</dt>
        <dd className="mt-1 text-sm leading-6 text-steel">Not provided</dd>
      </div>
    );
  }
  const total = rows.reduce(
    (sum, row) => sum + (Number.isFinite(row.amount) ? row.amount : 0),
    0,
  );
  return (
    <div className="min-w-0 sm:col-span-2">
      <dt className="text-[10px] uppercase tracking-[0.16em] text-muted">{label}</dt>
      <dd className="mt-3">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-card-border text-[10px] uppercase tracking-[0.16em] text-muted">
              <th className="pb-2 pr-4 text-left font-normal">Description</th>
              <th className="hidden pb-2 px-4 text-right font-normal sm:table-cell">Qty</th>
              <th className="hidden pb-2 px-4 text-right font-normal sm:table-cell">Rate</th>
              <th className="pb-2 pl-4 text-right font-normal">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} className="border-b border-card-border/60 align-top">
                <td className="py-3 pr-4 text-steel">
                  {row.description || "Line item"}
                  <span className="mt-1 block text-xs tabular-nums text-muted sm:hidden">
                    {row.qty} &times; {dollars(row.unitPrice)}
                  </span>
                </td>
                <td className="hidden py-3 px-4 text-right tabular-nums text-steel sm:table-cell">
                  {row.qty}
                </td>
                <td className="hidden py-3 px-4 text-right tabular-nums text-steel sm:table-cell">
                  {dollars(row.unitPrice)}
                </td>
                <td className="py-3 pl-4 text-right tabular-nums text-steel">
                  {dollars(row.amount)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            {/* Four cells, not a colSpan. A colSpan in the footer makes the
                footer the widest row, so the table lays out four columns even
                where Qty and Rate are hidden, and the row amounts stop sharing
                a right edge with the total directly beneath them. */}
            <tr>
              <td className="pt-4 pr-4 text-[10px] uppercase tracking-[0.16em] text-muted">
                Total
              </td>
              <td className="hidden pt-4 px-4 sm:table-cell" />
              <td className="hidden pt-4 px-4 sm:table-cell" />
              <td className="pt-4 pl-4 text-right text-base font-semibold tabular-nums text-white">
                {dollars(total)}
              </td>
            </tr>
          </tfoot>
        </table>
      </dd>
    </div>
  );
}

function displayValue(value: Prisma.JsonValue | undefined): string {
  if (value === null || value === undefined || value === "") return "Not provided";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map((item) => displayValue(item)).join(", ");
  return Object.entries(value)
    .map(([key, item]) => `${key}: ${displayValue(item)}`)
    .join(" · ");
}

// Signature and completion stamps a signer reads on their own copy. UTC put
// an 8pm Central signature on the following day, so these read in the
// workspace's own zone from the render scope, and name that zone themselves.
// A literal " UTC" after them mislabeled Central time as UTC.
function dateTime(value: Date): string {
  return formatAdminDateTimeWithZone(value);
}

function StatusShell({
  companyName,
  title,
  body,
}: {
  companyName: string;
  title: string;
  body: string;
}) {
  return (
    <main className="min-h-screen bg-black px-6 py-20 text-steel">
      <div className="mx-auto max-w-xl border border-card-border bg-card/40 p-8">
        <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted">{companyName}</p>
        <h1 className="mt-5 font-heading text-2xl uppercase tracking-wider text-white">{title}</h1>
        <p className="mt-4 text-sm leading-6 text-chrome">{body}</p>
      </div>
    </main>
  );
}

async function PublicDocument({
  documentId,
  token,
}: {
  documentId: string;
  token: string;
}) {
  const [document, brand] = await Promise.all([
    prisma.document.findFirst({
      where: { id: documentId },
      include: {
        template: {
          select: {
            name: true,
            category: true,
            description: true,
            requiresSignature: true,
            isExternal: true,
            fieldSchema: true,
          },
        },
        project: { select: { name: true } },
        signatures: {
          select: { signerName: true, agreedAt: true },
          orderBy: { agreedAt: "desc" },
          take: 1,
        },
      },
    }),
    getWorkspaceBrand(),
  ]);

  if (!document) notFound();
  const { companyName, logoUrl, accentColor } = brand;
  const sentWithFrom = brand.showPoweredByOnPublicPages === false ? null : "d";
  const access = getPublicDocumentAccess(document, "view");
  if (!access.allowed) {
    if (access.reason === "expired") {
      await prisma.document.updateMany({
        where: { id: document.id, status: { in: ["SENT", "VIEWED"] } },
        data: { status: "EXPIRED" },
      });
      return (
        <StatusShell
          companyName={companyName}
          title="Document expired"
          body="This link is no longer active. Contact the producer for a current document."
        />
      );
    }
    if (access.reason === "cancelled") {
      return (
        <StatusShell
          companyName={companyName}
          title="Document cancelled"
          body="This document has been withdrawn. Contact the producer if you need a replacement."
        />
      );
    }
    notFound();
  }

  if (document.status === "SENT") {
    await prisma.document.updateMany({
      where: { id: document.id, status: "SENT" },
      data: { status: "VIEWED" },
    });
  }

  const formData = objectValue(document.formData);
  const sections = sectionsFrom(document.template.fieldSchema);
  // A signature document still open for signing renders its fields as inputs,
  // not as a value grid.
  const showReadOnlyValues =
    !document.template.requiresSignature || document.status === "COMPLETED";
  const signature = document.signatures[0];

  return (
    <main
      className="min-h-screen bg-black text-steel"
      style={{ "--document-accent": accentColor ?? "#d1d5db" } as CSSProperties}
    >
      <header className="border-b border-card-border bg-card/70">
        <div className="mx-auto max-w-3xl px-5 py-6 sm:px-8">
          <div className="flex items-center gap-3">
            {logoUrl ? (
              <img src={logoUrl} alt="" className="h-6 w-auto object-contain" />
            ) : null}
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-muted">{companyName}</p>
          </div>
          <h1 className="mt-3 font-heading text-2xl uppercase tracking-wider text-white sm:text-3xl">
            {document.template.name}
          </h1>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs uppercase tracking-wider text-muted">
            <span>{document.template.category}</span>
            {document.project?.name ? <span>{document.project.name}</span> : null}
            {document.recipientName ? <span>Prepared for {document.recipientName}</span> : null}
          </div>
        </div>
      </header>

      <article className="mx-auto max-w-3xl px-5 py-10 sm:px-8">
        {document.template.description ? (
          <p className="mb-10 border-l-2 border-[var(--document-accent)] pl-5 text-sm leading-7 text-chrome">
            {document.template.description}
          </p>
        ) : null}

        {/* Once the signer owns these fields, the editable form below is the
            single place they appear. Showing a read-only "Not provided" grid
            above it is what made the empty document look intentional. The
            record view returns as soon as the document is COMPLETED. */}
        {showReadOnlyValues ? (
        <div className="space-y-10">
          {sections.map((section, sectionIndex) => {
            const fields = Array.isArray(section.fields) ? (section.fields as FieldDefinition[]) : [];
            return (
              <section key={`${String(section.title)}-${sectionIndex}`}>
                {typeof section.title === "string" ? (
                  <h2 className="border-b border-card-border pb-3 font-heading text-sm uppercase tracking-[0.14em] text-white">
                    {section.title}
                  </h2>
                ) : null}
                {typeof section.description === "string" ? (
                  <p className="mt-3 text-sm leading-6 text-muted">{section.description}</p>
                ) : null}
                <dl className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2">
                  {fields.map((field, fieldIndex) => {
                    const name = typeof field.name === "string" ? field.name : "";
                    const label = typeof field.label === "string" ? field.label : name;
                    /* Priced rows are a table, and the table spans both
                       columns. Through the generic formatter they printed as
                       "qty: 2 · amount: 3600 · unitPrice: 1800" in a half-width
                       cell, which is the field names of the editor shown to
                       the paying client, with no total anywhere on the page. */
                    if (field.type === "lineItems") {
                      return (
                        <LineItems
                          key={`${name}-${fieldIndex}`}
                          label={label}
                          value={formData[name]}
                        />
                      );
                    }
                    return (
                      <div key={`${name}-${fieldIndex}`} className="min-w-0">
                        <dt className="text-[10px] uppercase tracking-[0.16em] text-muted">{label}</dt>
                        <dd className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-steel">
                          {calendarDate(formData[name]) ?? displayValue(formData[name])}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </section>
            );
          })}
        </div>
        ) : null}

        {document.status === "COMPLETED" ? (
          <section className="mt-10 border border-green-800/50 bg-green-950/20 p-6">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-green-400">Completed</p>
            <p className="mt-3 text-sm text-steel">
              {signature
                ? `Electronically signed by ${signature.signerName} on ${dateTime(signature.agreedAt)}.`
                : document.completedAt
                  ? `Completed on ${dateTime(document.completedAt)}.`
                  : "This document is complete."}
            </p>
          </section>
        ) : document.template.requiresSignature ? (
          <PublicDocumentForm
            token={token}
            fieldSchema={
              (objectValue(document.template.fieldSchema) as unknown as FieldSchema)
            }
            initialFormData={formData as Record<string, unknown>}
            requiresSignature
          />
        ) : (
          <p className="mt-10 border-t border-card-border pt-6 text-sm text-muted">
            This document is available for review and does not require an electronic signature.
          </p>
        )}

        <footer className="mt-14 border-t border-card-border pt-5 text-[10px] uppercase tracking-[0.16em] text-muted">
          <span>{companyName}</span>
          {brand.email ? <span className="ml-4 normal-case tracking-normal">{brand.email}</span> : null}
          {sentWithFrom ? (
            <span className="ml-4 normal-case tracking-normal">
              <a href={`https://production-engine.com/estimator?from=${sentWithFrom}`} rel="noopener" target="_blank">
                Sent with Production Engine
              </a>
            </span>
          ) : null}
        </footer>
      </article>
    </main>
  );
}

export default async function PublicDocumentPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const resolved = await resolveDocumentToken(token);
  if (!resolved) notFound();
  // No session on a public token page, so nothing stamped a timezone. Resolve
  // the workspace's own zone and carry it into the render scope; every date
  // this page shows a client is otherwise rendered in UTC.
  const timeZone = await withTenant({ tenantId: resolved.tenantId }, () =>
    getTenantTimeZone(),
  );
  return withTenant({ tenantId: resolved.tenantId, timezone: timeZone }, () =>
    PublicDocument({ documentId: resolved.documentId, token }),
  );
}
