import { prisma } from "@/lib/prisma";

export function getPreProPermitDetail(id: string) {
  return prisma.permit.findFirst({
    where: { id },
    include: {
      location: { select: { id: true, name: true } },
      requirements: { orderBy: { sortOrder: "asc" } },
      _count: { select: { requirements: true } },
    },
  });
}
