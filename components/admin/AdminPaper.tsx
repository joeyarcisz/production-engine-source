import type { ReactNode } from "react";


type AdminPaperWidth = "narrow" | "standard" | "wide" | "table";

const widthClasses: Record<AdminPaperWidth, string> = {
  narrow: "max-w-3xl",
  standard: "max-w-4xl",
  wide: "max-w-5xl",
  // Comparison surfaces. An eight-column table in a 896px reading measure has
  // to choose between wrapping every title and scrolling sideways inside its
  // own card, and it had been doing both. A table is not prose and does not
  // want a prose measure.
  table: "max-w-[1440px]",
};

function joinClasses(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

/**
 * The paper column every workspace surface renders inside. `.admin-paper`
 * re-points --color-muted, --color-chrome and --color-card-border to the light
 * ink values, so everything inside reads on paper rather than in the dark shell.
 *
 * The title used to be 24px at tracking-widest, which put it within a couple of
 * pixels and one shade of the column headers, the chips and the footer count
 * below it. Nothing on the page was allowed to be loud, so nothing led. It is
 * now set large enough, and tracked tight enough, to be the first thing read.
 */
export function AdminPaperPage({
  children,
  className,
  surfaceClassName,
  width = "standard",
}: {
  children: ReactNode;
  className?: string;
  /** Extra class on the full-bleed paper ground, for surfaces that change the
   *  page texture rather than the content column. */
  surfaceClassName?: string;
  width?: AdminPaperWidth;
}) {
  return (
    <div className={joinClasses("admin-paper", surfaceClassName)}>
      <div
        className={joinClasses(
          "mx-auto min-h-full space-y-5 px-4 py-8 sm:px-6 lg:py-10",
          widthClasses[width],
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

export function AdminPaperHeader({
  title,
  meta,
  summary,
  action,
}: {
  title: string;
  meta?: ReactNode;
  summary?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-[#221d18] pb-4">
      <div className="min-w-0">
        <h1 className="font-[family-name:var(--font-heading)] text-[2.375rem] font-bold uppercase leading-[0.95] tracking-[0.02em] text-[#1b1712]">
          {title}
        </h1>
        {summary ? (
          <p className="mt-1.5 max-w-3xl text-[0.8125rem] leading-relaxed text-[#6b6156]">
            {summary}
          </p>
        ) : null}
      </div>
      {meta || action ? (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-3">
          {meta ? (
            <span className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
              {meta}
            </span>
          ) : null}
          {action}
        </div>
      ) : null}
    </header>
  );
}

export function AdminPaperSection({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={joinClasses(
        "mx-auto max-w-3xl border-t border-card-border pt-4",
        className,
      )}
    >
      {children}
    </section>
  );
}
