import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { receiptDeleteEffect } from "@/lib/traffic-guards";
import TrafficDetailShell from "@/components/admin/traffic/TrafficDetailShell";
import TrafficRecordActions from "@/components/admin/traffic/TrafficRecordActions";
import { VERSION_STATUS_LABELS } from "@/components/admin/traffic/VersionStatusChip";
import {
  CONFIRMATION_SOURCE_LABELS,
  type ConfirmationSource,
} from "@/components/admin/traffic/DeliveryReceiptForm";

export const metadata = { title: "Delivery confirmation · Production Engine" };

export const dynamic = "force-dynamic";

export default async function DeliveryReceiptDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const scoped = await runPageInTenantScope(async () => {
    const receipt = await prisma.deliveryReceipt.findFirst({
      where: { id },
      include: {
        trafficPackage: {
          select: {
            id: true,
            destination: true,
            versionVariantId: true,
            versionVariant: {
              select: {
                id: true,
                label: true,
                status: true,
                deliverable: { select: { id: true, title: true } },
                project: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });
    // NOT `return null`. runPageInTenantScope answers null for "no session", so
    // a bare null here would make a missing receipt indistinguishable from a
    // signed-out caller and bounce a valid producer to /sign-in. Absence gets
    // its own shape. See app/app/vendors/[id]/page.tsx.
    if (!receipt) return { receipt: null } as const;
    const remainingReceiptsOnVersion = await prisma.deliveryReceipt.count({
      where: {
        id: { not: id },
        trafficPackage: {
          versionVariantId: receipt.trafficPackage.versionVariantId,
        },
      },
    });
    // The name behind the raw user id, same lookup the project rights page
    // uses for acknowledgedByUserId. A miss (deleted account) falls back to
    // the id-free "Not recorded" the fact already showed.
    const loggedByName = receipt.deliveredByUserId
      ? (
          await prisma.authUser.findUnique({
            where: { id: receipt.deliveredByUserId },
            select: { name: true },
          })
        )?.name ?? null
      : null;
    return { receipt, remainingReceiptsOnVersion, loggedByName };
  });

  // null now means one thing only: there is no session.
  if (!scoped) redirect("/sign-in");
  // Absent, or owned by another workspace. findFirst answers nothing for both.
  if (!scoped.receipt) notFound();
  const { receipt, remainingReceiptsOnVersion, loggedByName } = scoped;
  const version = receipt.trafficPackage.versionVariant;
  const backHref = `/app/traffic/packages/${receipt.trafficPackage.id}`;

  // The SAME call the DELETE handler makes, so the confirmation dialog states
  // the consequence the server is about to apply rather than approximating it.
  const effect = receiptDeleteEffect({
    versionStatus: version.status,
    remainingReceiptsOnVersion,
    versionLabel: version.label,
    destination: receipt.destination,
  });

  return (
    <TrafficDetailShell
      kicker="Delivery confirmation"
      title={`${receipt.destination}: ${receipt.confirmationToken}`}
      subtitle={`Confirmed via ${
        CONFIRMATION_SOURCE_LABELS[receipt.confirmationSource as ConfirmationSource] ??
        receipt.confirmationSource
      } on ${version.label}`}
      backHref={backHref}
      backLabel="Back to package"
      facts={[
        { label: "Project", value: version.project.name },
        { label: "Deliverable", value: version.deliverable.title },
        { label: "Version status", value: VERSION_STATUS_LABELS[version.status] },
        {
          label: "Delivered",
          value: receipt.deliveredAt.toISOString().slice(0, 10),
        },
        {
          label: "Logged by",
          value: loggedByName ?? "Not recorded",
        },
        { label: "Notes", value: receipt.notes ?? "None" },
      ]}
    >
      <TrafficRecordActions
        endpoint={`/api/traffic/receipts/${receipt.id}`}
        backHref={backHref}
        resourceLabel="delivery confirmation"
        // DeliveryReceipt has no updatedAt column: it records a confirmation
        // somebody else gave us, so it is retracted rather than rewritten.
        editable={false}
        fields={[]}
        deleteConsequence={effect.note}
      />
    </TrafficDetailShell>
  );
}
