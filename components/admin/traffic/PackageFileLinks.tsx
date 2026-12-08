/**
 * The spec and the delivery file on a traffic package, as things you can open.
 *
 * A package carries three fields a producer fills in by hand: `specUrl` (what
 * the destination requires), `fileName` and `fileUrl` (what actually went
 * out). None of them was rendered anywhere. They existed only as inputs inside
 * the package's edit form, so reaching a delivery file meant opening Edit and
 * copying a URL out of a text box, and the deliverable page a producer works
 * from on delivery day showed nothing at all. Localizations on that same page
 * have always linked their file; packages did not.
 *
 * Shared by the package detail page and the deliverable's version list so the
 * two cannot drift apart.
 */

function fileLabel(fileName: string | null): string {
  if (!fileName?.trim()) return "Delivery file";
  const trimmed = fileName.trim();
  // Long enough to identify a delivery master, short enough not to wrap a row.
  return trimmed.length > 40 ? `${trimmed.slice(0, 39)}…` : trimmed;
}

export default function PackageFileLinks({
  specUrl,
  fileName,
  fileUrl,
  className = "",
}: {
  specUrl: string | null;
  fileName: string | null;
  fileUrl: string | null;
  className?: string;
}) {
  const hasName = Boolean(fileName?.trim());
  if (!specUrl && !fileUrl && !hasName) return null;

  const linkClass =
    "text-[10px] uppercase tracking-widest text-muted hover:text-steel";

  return (
    <div className={`flex flex-wrap items-center gap-3 ${className}`}>
      {specUrl ? (
        <a
          href={specUrl}
          className={linkClass}
          target="_blank"
          rel="noopener noreferrer"
        >
          Spec
        </a>
      ) : null}
      {fileUrl ? (
        <a
          href={fileUrl}
          className={`${linkClass} max-w-[16rem] truncate`}
          target="_blank"
          rel="noopener noreferrer"
          title={fileName?.trim() || fileUrl}
        >
          {fileLabel(fileName)}
        </a>
      ) : hasName ? (
        // A name with no URL is still what the producer typed. Saying so beats
        // dropping it, and names the fix: the package needs its file URL.
        <span
          className="text-[10px] uppercase tracking-widest text-muted"
          title="No file URL on this package yet"
        >
          {fileLabel(fileName)} (no link)
        </span>
      ) : null}
    </div>
  );
}
