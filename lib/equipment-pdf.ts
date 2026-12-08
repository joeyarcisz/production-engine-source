import { prisma } from "@/lib/prisma";

function escapePdf(value: string) {
  return value.replace(/([\\()])/g, "\\$1").replace(/[^\x20-\x7e]/g, "?");
}

function textPdf(lines: string[]): Uint8Array {
  const content = [
    "BT",
    "/F1 11 Tf",
    "48 744 Td",
    ...lines
      .flatMap((line, index) => [
        index ? "0 -16 Td" : "",
        `(${escapePdf(line)}) Tj`,
      ])
      .filter(Boolean),
    "ET",
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n `)
    .join(
      "\n",
    )}\ntrailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

export async function generateEquipmentPDF(id: string) {
  const [project, config] = await Promise.all([
    prisma.project.findFirst({
      where: { id },
      select: {
        id: true,
        name: true,
        projectEquipments: {
          orderBy: [{ category: "asc" }, { name: "asc" }],
        },
      },
    }),
    prisma.tenantConfig.findFirst({ select: { companyName: true } }),
  ]);
  if (!project) return null;
  const company = config?.companyName?.trim() || "Production Engine Workspace";
  const lines = [
    company,
    "EQUIPMENT MANIFEST",
    project.name,
    "",
    ...project.projectEquipments.map(
      (item) =>
        `${item.category || "Uncategorized"}: ${item.name} x${item.quantity}  ${item.dailyRateCents == null ? "" : `$${(item.dailyRateCents / 100).toFixed(2)}/day`}`,
    ),
    "",
    `Daily total: $${(project.projectEquipments.reduce((sum, item) => sum + (item.dailyRateCents ?? 0) * item.quantity, 0) / 100).toFixed(2)}`,
  ];
  return {
    buffer: textPdf(lines),
    filename: `equipment-${project.id.slice(0, 8)}.pdf`,
  };
}
