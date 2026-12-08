import { NextResponse } from "next/server";
import { CrewInvoiceStatus, PaymentMethod, Prisma } from "@prisma/client";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { crewInvoiceAmountCents } from "@/lib/crew-invoice-amount";
import { voidCommitmentLedgerEntry } from "@/lib/commitment-ledger";
import { transitionCrewInvoiceToPaid } from "@/lib/crew-invoice-mark-paid";
import { syncCrewPaySupersession } from "@/lib/crew-pay-supersession";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";

const patchSchema = z
  .object({
    status: z.nativeEnum(CrewInvoiceStatus).optional(),
    paymentMethod: z.nativeEnum(PaymentMethod).nullable().optional(),
    paymentDetails: z.record(z.string(), z.unknown()).nullable().optional(),
    paidNote: z.string().trim().max(2_000).nullable().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, "At least one field is required");

type Context = { params: Promise<{ id: string }> };

async function PATCHInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const parsed = patchSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error, "Invalid crew invoice update") },
      { status: 400 },
    );
  }

  const { id } = await params;
  const existing = await prisma.crewInvoice.findFirst({
    where: { id },
    include: {
      document: { select: { projectId: true, formData: true } },
      crewMember: { select: { id: true, name: true } },
    },
  });
  if (!existing) {
    return NextResponse.json({ error: "Crew invoice not found" }, { status: 404 });
  }

  const { status, paymentMethod, paymentDetails, paidNote } = parsed.data;
  const markingPaid = status === "PAID" && existing.status !== "PAID";
  const reversingPaid = status !== undefined && status !== "PAID" && existing.status === "PAID";
  const amountCents = crewInvoiceAmountCents(
    existing.document.formData as Record<string, unknown>,
  );
  if (markingPaid && (!existing.document.projectId || amountCents <= 0)) {
    return NextResponse.json(
      { error: "A project-linked invoice with a positive total is required before marking paid" },
      { status: 409 },
    );
  }

  const paidAt = markingPaid ? new Date() : existing.paidAt;
  await prisma.$transaction(async (tx) => {
    const updateData: Prisma.CrewInvoiceUpdateManyMutationInput = {
      ...(status !== undefined ? { status } : {}),
      ...(paymentMethod !== undefined ? { paymentMethod } : {}),
      ...(paymentDetails !== undefined
        ? {
            paymentDetails:
              paymentDetails === null
                ? Prisma.JsonNull
                : (paymentDetails as Prisma.InputJsonValue),
          }
        : {}),
      ...(paidNote !== undefined ? { paidNote } : {}),
      ...(markingPaid ? { paidAt } : {}),
      ...(reversingPaid ? { paidAt: null } : {}),
    };

    if (markingPaid) {
      await transitionCrewInvoiceToPaid(tx, existing, {
        amountCents,
        paidAt: paidAt ?? new Date(),
        data: updateData,
      });
    } else {
      await tx.crewInvoice.update({ where: { id }, data: updateData });
      if (reversingPaid) {
        await voidCommitmentLedgerEntry(
          "crew_invoice",
          existing.id,
          `Crew invoice returned to ${status.toLowerCase()}`,
          tx,
        );
        // With the bill no longer paid, the roster line's paid mark or the
        // booking carries this person's pay again.
        if (existing.document.projectId) {
          await syncCrewPaySupersession(existing.document.projectId, existing.crewMemberId, tx);
        }
      }
    }
  });

  const invoice = await prisma.crewInvoice.findFirst({
    where: { id },
    include: {
      crewMember: { select: { id: true, name: true } },
      document: { select: { id: true, projectId: true, formData: true } },
    },
  });
  return NextResponse.json(invoice);
}

export const PATCH = withTenantRoute(PATCHInner);
