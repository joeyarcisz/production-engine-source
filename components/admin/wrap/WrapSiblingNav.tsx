import Link from "next/link";

import { WRAP_SUBNAV, type WrapSubnavKey } from "@/lib/app-subnav";

/**
 * The five wrap queues plus the hub, drawn from lib/app-subnav.ts so the
 * guidance gate can see them. See the note in CockpitSubnav.tsx: a sub-nav tab
 * is a menu destination, and until the registry existed none of these five had
 * a written page of its own.
 *
 * The hub link is dropped when the reader is already on the hub, which is the
 * behaviour this component always had.
 */
export default function WrapSiblingNav({ current }: { current: WrapSubnavKey }) {
  return (
    <nav
      className="flex gap-3 text-xs uppercase tracking-widest flex-wrap"
      aria-label={WRAP_SUBNAV.ariaLabel}
    >
      {WRAP_SUBNAV.destinations.map((link) => {
        if (link.key === WRAP_SUBNAV.id && current === WRAP_SUBNAV.id) return null;
        return link.key === current ? (
          <span
            key={link.key}
            aria-current="page"
            className="text-steel border-b border-steel"
          >
            {link.label}
          </span>
        ) : (
          <Link
            key={link.key}
            href={link.href}
            className="text-muted hover:text-steel"
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
