import { prisma } from "@/lib/prisma";
import { createShareHandlers } from "@/lib/share-route-handler";

const handlers = createShareHandlers({
  model: prisma.shootDaySchedule,
  pathPrefix: "sds",
  logRoute: "/api/production/shoot-day-schedules/[id]/share",
});

export const GET = handlers.GET;
export const POST = handlers.POST;
export const DELETE = handlers.DELETE;
