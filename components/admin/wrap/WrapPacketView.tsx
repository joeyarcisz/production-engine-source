import Link from "next/link";
import type { VendorPaymentState, WrapPacket } from "@prisma/client";
import type { WrapPacketContent } from "@/lib/wrap-packet";
import { formatBps, formatCentsOrPlaceholder } from "@/lib/money";
import { formatAdminDateTimeInZone, isoDayInZone } from "@/lib/dates";
import { EmptyState } from "@/components/app/EmptyState";
import CollectionStageChip from "./CollectionStageChip";
import PayrollCloseoutStateChip from "./PayrollCloseoutStateChip";
import { KIND_LABELS } from "./archive-kinds";

/**
 * The wrap packet is the document a producer hands over at the end of a job, and
 * every one of its ten sections is compiled from records made somewhere else in
 * the product. An empty section used to say only that: "No collection notes.",
 * "No archive records yet.", "No payroll closeout row." Seven dead ends on the
 * one screen where being told what is missing is the entire point.
 *
 * Two things every empty section now carries, both of which lib/wrap-packet.ts
 * decides and neither of which was visible here:
 *
 *   WHERE THE ROW COMES FROM. Each section maps to exactly one screen, and all
 *   of them are reachable from this project. They are named, and linked.
 *
 *   THAT THIS IS A SNAPSHOT. contentJson is frozen at compile time. Writing the
 *   missing record does not change a packet that already exists, so an empty
 *   section is only cleared by a re-compile. The button is in the header above.
 *
 * Section 5, missing documentation, reads the same archiveRecord rows as section
 * 9, which is why an empty section 9 is the reason section 5 lists every
 * category. That relationship is stated in the copy rather than left to be
 * rediscovered.
 */

interface Props {
  packet: WrapPacket & {
    compiledByUser?: { name: string } | null;
  };
  // The workspace's IANA zone, resolved by the packet page with
  // getTenantTimeZone(). This component renders after that page's tenant
  // scope has unwound, so formatAdminDateIso would find no zone here and fall
  // back to the UTC day.
  timeZone: string;
}

interface SectionProps {
  title: string;
  children: React.ReactNode;
}

function Section({ title, children }: SectionProps) {
  return (
    <section className="border border-card-border rounded-md p-4 bg-card">
      <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
        {title}
      </h3>
      <div className="mt-3 text-xs text-chrome">{children}</div>
    </section>
  );
}

// Every *Cents field on the packet is integer cents. This is a client-facing
// document, so the cents -> dollars division happens here, exactly once.
function formatDollars(value: number | null | undefined): string {
  return formatCentsOrPlaceholder(value);
}

// The workspace's wall-clock date and time for a real instant, in the admin
// UI's "Sep 26, 2026, 9:30 PM" shape. toLocaleString() read the server's zone,
// which is UTC on Vercel, so a packet compiled at 9 PM in Chicago read as the
// next morning.
function formatDate(
  value: Date | string | null | undefined,
  timeZone: string,
): string {
  if (!value) return "N/A";
  return formatAdminDateTimeInZone(value, timeZone);
}

// The workspace's calendar day for a real instant: a change order approved at
// 9 PM in Chicago reads as that day, not the next.
function formatShortDate(
  value: Date | string | null | undefined,
  timeZone: string,
): string {
  if (!value) return "N/A";
  return isoDayInZone(value, timeZone);
}

// Deliberately the UTC calendar day, for a date-only value stored as midnight
// UTC of the picked day (a collection note's followUpAt comes from an
// <input type="date">). Reading it in a zone west of UTC names the day before.
function formatCalendarDay(value: Date | string | null | undefined): string {
  if (!value) return "N/A";
  return isoDayInZone(value, "UTC");
}

/**
 * lib/wrap-packet.ts writes section 5 as machine keys: `archive:delivery_log`,
 * `learning:whatChangesNextTime`. They were rendered raw, so the one section
 * whose whole job is telling a producer what to go and fix was written in the
 * schema's vocabulary rather than theirs. Anything unrecognised falls through
 * unchanged, so a new category shows up as itself instead of disappearing.
 */
