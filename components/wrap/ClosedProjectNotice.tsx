import ClosedProjectBanner from "./ClosedProjectBanner";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

interface Props {
  projectId: string;
  closedAt: Date | null;
  /** What the producer came here to do, e.g. "add a call sheet". */
  action: string;
}

/**
 * Stands in for a create form on a closed project.
 *
 * The project shell does not 404 a closed project, which is what lets the wrap
 * pages survive their own terminal action. The side effect is that the create
 * forms under the shell become reachable too, and adding a shoot day or a call
 * sheet to a job that has been closed and archived is not a thing a producer
 * means to do. The form is replaced by the state and the way out.
 */
export default function ClosedProjectNotice({
  projectId,
  closedAt,
  action,
}: Props) {
  return (
    <AdminPaperPage width="standard">
      <ClosedProjectBanner
        projectId={projectId}
        closedAt={closedAt ? closedAt.toISOString() : null}
      />
      <p className="text-sm text-chrome">
        This project is closed, so you cannot {action}. Reopen it first.
      </p>
    </AdminPaperPage>
  );
}
