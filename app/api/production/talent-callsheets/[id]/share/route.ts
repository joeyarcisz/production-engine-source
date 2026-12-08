import { prisma } from "@/lib/prisma";
import { createShareHandlers } from "@/lib/share-route-handler";

const handlers = createShareHandlers({
  model: prisma.talentCallSheet,
  pathPrefix: "tcs",
  logRoute: "/api/production/talent-callsheets/[id]/share",
});

export const GET = handlers.GET;
export const POST = handlers.POST;
export const DELETE = handlers.DELETE;
