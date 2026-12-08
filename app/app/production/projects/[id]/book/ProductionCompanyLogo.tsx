/**
 * Your production company's logo on the Production Book.
 *
 * The book already carried the CLIENT's logo (ProductionBookLogoManager), but
 * the other half of every printed page, the company making the job, had no
 * place here at all: it lives on the workspace (TenantConfig.logoUrl, read
 * through getWorkspaceBrand) and prints beside the client's on call sheets
 * and exports (components/shared/PrintDocShell.tsx). So a producer reading
 * the book never learned that a logo of their own goes on it.
 *
 * It is one logo for the whole workspace, not per project, so this strip
 * shows it and sends the producer to Workspace settings to add or change it,
 * rather than uploading here and quietly rebranding every other project.
 */
import Link from "next/link";

export const WORKSPACE_SETTINGS_HREF = "/app/system/workspace";

export default function ProductionCompanyLogo({
  companyName,
  logoUrl,
}: {
  companyName: string;
  logoUrl: string | null;
}) {
  return (
    <section
      aria-label="Production company logo"
      className="grid grid-cols-1 items-start gap-5 border-b border-card-border py-7 lg:grid-cols-[7rem_1fr_minmax(16rem,22rem)]"
    >
      <div className="flex h-16 w-28 items-center justify-center overflow-hidden border border-card-border bg-black/60">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logoUrl}
            alt={`${companyName} logo`}
            className="max-h-full max-w-full object-contain p-2"
          />
        ) : (
          <span className="px-2 text-center font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-[0.2em] text-muted">
            Your Logo
          </span>
        )}
      </div>
      <div>
        <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.22em] text-muted">
          Production Company Logo
        </p>
        <p className="mt-1 text-[13px] text-steel">{companyName}</p>
        <p className="mt-1 text-[12px] text-muted">
          {logoUrl
            ? "Prints beside the client's logo on call sheets and production book exports, on every project."
            : "Add your company's logo once and it prints beside the client's on call sheets and production book exports, on every project."}
        </p>
      </div>
      <Link
        href={WORKSPACE_SETTINGS_HREF}
        className="inline-flex min-h-11 items-center justify-center border border-card-border px-4 py-3 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.22em] text-steel transition-colors hover:border-steel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-steel"
      >
        {logoUrl ? "Change in Workspace settings" : "Add your logo in Workspace settings"}
      </Link>
    </section>
  );
}
