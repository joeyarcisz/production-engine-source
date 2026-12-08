import Link from "next/link";

/**
 * The empty state a producer reads on their first day.
 *
 * A brand-new workspace IS empty states. Nearly every screen a new tenant opens
 * has no rows in it, and the product's answer was "None yet." on about ninety
 * surfaces: true, and useless. Most of these tables are filled from SOMEWHERE
 * ELSE in the product, and nothing said where, so a producer looking at an empty
 * cross-project roll-up had no way to learn that the row is created on a project
 * and lands here afterwards.
 *
 * `title` says WHAT is absent. `detail` says what belongs here and WHERE IT COMES
 * FROM. Both are REQUIRED, copied deliberately from EmptySection in
 * components/admin/finance/FinancialOS.tsx: a state that can collapse to a bare
 * heading is the defect, and a required prop is what stops it being written
 * again. There is no `detail?:`, and adding one would undo the whole change.
 *
 * `action` is for a real destination reachable FROM THIS SCREEN. When the row is
 * created elsewhere, name that place in `detail` instead of inventing a button:
 * a link to a screen that cannot create the missing thing is worse than no link.
 *
 * DESIGN
 * This renders in normal document flow, inside the page's own measure, in the
 * page's own palette. It has no card, no border, no icon, no illustration, and
 * no dropzone box. That family of centred empty state is generic SaaS decoration
 * and it is banned here. The type scale matches EmptySection (`text-sm` steel
 * over `text-xs` muted) so it reads as one more paragraph of the page it is on,
 * on the dark shell and inside `.admin-paper` alike, since both re-point
 * --color-steel and --color-muted and this component only ever names the tokens.
 */
export function EmptyState({
  title,
  detail,
  action,
  secondary,
}: {
  title: string;
  detail: string;
  action?: { label: string; href: string };
  secondary?: { label: string; href: string };
}) {
  return (
    <div className="max-w-2xl">
      <p className="text-sm text-steel">{title}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">{detail}</p>
      {action || secondary ? (
        <p className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
          {action ? (
            <Link
              href={action.href}
              className="inline-block py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel hover:underline"
            >
              {action.label}
            </Link>
          ) : null}
          {secondary ? (
            <Link
              href={secondary.href}
              className="inline-block py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted hover:underline"
            >
              {secondary.label}
            </Link>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

export default EmptyState;
