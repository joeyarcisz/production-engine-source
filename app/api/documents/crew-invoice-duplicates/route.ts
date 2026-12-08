import { NextRequest, NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

async function GET_inner(request: NextRequest) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  const projectId = request.nextUrl.searchParams.get("projectId");
  const crewMemberId = request.nextUrl.searchParams.get("crewMemberId");
  if (!projectId || !crewMemberId) {
    return NextResponse.json({ existing: [] });
  }

  try {
    const rows = await prisma.crewInvoice.findMany({
      where: { crewMemberId, document: { projectId } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        paidAt: true,
        createdAt: true,
        document: {
          select: {
            id: true,
            formData: true,
            recipientName: true,
          },
        },
      },
    });

    return NextResponse.json({
      existing: rows.map((row) => {
        const form = (row.document.formData ?? {}) as Record<string, unknown>;
        const totalPayment =
          typeof form.totalPayment === "number"
            ? form.totalPayment
            : typeof form.total === "number"
              ? form.total
              : null;
        return {
          crewInvoiceId: row.id,
          documentId: row.document.id,
          status: row.status,
          paidAt: row.paidAt,
          createdAt: row.createdAt,
          totalPayment,
          position:
            typeof form.position === "string"
              ? form.position
              : typeof form.role === "string"
                ? form.role
                : null,
          datesWorked: {
            from: typeof form.dateFrom === "string" ? form.dateFrom : null,
            to: typeof form.dateTo === "string" ? form.dateTo : null,
          },
        };
      }),
    });
  } catch (error) {
    logError(
      { route: "GET /api/documents/crew-invoice-duplicates" },
      error,
    );
    return NextResponse.json(
      { error: "Failed to look up existing crew invoices" },
      { status: 500 },
    );
  }
}

export const GET = withTenantRoute(GET_inner);
