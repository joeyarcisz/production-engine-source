"use client";

import { copyText } from "@/lib/clipboard";
import {
  useCallback,
  useState,
  type AnchorHTMLAttributes,
  type ReactNode,
} from "react";

function isLocalPath(value: string) {
  return value.startsWith("/Users/") || value.startsWith("/Volumes/");
}

export function isLocalResourceHref(href: string | null | undefined) {
  if (!href) return false;
  return href.startsWith("file://") || isLocalPath(href);
}

export function localPathFromHref(href: string) {
  if (isLocalPath(href)) return href;
  if (!href.startsWith("file://")) return null;
  try {
    const url = new URL(href);
    return decodeURIComponent(url.pathname);
  } catch {
    return href.replace(/^file:\/\//, "");
  }
}

async function copyLocalPath(path: string) {
  if (await copyText(path)) {
    window.alert(`Could not open this local file directly. The path was copied:\n\n${path}`);
  } else {
    window.alert(`Could not open this local file directly. Open this path on the Mac:\n\n${path}`);
  }
}

export async function openLocalResourceWithFallback(href: string) {
  const localPath = localPathFromHref(href);
  if (!localPath) return;

  // CLONE-NOTE (System module): the donor's desktop-only reveal-in-Finder
  // endpoint is not valid in the hosted twin. Preserve the useful fallback.
  await copyLocalPath(localPath);
}

interface LocalResourceLinkProps {
  href: string | null | undefined;
  children?: ReactNode;
  className?: string;
  target?: AnchorHTMLAttributes<HTMLAnchorElement>["target"];
  rel?: string;
}

export default function LocalResourceLink({
  href,
  children = "Open",
  className,
  target = "_blank",
  rel,
}: LocalResourceLinkProps) {
  const [opening, setOpening] = useState(false);

  const handleLocalOpen = useCallback(async () => {
    if (!href || opening) return;
    setOpening(true);
    try {
      await openLocalResourceWithFallback(href);
    } finally {
      setOpening(false);
    }
  }, [href, opening]);

  if (!href) return <span className="text-muted">No link</span>;

  if (!isLocalResourceHref(href)) {
    const anchorRel = target === "_blank" ? rel ?? "noopener noreferrer" : rel;

    return (
      <a href={href} target={target} rel={anchorRel} className={className}>
        {children}
      </a>
    );
  }

  return (
    <button type="button" onClick={handleLocalOpen} disabled={opening} className={className}>
      {opening ? "Opening..." : children}
    </button>
  );
}
