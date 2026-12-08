import CinematographyAIPanel from "@/components/cinematography/CinematographyAIPanel";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = {
  title: "Cinematography AI · Production Engine",
  robots: { index: false, follow: false },
};

export default async function CinematographyAIPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AdminPaperPage width="wide">
      <CinematographyAIPanel projectId={id} />
    </AdminPaperPage>
  );
}