const PRESERVE_SET_LABELS: Record<string, string> = {
  budget: "the approved budget",
  cos: "the approved change orders",
  matrix: "the deliverable matrix",
  rights: "the rights windows",
  schedule: "the shooting schedule",
  dprs: "the daily production reports",
  delivery_log: "the delivery log",
  masters: "the delivered masters",
  archive_note: "the archive note",
};

// §3 renders content.vendorInvoiceStatus.byState, whose keys are the vendor
// payment state enum plus the synthetic "unpaid" bucket for a commitment with
// no invoice at all. Both need a producer-facing label, not the raw value.
const VENDOR_INVOICE_STATE_LABELS: Record<VendorPaymentState | "unpaid", string> = {
  pending: "Pending",
  scheduled: "Approved",
  paid: "Paid",
  disputed: "Disputed",
  voided: "Voided",
  unpaid: "Unpaid",
};

function vendorInvoiceStateLabel(state: string): string {
  return (
    (VENDOR_INVOICE_STATE_LABELS as Record<string, string>)[state] ?? state
  );
}

// §9 renders archive locations, whose kind is stored as a plain string on the
// snapshot. KIND_LABELS is the one map the archive form and archive page
// already use for this same ArchiveKind enum.
function archiveKindLabel(kind: string): string {
  return (KIND_LABELS as Record<string, string>)[kind] ?? kind;
}

function formatMissingItem(item: string): string {
  if (item.startsWith("archive:")) {
    const category = item.slice("archive:".length);
    const label = PRESERVE_SET_LABELS[category] ?? category;
    return `No archive record covers ${label}`;
  }
  if (item === "learning:whatFailed") {
    return "The learning capture does not say what failed";
  }
  if (item === "learning:whatChangesNextTime") {
    return "The learning capture does not say what changes next time";
  }
  return item;
}

