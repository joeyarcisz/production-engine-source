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
import type {
  ProjectOption,
  VendorOption,
} from "@/components/vendors/LogVendorQuoteForm";

/**
 * The producer-facing create path for POST /api/vendor-commitments, which had
 * no UI caller at all before this component existed.
 *
 * A commitment can also arrive downstream, from POST
 * /api/vendor-quotes/[id]/convert. Both are real: a producer books plenty of
 * vendors without ever logging a quote, so the direct path has to exist too.
 *
 * The rate is quantized to whole cents once, here, before it leaves the
 * browser. The server stores exactly what it receives.
 */
export default function BookVendorForm({
  vendors,
  projects,
  defaultOpen = false,
}: {
  vendors: VendorOption[];
  projects: ProjectOption[];
  defaultOpen?: boolean;
}) {
  const router = useRouter();
  const [vendorId, setVendorId] = useState(vendors[0]?.id ?? "");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<"booked" | "proposed">("booked");
  const [rate, setRate] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent, close: () => void) {
    event.preventDefault();
    setError(null);

    let rateCents: number | null = null;
    if (rate.trim() !== "") {
      try {
        rateCents = dollarsToCents(rate);
      } catch (parseError) {
        setError(
          parseError instanceof MoneyError
            ? "Enter the agreed rate as a dollar amount, for example 4200 or 4200.50."
            : "Enter the agreed rate as a dollar amount.",
        );
        return;
      }
      if (rateCents < 0) {
        setError("An agreed rate cannot be negative.");
        return;
      }
    }
    if (startDate && endDate && endDate < startDate) {
      setError("The end date is before the start date.");
      return;
    }

    setSaving(true);
    const response = await fetch("/api/vendor-commitments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        vendorId,
        projectId,
        description,
        status,
        rateCents,
        startDate: startDate ? dateInputToIso(startDate) : null,
        endDate: endDate ? dateInputToIso(endDate) : null,
      }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(
        body.error ?? "The booking was not saved. Nothing was recorded.",
      );
      setSaving(false);
      return;
    }
    setSaving(false);
    setDescription("");
    setStatus("booked");
    setRate("");
    setStartDate("");
    setEndDate("");
    close();
    router.refresh();
  }

  return (
    <CreatePanel
      trigger="Book a vendor"
      title="Book a vendor to a project"
      hint="Records what the vendor is doing, for how much, and on which days. This is the record a purchase order authorizes."
      defaultOpen={defaultOpen}
    >
      {(close) => (
        <form onSubmit={(event) => submit(event, close)} className="space-y-4">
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
              <span className={FIELD_LABEL}>Project</span>
              <select
                required
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
                className={FIELD_CONTROL}
              >
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className={FIELD_LABEL}>Has the vendor confirmed?</span>
            <select
              value={status}
              onChange={(event) =>
                setStatus(event.target.value as "booked" | "proposed")
              }
              className={FIELD_CONTROL}
            >
              <option value="booked">Booked, the vendor confirmed</option>
              <option value="proposed">
                Proposed, offered but not confirmed
              </option>
            </select>
            <span className="mt-1 block text-xs text-muted">
              A proposal is not counted against the project&rsquo;s committed
              spend until you mark it booked.
            </span>
          </label>

          <label className="block">
            <span className={FIELD_LABEL}>What you booked them for</span>
            <input
              type="text"
              required
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="2-ton grip truck, 3 days, driver included"
              className={FIELD_CONTROL}
            />
          </label>

          <div className="grid gap-4 md:grid-cols-3">
            <label className="block">
              <span className={FIELD_LABEL}>Agreed rate ($, optional)</span>
              <input
                {...MONEY_INPUT_PROPS}
                min="0"
                value={rate}
                onChange={(event) => setRate(event.target.value)}
                className={FIELD_CONTROL}
              />
            </label>
            <label className="block">
              <span className={FIELD_LABEL}>Starts (optional)</span>
              <input
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
                className={FIELD_CONTROL}
              />
            </label>
            <label className="block">
              <span className={FIELD_LABEL}>Ends (optional)</span>
              <input
                type="date"
                value={endDate}
                onChange={(event) => setEndDate(event.target.value)}
                className={FIELD_CONTROL}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
              {saving ? "Saving booking..." : "Save booking"}
            </button>
            <p className="text-xs leading-relaxed text-muted">
              The rate lands on the project as committed cost. Leave it blank if
              the number is still open.
            </p>
          </div>
          <FormError message={error} />
        </form>
      )}
    </CreatePanel>
  );
}
