import {
  getProductionTemplatePage,
  libraryTemplateFor,
  productionTemplatePages,
  templateCanonical,
} from "@/lib/production-templates";
import { buildTemplateWorkbook } from "@/lib/production-templates/workbook";

export const dynamic = "force-static";
export const runtime = "nodejs";
export const dynamicParams = false;

export function generateStaticParams() {
  return productionTemplatePages.map((page) => ({ slug: page.slug }));
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const page = getProductionTemplatePage(slug);
  if (!page) return new Response("Not found", { status: 404 });

  // The file's own heading is the document's name ("Call Sheet"), not the
  // page headline, because it prints at the top of the finished document.
  const template = libraryTemplateFor(page);
  const buffer = await buildTemplateWorkbook(template, {
    sheetName: page.sheetName,
    title: template.name,
    pageUrl: templateCanonical(page.slug),
  });

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${page.slug}.xlsx"`,
      "X-Robots-Tag": "noindex",
    },
  });
}
