import { AdminPaperPage } from "@/components/admin/AdminPaper";
import ProductionDocumentLibrary from "@/components/documents/ProductionDocumentLibrary";

export default async function TemplatesPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const params = searchParams ? await searchParams : {};
  const projectId = typeof params.projectId === "string" ? params.projectId : undefined;
  return <AdminPaperPage width="wide"><ProductionDocumentLibrary projectId={projectId} /></AdminPaperPage>;
}
