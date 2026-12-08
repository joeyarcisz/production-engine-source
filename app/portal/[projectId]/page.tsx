import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import PortalProjectClient from "./PortalProjectClient";
import { resolvePortalBrand } from "@/lib/portal-brand";
import { brandPageMetadata } from "@/lib/tenant-branding";

export async function generateMetadata() {
  const brand = await resolvePortalBrand();
  if (!brand) return { title: "Client Portal", robots: "noindex, nofollow" };
  return { ...brandPageMetadata(brand, "Client Portal"), robots: "noindex, nofollow" };
}

export default async function PortalProjectPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const cookieStore = await cookies();
  const token = cookieStore.get("pe_client_token")?.value;

  if (!token) redirect("/portal/login");

  const brand = (await resolvePortalBrand()) ?? {
    companyName: "Client Portal",
    legalName: null,
    logoUrl: null,
    accentColor: null,
    email: null,
    showPoweredByOnPublicPages: true,
  };

  return <PortalProjectClient projectId={projectId} brand={brand} />;
}
