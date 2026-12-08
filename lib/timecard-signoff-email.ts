/**
 * The timecard sign-off email: one crew line, its own private link, and how
 * many of its cards are still waiting on a signature.
 */
import { prisma } from "./prisma";
import { W9_FROM } from "./w9-request-email";
import { sendEmail, isEmailAccepted } from "./resend-client";
import { getOrCreateTimecardSignoffLink, buildTimecardSignoffUrl } from "./timecard-signoff";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildTimecardSignoffEmail(args: {
  recipientName: string | null;
  companyName: string;
  projectName: string;
  url: string;
  unsignedDays: number;
}): { subject: string; text: string; html: string } {
  const name = args.recipientName?.trim() || "there";
  const subject = `Check your timecards for ${args.projectName}`;
  const dayWord = args.unsignedDays === 1 ? "day" : "days";
  const lead = `You have ${args.unsignedDays} ${dayWord} waiting for your sign-off on ${args.projectName}.`;
  return {
    subject,
    text: `Hi ${name},\n\n${lead}\n\n${args.url}\n\n${args.companyName}`,
    html: `
            <div style="font-family:Arial,sans-serif;line-height:1.5;color:#111">
              <p>Hi ${escapeHtml(name)},</p>
              <p>${escapeHtml(lead)}</p>
              <p><a href="${args.url}" style="display:inline-block;padding:10px 14px;background:#111;color:#fff;text-decoration:none">Check your timecards</a></p>
              <p style="font-size:13px;color:#666">${escapeHtml(args.companyName)}</p>
            </div>
          `,
  };
}

export type SignoffEmailRow = {
  projectCrewId: string;
  name: string;
  email: string | null;
  unsignedDays: number;
  lastEmailedAt: Date | null;
};

/** One row per crew line on the job that has at least one timecard. */
export async function listSignoffEmailRows(projectId: string): Promise<SignoffEmailRow[]> {
  const lines = await prisma.projectCrew.findMany({
    where: { projectId, timecards: { some: {} } },
    select: {
      id: true,
      name: true,
      crewMember: { select: { email: true } },
      timecards: { select: { crewSignedAt: true } },
      timecardSignoffLinks: { select: { lastEmailedAt: true } },
    },
    orderBy: { name: "asc" },
  });
  return lines.map((line) => {
    const rawEmail = line.crewMember?.email?.trim();
    return {
      projectCrewId: line.id,
      name: line.name,
      email: rawEmail ? rawEmail : null,
      unsignedDays: line.timecards.filter((card) => !card.crewSignedAt).length,
      lastEmailedAt: line.timecardSignoffLinks[0]?.lastEmailedAt ?? null,
    };
  });
}

export type SignoffEmailOutcome = "sent" | "failed" | "no_email" | "all_signed" | "not_found";

export async function sendTimecardSignoffEmail(args: {
  projectId: string;
  projectCrewId: string;
  origin: string;
  companyName: string;
  projectName: string;
}): Promise<SignoffEmailOutcome> {
  const line = await prisma.projectCrew.findFirst({
    where: { id: args.projectCrewId, projectId: args.projectId, timecards: { some: {} } },
    select: {
      id: true,
      name: true,
      crewMember: { select: { email: true } },
      timecards: { select: { crewSignedAt: true } },
    },
  });
  if (!line) return "not_found";

  const unsignedDays = line.timecards.filter((card) => !card.crewSignedAt).length;
  if (unsignedDays === 0) return "all_signed";

  const email = line.crewMember?.email?.trim();
  if (!email) return "no_email";

  const link = await getOrCreateTimecardSignoffLink(args.projectId, args.projectCrewId);
  const url = buildTimecardSignoffUrl(args.origin, link.token);
  const result = await sendEmail(
    {
      from: W9_FROM,
      to: email,
      ...buildTimecardSignoffEmail({
        recipientName: line.name,
        companyName: args.companyName,
        projectName: args.projectName,
        url,
        unsignedDays,
      }),
    },
    {
      route: "POST /api/production/projects/[id]/timecards/signoff-email",
      ref: { kind: "timecardSignoffLink", id: link.id },
    },
  );
  if (!isEmailAccepted(result)) return "failed";

  await prisma.timecardSignoffLink.update({
    where: { id: link.id },
    data: { lastEmailedAt: new Date(), lastEmailedTo: email },
  });
  return "sent";
}
