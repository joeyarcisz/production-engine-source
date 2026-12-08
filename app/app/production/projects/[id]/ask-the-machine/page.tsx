import { notFound } from "next/navigation";
import { isProjectFeatureParked } from "@/lib/parked-project-features";
import AskTheMachinePanel from "@/components/cinematography/AskTheMachinePanel";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = {
  title: "Ask the Machine · Production Engine",
  robots: { index: false, follow: false },
};

export default function AskTheMachinePage() {
  if (isProjectFeatureParked("ask-the-machine")) notFound();
  return (
    <AdminPaperPage width="wide">
      <AskTheMachinePanel />
    </AdminPaperPage>
  );
}