export default function WrapPacketView({ packet, timeZone }: Props) {
  const content = packet.contentJson as unknown as WrapPacketContent;
  const project = `/app/production/projects/${packet.projectId}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="border border-card-border rounded-md p-4 bg-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-[family-name:var(--font-heading)] text-xl uppercase tracking-widest text-steel">
              Wrap packet v{packet.version}
            </h2>
            <p className="mt-1 text-xs text-muted">
              Compiled {formatDate(packet.compiledAt, timeZone)}
              {packet.compiledByUser?.name
                ? ` by ${packet.compiledByUser.name}`
                : ""}
            </p>
            <p className="mt-1 text-xs text-muted max-w-2xl leading-relaxed">
              Everything below is a snapshot of that moment. Records added since
              then show up only after you re-compile.
            </p>
          </div>
        </div>
      </div>

      <Section title="1. Final actual status">
        {content.finalActualStatus ? (
          <table className="w-full text-xs">
            <tbody>
              <tr className="border-b border-card-border">
                <td className="py-1 text-muted uppercase tracking-widest text-[10px]">
                  Estimated total
                </td>
                <td className="py-1 text-right text-steel">
                  {formatDollars(content.finalActualStatus.estimatedTotalCents)}
                </td>
              </tr>
              <tr className="border-b border-card-border">
                <td className="py-1 text-muted uppercase tracking-widest text-[10px]">
                  Actual total
                </td>
                <td className="py-1 text-right text-steel">
                  {formatDollars(content.finalActualStatus.actualTotalCents)}
                </td>
              </tr>
              <tr className="border-b border-card-border">
                <td className="py-1 text-muted uppercase tracking-widest text-[10px]">
                  Variance
                </td>
                <td
                  className={`py-1 text-right ${
                    content.finalActualStatus.varianceTotalCents > 0
                      ? "text-red-300"
                      : content.finalActualStatus.varianceTotalCents < 0
                        ? "text-[#3b654d]"
                        : "text-steel"
                  }`}
                >
                  {formatDollars(content.finalActualStatus.varianceTotalCents)} (
                  {formatBps(content.finalActualStatus.varianceBps)})
                </td>
              </tr>
              <tr>
                <td className="py-1 text-muted uppercase tracking-widest text-[10px]">
                  Material variances
                </td>
                <td className="py-1 text-right text-steel">
                  {content.finalActualStatus.materialVarianceCount}
                </td>
              </tr>
            </tbody>
          </table>
        ) : (
          <EmptyState
            title="No actuals had been reconciled when this packet compiled."
            detail="Estimate against actual is computed from the actuals entries on the project's Budget tab. Log what the job really cost there, then re-compile."
            action={{ label: "Open Budget", href: `${project}?tab=budget` }}
          />
        )}
      </Section>

      <Section title="2. Approved extras">
        {content.approvedExtras.length === 0 ? (
          <EmptyState
            title="No change order had been approved when this packet compiled."
            detail="Change orders are raised on the project's Budget tab, and only approved ones reach this section. A draft or pending one is left out on purpose, because this is the record of what the client agreed to pay on top of the original scope."
            action={{ label: "Open Budget", href: `${project}?tab=budget` }}
          />
        ) : (
          <ul className="flex flex-col gap-1">
            {content.approvedExtras.map((co) => (
              <li
                key={co.id}
                className="flex items-center justify-between border-b border-card-border pb-1"
              >
                <span className="text-steel">
                  #{co.number} {co.title}
                </span>
                <span className="text-muted text-[10px] uppercase tracking-widest">
                  {formatShortDate(co.approvedAt, timeZone)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="3. Vendor invoice status">
        {content.vendorInvoiceStatus.total === 0 ? (
          <EmptyState
            title="No vendor had invoiced this project when the packet compiled."
            detail="A vendor invoice is billed against a purchase order, and a purchase order exists only once a commitment on the project's Budget tab is approved. With no commitment there is nothing for a vendor to bill against."
            action={{ label: "Open Budget", href: `${project}?tab=budget` }}
          />
        ) : (
        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {(
            Object.entries(content.vendorInvoiceStatus.byState) as [
              string,
              number,
            ][]
          ).map(([state, count]) => (
            <div
              key={state}
              className="flex justify-between border-b border-card-border pb-1"
            >
              <dt className="text-muted uppercase tracking-widest text-[10px]">
                {vendorInvoiceStateLabel(state)}
              </dt>
              <dd className="text-steel">{count}</dd>
            </div>
          ))}
          <div className="flex justify-between border-b border-card-border pb-1">
            <dt className="text-muted uppercase tracking-widest text-[10px]">
              Total
            </dt>
            <dd className="text-steel">{content.vendorInvoiceStatus.total}</dd>
          </div>
        </dl>
        )}
      </Section>

      <Section title="4. Payroll close status">
        {content.payrollCloseStatus ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <span className="text-muted uppercase tracking-widest text-[10px]">
                State
              </span>
              <PayrollCloseoutStateChip state={content.payrollCloseStatus.state} />
            </div>
            {content.payrollCloseStatus.totalPaidCents !== null && (
              <div className="flex items-center gap-2">
                <span className="text-muted uppercase tracking-widest text-[10px]">
                  Total paid
                </span>
                <span className="text-steel">
                  {formatDollars(content.payrollCloseStatus.totalPaidCents)}
                </span>
              </div>
            )}
            {content.payrollCloseStatus.closedAt && (
              <div className="flex items-center gap-2">
                <span className="text-muted uppercase tracking-widest text-[10px]">
                  Closed at
                </span>
                <span className="text-steel">
                  {formatDate(content.payrollCloseStatus.closedAt, timeZone)}
                </span>
              </div>
            )}
          </div>
        ) : (
          <EmptyState
            title="No payroll closeout had been opened when this packet compiled."
            detail="A closeout is opened on the project's Wrap closeouts screen and moves through timecards final, then payroll issued, then closed. Until one exists, crew pay on this job has no recorded end state."
            action={{
              label: "Open Wrap closeouts",
              href: `${project}/wrap/closeouts`,
            }}
          />
        )}
      </Section>

      <Section title="5. Missing documentation">
        {content.missingDocumentation.length === 0 ? (
          <div className="max-w-2xl">
            <p className="text-sm text-[#3b654d]">Nothing missing.</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Every preserve-set category is covered by an archive record, and
              the learning capture answers both what failed and what changes
              next time.
            </p>
          </div>
        ) : (
          <div>
            <ul className="flex flex-col gap-1">
              {content.missingDocumentation.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-red-300 text-xs"
                >
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-red-300 mt-1.5 shrink-0" />
                  <span>{formatMissingItem(item)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 max-w-2xl text-xs leading-relaxed text-muted">
              Archive gaps are closed by adding a record on Wrap archive and
              tagging it with the categories it covers. The two learning
              questions are answered on Wrap learning. Both are checked again
              the next time you compile.
            </p>
            <p className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
              <Link
                href={`${project}/wrap/archive`}
                className="inline-block py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel hover:underline"
              >
                Open Wrap archive
              </Link>
              <Link
                href={`${project}/wrap/learning`}
                className="inline-block py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted hover:underline"
              >
                Open Wrap learning
              </Link>
            </p>
          </div>
        )}
      </Section>

      <Section title="6. Collection notes">
        {content.collectionNotes.length === 0 ? (
          <EmptyState
            title="No collection note had been written when this packet compiled."
            detail="Aging on this job is built from notes, not from the invoices themselves. Each note records what is still outstanding, which stage the chase is at, and when to follow up. They are written on the project's Wrap collections screen."
            action={{
              label: "Open Wrap collections",
              href: `${project}/wrap/collections`,
            }}
          />
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-card-border">
                <th scope="col" className="py-1 text-left text-muted uppercase tracking-widest text-[10px]">
                  Stage
                </th>
                <th scope="col" className="py-1 text-right text-muted uppercase tracking-widest text-[10px]">
                  Outstanding
                </th>
                <th scope="col" className="py-1 text-left text-muted uppercase tracking-widest text-[10px]">
                  Note
                </th>
                <th scope="col" className="py-1 text-left text-muted uppercase tracking-widest text-[10px]">
                  Follow up
                </th>
              </tr>
            </thead>
            <tbody>
              {content.collectionNotes.map((n) => (
                <tr key={n.id} className="border-b border-card-border">
                  <td className="py-1">
                    <CollectionStageChip stage={n.stage} />
                  </td>
                  <td className="py-1 text-right text-steel">
                    {formatDollars(n.amountOutstandingCents)}
                  </td>
                  <td className="py-1 text-steel">{n.note}</td>
                  <td className="py-1 text-muted">
                    {formatCalendarDay(n.followUpAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="7. Unresolved rights">
        {content.unresolvedRights.length === 0 ? (
          <EmptyState
            title="No rights window was still open when this packet compiled."
            detail="Only windows ending after the compile time are listed here, so an empty section can also mean every window has already run out. A window is set per deliverable on the project's Post rights screen, and it is what says how long the client may keep running the work."
            action={{
              label: "Open Post rights",
              href: `${project}/traffic/rights`,
            }}
          />
        ) : (
          <ul className="flex flex-col gap-1">
            {content.unresolvedRights.map((r) => (
              <li
                key={r.id}
                className="flex items-start gap-2 text-[#8a6228] text-xs"
              >
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#8a6228] mt-1.5 shrink-0" />
                <span>
                  {r.mediaScope} / {r.territory} ends{" "}
                  {formatShortDate(r.endsAt, timeZone)}
                  {r.hasActiveHold ? " (active hold)" : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="8. Delivery log">
        {content.deliveryLog.length === 0 ? (
          <EmptyState
            title="Nothing had been delivered when this packet compiled."
            detail="A receipt is logged against a version each time a package goes out to a destination, on the project's Post page. This log is the proof that delivery happened, so an empty one is worth checking before the packet leaves your hands."
            action={{ label: "Open Post", href: `${project}/traffic` }}
          />
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-card-border">
                <th scope="col" className="py-1 text-left text-muted uppercase tracking-widest text-[10px]">
                  Deliverable
                </th>
                <th scope="col" className="py-1 text-left text-muted uppercase tracking-widest text-[10px]">
                  Version
                </th>
                <th scope="col" className="py-1 text-left text-muted uppercase tracking-widest text-[10px]">
                  Destination
                </th>
                <th scope="col" className="py-1 text-left text-muted uppercase tracking-widest text-[10px]">
                  Delivered
                </th>
              </tr>
            </thead>
            <tbody>
              {content.deliveryLog.map((d) => (
                <tr key={d.receiptId} className="border-b border-card-border">
                  <td className="py-1 text-steel">{d.deliverableTitle}</td>
                  <td className="py-1 text-steel">{d.versionLabel}</td>
                  <td className="py-1 text-steel">{d.destination}</td>
                  <td className="py-1 text-muted">{formatDate(d.deliveredAt, timeZone)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="9. Archive locations">
        {content.archiveLocations.length === 0 ? (
          <EmptyState
            title="No archive location had been recorded when this packet compiled."
            detail="An archive record names where the footage and project files actually live, and tags which preserve-set categories that location covers. Section 5 above reads these same records, which is why an empty archive is what makes everything read as missing. They are added on the project's Wrap archive screen."
            action={{
              label: "Open Wrap archive",
              href: `${project}/wrap/archive`,
            }}
          />
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-card-border">
                <th scope="col" className="py-1 text-left text-muted uppercase tracking-widest text-[10px]">
                  Kind
                </th>
                <th scope="col" className="py-1 text-left text-muted uppercase tracking-widest text-[10px]">
                  Label
                </th>
                <th scope="col" className="py-1 text-left text-muted uppercase tracking-widest text-[10px]">
                  Path
                </th>
                <th scope="col" className="py-1 text-left text-muted uppercase tracking-widest text-[10px]">
                  Verified
                </th>
              </tr>
            </thead>
            <tbody>
              {content.archiveLocations.map((a) => (
                <tr key={a.id} className="border-b border-card-border">
                  <td className="py-1 text-steel">{archiveKindLabel(a.kind)}</td>
                  <td className="py-1 text-steel">{a.label}</td>
                  <td className="py-1 text-chrome break-all">{a.path}</td>
                  <td className="py-1 text-muted">{formatDate(a.verifiedAt, timeZone)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="10. Billing recommendation">
        <div className="flex flex-col gap-2">
          <p
            className={`font-[family-name:var(--font-heading)] text-lg uppercase tracking-widest ${
              content.billingRecommendation.ready
                ? "text-[#3b654d]"
                : "text-amber-200"
            }`}
          >
            {content.billingRecommendation.ready
              ? "Ready to invoice"
              : "Not ready yet"}
          </p>
          <p className="text-xs text-chrome">
            {content.billingRecommendation.blockingCount} item
            {content.billingRecommendation.blockingCount === 1 ? "" : "s"},{" "}
            {content.billingRecommendation.warningCount} warning
            {content.billingRecommendation.warningCount === 1 ? "" : "s"}
          </p>
          <p className="max-w-2xl text-xs leading-relaxed text-muted">
            This verdict is frozen at compile time, and it is a summary: the
            billing readiness panel on the project&apos;s Wrap screen names each
            blocking item and each warning, and re-checks on demand.
          </p>
          <p>
            <Link
              href={`${project}/wrap`}
              className="inline-block py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel hover:underline"
            >
              Open billing readiness
            </Link>
          </p>
        </div>
      </Section>
    </div>
  );
}
