import { NextResponse } from "next/server";
import {
  CrewStartPacketContactSchema,
  findDealMemoToken,
  findOpenW9Token,
  getCrewStartPacketStatus,
  saveCrewStartPacketContact,
} from "@/lib/crew-start-packet";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { resolveCrewStartPacketToken } from "@/lib/public-tokens";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { withTenant } from "@/lib/tenant-context";
import { zodMessage } from "@/lib/zod-message";

/**
 * Public: a crew member's start packet. GET reads the crew line's status and
 * links, POST saves the contact form. Same shape as app/api/tc/[token]/route.ts:
 * the token is the access control, the tenant is unknown until the token row
 * is read (lib/public-tokens), and every read/write runs inside it.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const limit = await rateLimitGuard(RATE_LIMITS.crewStartPacket);
  if (limit.blocked) return limit.response;
  try {
    const { token } = await params;
    const link = await resolveCrewStartPacketToken(token);
    if (!link) return NextResponse.json({ error: "This link is not valid." }, { status: 404 });
    return await withTenant({ tenantId: link.tenantId }, async () => {
      // A closed or deleted job's link is shut, the same as the page.
      const line = await prisma.projectCrew.findFirst({
        where: { id: link.projectCrewId, projectId: link.projectId, project: { deletedAt: null } },
        select: {
          name: true,
          role: true,
          project: { select: { name: true } },
          crewMember: { select: { personId: true } },
          contactPhone: true,
          mailingStreet: true,
          mailingCity: true,
          mailingState: true,
          mailingZip: true,
          emergencyContactName: true,
          emergencyContactPhone: true,
        },
      });
      if (!line) return NextResponse.json({ error: "This link is not valid." }, { status: 404 });

      const [status, dealMemoToken, w9Token] = await Promise.all([
        getCrewStartPacketStatus(link.projectCrewId),
        findDealMemoToken(link.projectCrewId),
        line.crewMember?.personId ? findOpenW9Token(line.crewMember.personId) : Promise.resolve(null),
      ]);

      return NextResponse.json(
        {
          name: line.name,
          role: line.role,
          projectName: line.project.name,
          status,
          dealMemoUrl: dealMemoToken ? `/d/${dealMemoToken}` : null,
          w9Url: w9Token ? `/w9/${w9Token}` : null,
          contact: {
            phone: line.contactPhone,
            mailingStreet: line.mailingStreet,
            mailingCity: line.mailingCity,
            mailingState: line.mailingState,
            mailingZip: line.mailingZip,
            emergencyContactName: line.emergencyContactName,
            emergencyContactPhone: line.emergencyContactPhone,
          },
        },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    });
  } catch (error) {
    logError({ route: "GET /api/start/[token]" }, error);
    return NextResponse.json({ error: "That did not load. Try again." }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const limit = await rateLimitGuard(RATE_LIMITS.crewStartPacket);
  if (limit.blocked) return limit.response;
  try {
    const { token } = await params;
    const link = await resolveCrewStartPacketToken(token);
    if (!link) return NextResponse.json({ error: "This link is not valid." }, { status: 404 });
    const parsed = CrewStartPacketContactSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
    return await withTenant({ tenantId: link.tenantId }, async () => {
      const result = await saveCrewStartPacketContact(link, parsed.data);
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
    });
  } catch (error) {
    logError({ route: "POST /api/start/[token]" }, error);
    return NextResponse.json({ error: "That did not save. Try again." }, { status: 500 });
  }
}
