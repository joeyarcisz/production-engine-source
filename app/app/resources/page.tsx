import { redirect } from "next/navigation";
import { getPageTenant } from "@/lib/app-auth";
import { APP_NAV, firstOpenAppHref } from "@/lib/app-nav";
import { decidePathAccess } from "@/lib/section-permissions";

/**
 * The Resources hub was an index of links to Vendors, Locations and Network.
 * Those are tabs on Contacts now, so the hub had nothing left to say. The URL
 * stays because the operating manual and old bookmarks point at it: it sends
 * the member to the first Contacts tab they can open.
 */
export default async function ResourcesRedirect() {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");

  const authority = { role: page.ctx.role, sections: page.ctx.sections };
  const contacts = APP_NAV.find((item) => item.href === "/app/people");
  const tab = (contacts?.children ?? []).find(
    (child) => decidePathAccess(child.href, authority).allow,
  );
  redirect(tab?.href ?? firstOpenAppHref(authority));
}
