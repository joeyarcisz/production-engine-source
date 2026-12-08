import { cookies } from "next/headers";
import { prismaUnsafe } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { isWritable } from "@/lib/billing/enforcement";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RouteHandler = (...args: any[]) => Promise<Response>;

/**
 * Resolve a client-portal session before the tenant-scoped Prisma client is
 * used, then run the complete route inside that tenant's AsyncLocalStorage
 * scope. Public login/setup routes do not use this wrapper.
 */
export function withPortalRoute<H extends RouteHandler>(handler: H): H {
  const wrapped = async (...args: Parameters<H>): Promise<Response> => {
    const token = (await cookies()).get("pe_client_token")?.value;
    if (!token) return handler(...args);
    const session = await prismaUnsafe.clientSession.findUnique({
      where: { token },
      select: { tenantId: true, expiresAt: true, lastActive: true },
    });
    if (!session) return handler(...args);
    const tenant = await prismaUnsafe.tenant.findUnique({
      where: { id: session.tenantId },
      select: { status: true },
    });
    if (!tenant) return handler(...args);
    return withTenant(
      {
        tenantId: session.tenantId,
        role: "CLIENT",
        writable: isWritable(tenant.status),
      },
      () => handler(...args),
    );
  };
  return wrapped as H;
}
