"use client";

import Link from "next/link";
import DialogShell from "@/components/admin/DialogShell";
import CrewFormLinkActions from "@/components/admin/CrewFormLinkActions";
import {
  SourceRow,
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";

/**
 * The Crew roster's twin of AddContactsDialog: one "Add crew" button, one
 * sheet, one row per way a person reaches the roster.
 *
 * The roster used to offer a single route, a full-page form for one person,
 * while the faster ones lived on other pages: the crew form link sat on
 * Contacts, and giving an existing contact the Crew role is only reachable
 * from that person's page. A file import is deliberately absent. It creates
 * people with no role, so nothing it brings in would appear on this list.
 */
export default function AddCrewDialog({
  open,
  onClose,
  crewFormSlug,
}: {
  open: boolean;
  onClose: () => void;
  crewFormSlug: string;
}) {
  return (
    <DialogShell
      open={open}
      onClose={onClose}
      title="Add crew"
      description="Role is the only thing the roster needs. Rates and the rest can wait until the first booking."
      maxWidthClass="max-w-2xl"
    >
      <ul className="-my-1 divide-y divide-card-border">
        <SourceRow
          name="Let crew add themselves"
          detail="Send your crew form. Each person who fills it out is added to this roster with the details they entered."
          action={<CrewFormLinkActions crewFormSlug={crewFormSlug} />}
        />
        <SourceRow
          name="Already in your contacts"
          detail="Open the person in Contacts and use Add role to give them the Crew role."
          action={
            <Link href="/app/people" className={sheetActionClasses}>
              Open Contacts
            </Link>
          }
        />
        <SourceRow
          name="Just one person"
          detail="Type a name and a role. Everything else is optional."
          action={
            <Link href="/app/crew/new" className={sheetPrimaryClasses}>
              Type one in
            </Link>
          }
        />
        <SourceRow
          name="Looking for someone new"
          detail="Search the crew network, ranked by who you have worked with, fit, availability, rate, and rating."
          action={
            <Link href="/app/people/find" className={sheetActionClasses}>
              Find crew
            </Link>
          }
        />
      </ul>
    </DialogShell>
  );
}
