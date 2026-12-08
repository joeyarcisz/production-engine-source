import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import {
  generateClientInvoiceNumberInTx,
  invoiceLineCreateData,
  recomputeInvoiceTotals,
} from "@/lib/client-invoice";
import {
  BillingActionError,
  buildChangeOrderLineItems,
  buildDepositLineItems,
  buildRemainingBalanceLineItems,
  labelForAction,
  MAX_INVOICE_LINE_ITEMS_PER_ACTION,
  type InvoiceLineItem,
} from "@/lib/invoice-actions";
import { getProjectFinancials } from "@/lib/project-financials";
import { createScheduledMilestoneInvoice } from "@/lib/scheduled-milestone-invoice";
import { prisma } from "@/lib/prisma";
import { reconcileRevenueLedgerEntry } from "@/lib/revenue-ledger";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";

/**
 * The billing actions this route accepts.
 *
 * `schedule_milestone` bills one allocated milestone off a locked budget and
 * carries its own reconciliation. The other three bill the contract directly
 * and share the simpler path below.
 *
 * `deposit` and `remaining_balance` were reachable from the billing card long
 * before this route understood them: BillingActionButton has always posted
 * them here, against a schema that was a bare `z.literal("schedule_milestone")`,
 * so both buttons answered every click with a 400 and no invoice. The builders
 * they need already existed in lib/invoice-actions.ts, unused.
 *
 * `manual` takes explicit line items, which is what lets the budget-split
 * selector put labor and gear on separate invoices.
 *
 * `change_order` bills one approved change order for its client price and
 * links the order to the draft, so the order stops counting as unbilled.
 * The link is written inside the invoice transaction with a guard on the
 * order's state, so two producers billing the same order at once get one
 * invoice and one 409, not two invoices.
 */
