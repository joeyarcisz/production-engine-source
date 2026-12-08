import { redirect } from "next/navigation";
/**
 * Logging a quote happens on the Sourcing queue itself: the create form sits at
 * the top of the list, and when there are no quotes yet the empty state IS that
 * form, opened. The donor puts the same form on its own route; this URL
 * resolves to the queue rather than adding a second place for a quote to be
 * written down.
 */
export default function NewVendorQuoteRoute() {
  redirect("/app/vendors/quotes");
}
