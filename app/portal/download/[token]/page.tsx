import { notFound } from "next/navigation";
import { resolveDownloadableFileToken } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { BrandMark } from "@/components/shared/BrandMark";

export default async function DownloadPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const file = await resolveDownloadableFileToken(token);

  if (!file) notFound();

  const validStatuses = ["APPROVED", "DELIVERED"];
  if (!validStatuses.includes(file.deliverable.status)) notFound();

  const brand = await withTenant(
    { tenantId: file.deliverable.project.tenantId },
    () => getWorkspaceBrand(),
  );

  function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }

  return (
    <div className="min-h-screen bg-black flex items-center justify-center px-4">
      <div className="max-w-md w-full">
        <div className="flex justify-center mb-8">
          <BrandMark
            companyName={brand?.companyName ?? "Client Portal"}
            logoUrl={brand?.logoUrl}
            accentColor={brand?.accentColor}
            size={24}
          />
        </div>

        <div className="bg-[#111] border border-[#1a1a1a] rounded-lg p-6 text-center">
          <div className="text-[10px] uppercase tracking-[0.12em] text-[#44cc88] mb-2 font-[family-name:var(--font-heading)]">
            Ready for Download
          </div>
          <h1 className="text-lg font-bold text-white font-[family-name:var(--font-heading)] mb-1">
            {file.deliverable.title}
          </h1>
          <p className="text-xs text-[#707070] mb-1">{file.deliverable.project.name}</p>
          <p className="text-xs text-[#707070] mb-6">{file.formatLabel} &middot; {formatFileSize(file.fileSize)}</p>

          <a
            // SEC P2-11: route through the auth-gated proxy instead of
            // the raw blobUrl. The proxy re-checks session + project
            // access + deliverable status on every fetch, so a leaked
            // link cannot escape the auth perimeter.
            href={`/api/portal/download/${token}/file`}
            className="inline-block bg-[#44cc88] text-black text-[11px] uppercase tracking-widest font-bold px-6 py-3 rounded hover:bg-[#55dd99] transition-colors font-[family-name:var(--font-heading)]"
          >
            Download File
          </a>

          <p className="text-[10px] text-[#333] mt-4">{file.fileName}</p>
        </div>
      </div>
    </div>
  );
}
