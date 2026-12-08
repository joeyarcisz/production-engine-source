export default async function ArchiveReadinessPanel({
  projectId,
}: {
  projectId: string;
}) {
  return (
    <section className="mb-10 border border-card-border rounded-md p-5 bg-card">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
        <div>
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
            Ready to close and archive
          </h2>
          <p className="text-xs text-muted mt-1 max-w-lg">
            Closing a project sets its phase to closed and archives it from
            active lists. All data is preserved and can be restored.
          </p>
        </div>
        <span className="border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-muted">
          Readiness review deferred
        </span>
      </div>

      <p className="text-xs text-muted">Project {projectId.slice(0, 8)} can still be reviewed through billing readiness, closeouts, archive locations, and the wrap packet.</p>
    </section>
  );
}