const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("schedule_milestone"),
    milestoneKey: z.string().trim().min(1).max(64),
  }),
  z.object({
    action: z.literal("deposit"),
    percentage: z.number().positive().max(100).optional(),
  }),
  z.object({ action: z.literal("remaining_balance") }),
  z.object({
    action: z.literal("change_order"),
    changeOrderId: z.string().trim().min(1),
  }),
  z.object({
    action: z.literal("manual"),
    lineItems: z
      .array(
        z.object({
          description: z.string().trim().min(1).max(500),
          quantity: z.number().int().positive().max(10_000),
          unitAmountCents: z.number().int().positive(),
        }),
      )
      .min(1)
      .max(MAX_INVOICE_LINE_ITEMS_PER_ACTION),
  }),
]);

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json(
      { error: zodMessage(body.error, "Invalid billing action") },
      { status: 400 },
    );
  }

  const [project, config] = await Promise.all([
    prisma.project.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, contactId: true },
    }),
    prisma.tenantConfig.findFirst({
      select: {
        documentNumberPrefix: true,
        currency: true,
        salesTaxBps: true,
        ianaTimezone: true,
      },
    }),
  ]);
  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
  if (!project.contactId) {
    return NextResponse.json(
      { error: "Assign a project contact before invoicing" },
      { status: 400 },
    );
  }
  // Contract billing: deposit, remaining balance, or an explicit selection.
  // None of these read the billing schedule, so none of them require a locked
  // budget the way a scheduled milestone does.
  if (body.data.action !== "schedule_milestone") {
    const action = body.data;
    let lines: InvoiceLineItem[];
    let memo: string | null;
    try {
      if (action.action === "manual") {
        lines = action.lineItems;
        memo = null;
      } else if (action.action === "change_order") {
        const order = await prisma.changeOrder.findFirst({
          where: { id: action.changeOrderId, projectId: id },
          include: { invoicedClientInvoice: { select: { status: true } } },
        });
        if (!order) {
          return NextResponse.json(
            { error: "Change order not found" },
            { status: 404 },
          );
        }
        if (
          order.invoicedClientInvoiceId &&
          order.invoicedClientInvoice?.status !== "void"
        ) {
          throw new BillingActionError(
            "already_billed",
            `Change order ${order.number} is already on an invoice.`,
          );
        }
        const built = buildChangeOrderLineItems(order);
        lines = built.lineItems;
        memo = built.memo;
      } else {
        const financials = await getProjectFinancials(id);
        const built =
          action.action === "deposit"
            ? buildDepositLineItems(financials, action.percentage ?? 50)
            : buildRemainingBalanceLineItems(financials);
        lines = built.lineItems;
        memo = built.memo;
      }
    } catch (error) {
      if (error instanceof BillingActionError) {
        return NextResponse.json(
          { error: error.message, code: error.code },
          { status: 409 },
        );
      }
      throw error;
    }

    const totals = recomputeInvoiceTotals(lines, config?.salesTaxBps ?? 0);
    let invoice;
    try {
      invoice = await prisma.$transaction(async (tx) => {
      const number = await generateClientInvoiceNumberInTx(
        tx,
        auth.tenantId,
        config?.documentNumberPrefix || "INV",
      );
      const created = await tx.clientInvoice.create({
        data: {
          tenantId: auth.tenantId,
          number,
          projectId: id,
          contactId: project.contactId as string,
          currency: config?.currency ?? "USD",
          subtotalCents: totals.subtotalCents,
          taxCents: totals.taxCents,
          totalCents: totals.totalCents,
          // Draft, unissued, and undated on purpose. These actions assemble
          // the numbers; the producer reviews the draft and sets the terms
          // before it goes out, the same as a hand-built invoice.
          memo: memo ?? labelForAction(action.action),
          // Recorded at creation, because this is the only moment the intent
          // is known. Afterwards a deposit is just an invoice with a memo, and
          // deciding "is this the deposit" by parsing that string is how a
          // renamed label silently stops flipping FundingStatus.depositReceived
          // when the money lands.
          isDeposit: action.action === "deposit",
          lineItems: {
            create: invoiceLineCreateData(auth.tenantId, totals.items),
          },
        },
        include: { lineItems: { orderBy: { sortOrder: "asc" } } },
      });
      if (action.action === "change_order") {
        // Same eligibility the unbilled pool uses: no link, or a link to a
        // voided invoice. Zero rows means someone billed it first; the
        // throw rolls the invoice back.
        const linked = await tx.changeOrder.updateMany({
          where: {
            id: action.changeOrderId,
            projectId: id,
            status: "approved",
            OR: [
              { invoicedClientInvoiceId: null },
              { invoicedClientInvoice: { is: { status: "void" } } },
            ],
          },
          data: { invoicedClientInvoiceId: created.id },
        });
        if (linked.count === 0) {
          throw new BillingActionError(
            "already_billed",
            "This change order is already on an invoice.",
          );
        }
      }
      await reconcileRevenueLedgerEntry(
        {
          projectId: id,
          sourceType: "client_invoice",
          sourceId: created.id,
          lifecycleStage: "expected",
          label: `Client invoice ${created.number}`,
          amountCents: created.totalCents,
          currency: created.currency,
          expectedAt: created.dueAt,
        },
        `${labelForAction(action.action)} draft created`,
        tx,
      );
      return created;
      });
    } catch (error) {
      if (error instanceof BillingActionError) {
        return NextResponse.json(
          { error: error.message, code: error.code },
          { status: 409 },
        );
      }
      throw error;
    }
    return NextResponse.json(invoice, { status: 201 });
  }

  // One shared path with the milestone release on client approval, so both
  // produce the same draft under the same guards.
  const result = await createScheduledMilestoneInvoice({
    projectId: id,
    milestoneKey: body.data.milestoneKey,
    ledgerNote: "Scheduled invoice draft created",
  });
  if (result.ok) {
    return NextResponse.json(result.invoice, { status: 201 });
  } else {
    return NextResponse.json(
      result.scheduleCode
        ? { error: result.error, code: result.scheduleCode }
        : { error: result.error },
      { status: result.status },
    );
  }
}

export const POST = withTenantRoute(POSTInner);
