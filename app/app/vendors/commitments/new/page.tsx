import { redirect } from "next/navigation";
/**
 * Booking a vendor happens on the Commitments queue itself: the form sits at
 * the top of the list, and the empty state opens it with an UpstreamNotice when
 * there is no vendor to book yet. The donor puts the same form on its own
 * route; this URL resolves to the queue rather than adding a second place for a
 * booking to be made.
 */
export default function NewVendorCommitmentRoute() {
  redirect("/app/vendors/commitments");
}
