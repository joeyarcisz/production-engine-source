"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The thank-you page is reached by a client-side router.push, which leaves
 * focus on the now-unmounted submit button. Focusing the confirmation heading
 * on mount moves screen-reader / keyboard focus to the reassurance message so
 * it is announced and the user is not dropped at the top of an empty body.
 */
export default function ConfirmationHeading({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <h1 ref={ref} tabIndex={-1} className={className} style={{ outline: "none" }}>
      {children}
    </h1>
  );
}
