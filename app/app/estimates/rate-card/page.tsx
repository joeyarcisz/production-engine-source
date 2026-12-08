import RateCardManager from "@/components/rate-cards/RateCardManager";

export const metadata = { title: "Estimator rates · Production Engine" };

// Authority is owned by the central seams: app/app/layout.tsx gates the page
// against the "estimates" section (lib/section-permissions.ts classifies
// /app/estimates), and every write goes through /api/rate-cards, which passes
// the same gate inside withTenantRoute.
export default function RateCardPage() {
  return <RateCardManager />;
}
