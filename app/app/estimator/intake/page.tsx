import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { IntakeClient } from "./IntakeClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Price a Brief · Production Engine" };

// Auth is owned by the middleware and the server seam (lib/app-auth), so this
// page renders the client straight away (same pattern as ../page.tsx).
export default function IntakePage() {
  return (
    <AdminPaperPage width="standard">
      <IntakeClient />
    </AdminPaperPage>
  );
}
