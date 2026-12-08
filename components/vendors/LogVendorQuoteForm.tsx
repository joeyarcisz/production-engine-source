"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MONEY_INPUT_PROPS } from "@/lib/money-input";
import { dollarsToCents, MoneyError } from "@/lib/money";
import {
  CreatePanel,
  FormError,
  FIELD_CONTROL,
  FIELD_LABEL,
  PRIMARY_BUTTON,
  dateInputToIso,
} from "@/components/vendors/CreatePanel";

export type VendorOption = { id: string; name: string };
export type ProjectOption = { id: string; name: string };

/**
 * The producer-facing create path for POST /api/vendor-quotes, which had no
 * UI caller at all before this component existed.
 *
 * A quote is one price for one scope, so the form writes a single line item.
 * The dollar field is quantized to whole cents once, here, and sent as
 * `unitRateCents` with `quantity: 1`; the server's `computeQuote` then does
 * `Math.round(1 * unitRateCents)`, so no second rounding can move the money.
 *
 * `VendorQuoteFields` is the form on its own, so the two hosts can share it:
 * the empty-state panel (`LogVendorQuoteForm`, below) and the one add sheet on
 * the Quotes list (`AddQuoteButton`). `onDone` runs after a save lands, so each
 * host closes its own container. The fetch and the money contract live here,
 * where tests/platform/vendor-chain-first-run.test.ts scans for them.
 */
export function VendorQuoteFields({
  vendors,
  projects,
  defaultProjectId,
  defaultVendorId,
  onDone,
}: {
  vendors: VendorOption[];
  projects: ProjectOption[];
  /** Set when Sourcing is opened for one project, so the quote lands on it. */
  defaultProjectId?: string;
  /** Set when Sourcing is opened for one vendor, so the quote lands on it. */
  defaultVendorId?: string;
  /** Runs once a quote saves, so the host can close its panel or sheet. */
  onDone: () => void;
}) {
  const router = useRouter();
  const [vendorId, setVendorId] = useState(
    defaultVendorId && vendors.some((vendor) => vendor.id === defaultVendorId)
      ? defaultVendorId
      : (vendors[0]?.id ?? ""),
  );
  const [projectId, setProjectId] = useState(defaultProjectId ?? "");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [status, setStatus] = useState<"open" | "draft">("open");
  const [expiresAt, setExpiresAt] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    let unitRateCents: number;
    try {
      unitRateCents = dollarsToCents(amount);
    } catch (parseError) {
      setError(
        parseError instanceof MoneyError
          ? "Enter the quoted price as a dollar amount, for example 4200 or 4200.50."
          : "Enter the quoted price as a dollar amount.",
      );
      return;
    }
    if (unitRateCents < 0) {
      setError("A quoted price cannot be negative.");
      return;
    }

    setSaving(true);
    const response = await fetch("/api/vendor-quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        vendorId,
        projectId: projectId || null,
        status,
        notes: description,
        expiresAt: expiresAt ? dateInputToIso(expiresAt) : null,
        lineItems: [{ description, quantity: 1, unitRateCents }],
      }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(body.error ?? "The quote was not saved. Nothing was recorded.");
      setSaving(false);
      return;
    }
    setSaving(false);
    setDescription("");
    setAmount("");
    setExpiresAt("");
    onDone();
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block">
          <span className={FIELD_LABEL}>Vendor</span>
          <select
            required
            value={vendorId}
            onChange={(event) => setVendorId(event.target.value)}
            className={FIELD_CONTROL}
          >
            {vendors.map((vendor) => (
              <option key={vendor.id} value={vendor.id}>
                {vendor.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={FIELD_LABEL}>Project (optional)</span>
          <select
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
            className={FIELD_CONTROL}
          >
            <option value="">Not tied to a project yet</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="block">
        <span className={FIELD_LABEL}>What the quote covers</span>
        <input
          type="text"
          required
          maxLength={500}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="2-ton grip truck, 3 days, driver included"
          className={FIELD_CONTROL}
        />
      </label>

      <div className="grid gap-4 md:grid-cols-3">
        <label className="block">
          <span className={FIELD_LABEL}>Quoted price ($)</span>
          <input
            {...MONEY_INPUT_PROPS}
            min="0"
            required
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className={FIELD_CONTROL}
          />
        </label>
        <label className="block">
          <span className={FIELD_LABEL}>Where it stands</span>
          <select
            value={status}
            onChange={(event) =>
              setStatus(event.target.value as "open" | "draft")
            }
            className={FIELD_CONTROL}
          >
            <option value="open">Received from the vendor</option>
            <option value="draft">Draft, scope not settled</option>
          </select>
        </label>
        <label className="block">
          <span className={FIELD_LABEL}>Price good until (optional)</span>
          <input
            type="date"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.target.value)}
            className={FIELD_CONTROL}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
          {saving ? "Saving quote..." : "Save quote"}
        </button>
        <p className="text-xs leading-relaxed text-muted">
          Tie the quote to a project if you want to convert it into a booking
          later.
        </p>
      </div>
      <FormError message={error} />
    </form>
  );
}

/**
 * The empty-state / zero-record create path for a vendor quote: a "Log a quote"
 * trigger that opens the form in place, reachable before the list has any rows.
 *
 * The populated list adds quotes through the one "Add a quote" button in the
 * header (components/vendors/AddQuoteButton.tsx). Both render the same
 * VendorQuoteFields, so there is one form and one POST, in two hosts.
 */
export default function LogVendorQuoteForm({
  vendors,
  projects,
  defaultProjectId,
  defaultVendorId,
  defaultOpen = false,
}: {
  vendors: VendorOption[];
  projects: ProjectOption[];
  /** Set when Sourcing is opened for one project, so the quote lands on it. */
  defaultProjectId?: string;
  /** Set when Sourcing is opened for one vendor, so the quote lands on it. */
  defaultVendorId?: string;
  defaultOpen?: boolean;
}) {
  return (
    <CreatePanel
      trigger="Log a quote"
      title="Log a vendor quote"
      hint="Record a price a vendor gave you. Nothing is sent to the vendor and no money is committed."
      defaultOpen={defaultOpen}
    >
      {(close) => (
        <VendorQuoteFields
          vendors={vendors}
          projects={projects}
          defaultProjectId={defaultProjectId}
          defaultVendorId={defaultVendorId}
          onDone={close}
        />
      )}
    </CreatePanel>
  );
}
