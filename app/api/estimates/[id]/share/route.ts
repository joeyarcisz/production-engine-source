import { prisma } from "@/lib/prisma";
import { createShareHandlers } from "@/lib/share-route-handler";

const handlers = createShareHandlers({
  model: prisma.estimate,
  pathPrefix: "estimate-review",
  logRoute: "/api/estimates/[id]/share",
  // A bid outlives a job moved to Deleted; only a closed job refuses a link.
  outlivesDeletedJob: true,
});

export const GET = handlers.GET;
export const POST = handlers.POST;
export const DELETE = handlers.DELETE;
