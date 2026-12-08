"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import site from "@/components/marketing/site.module.css";
import styles from "./pricing.module.css";

/**
 * Where Stripe Checkout's cancel link lands (cancel_url in
 * lib/billing/checkout.ts). Only a workspace owner can open checkout, so
 * whoever reads this already has a workspace, and without a word here the
 * page they land on pitches signing up again. Read on the client so /pricing
 * stays a static page.
 */
export default function CheckoutCanceledNotice() {
  const searchParams = useSearchParams();
  if (searchParams.get("billing") !== "canceled") return null;
  return (
    <div className={site.container}>
      <div role="status" className={styles.canceled}>
        <p className={site.formHeading}>Checkout closed before payment</p>
        <p className={site.formText}>Nothing was charged, and your workspace is as you left it.</p>
        <div className={styles.canceledActions}>
          <Link href="/app" className={site.textLink}>
            Back to your workspace{" "}
            <span className={site.arrow} aria-hidden>
              →
            </span>
          </Link>
          <a href="#plans-title" className={site.inlineLink}>
            Compare plans
          </a>
        </div>
      </div>
    </div>
  );
}
