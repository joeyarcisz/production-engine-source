"use client";

import { useState } from "react";
import { PlanCheckoutButton } from "@/components/billing/PlanCheckoutButton";
import site from "@/components/marketing/site.module.css";
import {
  formatPlanPrice,
  PUBLIC_PLANS,
  yearlySavingsCents,
  type BillingInterval,
} from "@/lib/billing/catalog";
import { planCardRows } from "@/lib/billing/plan-card";
import styles from "./pricing.module.css";

const INTERVAL_LABEL: Record<BillingInterval, string> = {
  monthly: "Monthly",
  yearly: "Yearly",
};

export default function PricingClient() {
  const [interval, setInterval] = useState<BillingInterval>("monthly");

  return (
    <>
      <div className={styles.intervals} role="group" aria-label="Billing interval">
        {(["monthly", "yearly"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={interval === value}
            onClick={() => setInterval(value)}
            className={styles.interval}
          >
            {INTERVAL_LABEL[value]}
          </button>
        ))}
      </div>

      <ul className={`${styles.plans} ${PUBLIC_PLANS.length === 1 ? styles.plansSingle : ""}`}>
        {PUBLIC_PLANS.map((plan) => {
          const cents = interval === "monthly" ? plan.monthlyCents : plan.yearlyCents;
          const saving = yearlySavingsCents(plan);
          return (
            <li key={plan.key} className={styles.plan}>
              <h3 className={styles.planName}>{plan.name}</h3>
              <p className={styles.planPrice}>
                <span className={styles.planAmount}>{formatPlanPrice(cents)}</span>
                <span className={styles.planPer}>
                  /{interval === "monthly" ? "month" : "year"}
                </span>
              </p>
              <p className={styles.planDescription}>
                {interval === "yearly" && saving > 0
                  ? `${formatPlanPrice(saving)} less than paying monthly. ${plan.description}`
                  : plan.description}
              </p>
              <dl className={styles.planLimits}>
                {planCardRows(plan).map((row) => (
                  <div key={row.label} className={styles.planLimit}>
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
              <div className={styles.planAction}>
                <PlanCheckoutButton
                  planTierKey={plan.key}
                  interval={interval}
                  label={`Choose ${plan.name}`}
                  className={`${site.button} ${site.buttonSecondary} ${site.buttonBlock}`}
                />
              </div>
            </li>
          );
        })}
      </ul>
      <p className={styles.plansNote}>
        One price for your whole team, however many people are on it. If you cancel, your work
        stays readable.
      </p>
    </>
  );
}
