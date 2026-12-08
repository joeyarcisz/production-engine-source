"use client";

import { useState, useRef, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiMessageError, readApiError, displayErrorMessage } from "@/lib/safe-error";
import FileUpload from "@/components/admin/FileUpload";
import type { ShotEntry } from "@/lib/production-types";
import {
  SHOT_SIZES,
  SHOT_MOVEMENTS,
  SHOT_ANGLES,
  SHOT_FRAME_RATES,
} from "@/lib/production-types";
import {
  emptyShot,
  getNextShotNumber,
  inputClasses,
  labelClasses,
  selectClasses,
} from "../shot-form-shared";

/**
 * Add and edit a shot. This was an overlay on the shot list page until phase
 * M2; it now serves two routes, shots/new and shots/[shotId], so the producer
 * reaches it by navigation and the back button returns them to the list.
 */
export default function ShotForm({
  shotListId,
  backHref,
  shot,
  lastShotNumber,
}: {
  shotListId: string;
  backHref: string;
  shot?: ShotEntry;
  lastShotNumber?: string | null;
}) {
  const router = useRouter();
  const isEdit = !!shot;

  // Compute initial shot number for add mode
  const initialShotNumber = !isEdit && lastShotNumber
    ? getNextShotNumber(lastShotNumber)
    : !isEdit
    ? "1"
    : shot!.shotNumber;

  const [form, setForm] = useState(
    shot
      ? {
          shotNumber: shot.shotNumber,
          size: shot.size || "",
          movement: shot.movement || "",
          angle: shot.angle || "",
          lens: shot.lens || "",
          frameRate: shot.frameRate || "",
          equipment: shot.equipment || "",
          lighting: shot.lighting || "",
          description: shot.description,
          notes: shot.notes || "",
        }
      : {
          ...emptyShot(),
          shotNumber: initialShotNumber,
        }
  );
  const [imageUrl, setImageUrl] = useState(shot?.imageUrl || "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  // Track the most recently saved shot number to compute the next increment
  const lastSavedShotNumberRef = useRef<string>(initialShotNumber);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);

  function updateField(field: string, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function submitShot(): Promise<{ shotNumber: string }> {
    setError("");
    setSuccessMessage("");
    if (!form.shotNumber.trim() || !form.description.trim()) {
      throw new ApiMessageError("Enter a shot number and a description before saving.");
    }
    setSubmitting(true);

    const data = {
      shotNumber: form.shotNumber.trim(),
      size: form.size || null,
      movement: form.movement || null,
      angle: form.angle || null,
      lens: form.lens.trim() || null,
      frameRate: form.frameRate || null,
      equipment: form.equipment.trim() || null,
      lighting: form.lighting.trim() || null,
      description: form.description.trim(),
      notes: form.notes.trim() || null,
      imageUrl: imageUrl || null,
    };

    const url = isEdit
      ? `/api/production/shotlists/${shotListId}/shots/${shot!.id}`
      : `/api/production/shotlists/${shotListId}/shots`;

    const res = await fetch(url, {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    if (!res.ok) {
      throw new ApiMessageError(await readApiError(res, "The shot could not be saved. Try again."));
    }

    const saved = await res.json();
    return { shotNumber: saved.shotNumber };
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    try {
      await submitShot();
      router.push(backHref);
      router.refresh();
    } catch (err) {
      setError(displayErrorMessage(err, "The shot could not be saved. Try again."));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveAndAddAnother(e: React.MouseEvent) {
    e.preventDefault();
    if (submitting) return;
    if (!form.description.trim() || !form.shotNumber.trim()) {
      setSuccessMessage("");
      setError("Shot number and description are required.");
      return;
    }
    try {
      const saved = await submitShot();

      // Remember the saved shot number to compute next
      lastSavedShotNumberRef.current = saved.shotNumber;
      const nextNum = getNextShotNumber(saved.shotNumber);

      // Reset form: keep lens, frameRate, equipment; clear the rest
      setForm((prev) => ({
        shotNumber: nextNum,
        size: "",
        movement: "",
        angle: "",
        lens: prev.lens,
        frameRate: prev.frameRate,
        equipment: prev.equipment,
        lighting: "",
        description: "",
        notes: "",
      }));
      setImageUrl("");

      setError("");
      setSuccessMessage(`Shot ${saved.shotNumber} saved. Add the next shot, or return to the shot list.`);

      // The shot list this page returns to is now stale in the router cache.
      router.refresh();

      // Focus description field
      setTimeout(() => descriptionRef.current?.focus(), 50);
    } catch (err) {
      setError(displayErrorMessage(err, "The shot could not be saved. Try again."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          {isEdit ? "Edit Shot" : "Add Shot"}
        </h2>
      </div>

      <div className="dashboard-card-body">
        <p id="shot-form-guide" className="text-sm text-muted leading-relaxed mb-5">
          {isEdit
            ? "Update this shot, then save to return to the shot list. A shot number and a description are required. Camera details are optional."
            : "Start with a shot number and a description of what needs to be captured. Camera details are optional. Save and return to review the list, or use Save & Add Another to keep entering coverage."}
        </p>
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="max-w-xs">
            <label htmlFor="shotNumber" className={labelClasses}>
              Shot Number <span className="text-steel">*</span>
            </label>
            <input
              id="shotNumber"
              type="text"
              value={form.shotNumber}
              onChange={(e) => updateField("shotNumber", e.target.value)}
              className={inputClasses}
              placeholder="e.g. 1A"
              aria-describedby="shot-form-guide"
              required
            />
          </div>

          {/* Description */}
          <div>
            <label htmlFor="description" className={labelClasses}>
              Description <span className="text-steel">*</span>
            </label>
            <textarea
              ref={descriptionRef}
              id="description"
              value={form.description}
              onChange={(e) => updateField("description", e.target.value)}
              rows={3}
              className={inputClasses}
              placeholder="Describe the shot..."
              required
            />
          </div>

          <details open={isEdit} className="border-y border-card-border py-4">
            <summary className="cursor-pointer text-sm text-steel focus-visible:outline focus-visible:outline-2 focus-visible:outline-steel">
              Camera details, notes and storyboard (optional)
            </summary>
            <div className="space-y-5 pt-5">
            <div className="max-w-xs">
              <label htmlFor="size" className={labelClasses}>Size</label>
              <select
                id="size"
                value={form.size}
                onChange={(e) => updateField("size", e.target.value)}
                className={selectClasses}
              >
                <option value="">Select size...</option>
                {SHOT_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
              <p className="mt-2 text-xs text-muted">Choose the framing, from a wide establishing shot to a close-up. Leave blank if undecided.</p>
            </div>

          {/* Movement + Angle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="movement" className={labelClasses}>
                Movement
              </label>
              <select
                id="movement"
                value={form.movement}
                onChange={(e) => updateField("movement", e.target.value)}
                className={selectClasses}
              >
                <option value="">Select movement...</option>
                {SHOT_MOVEMENTS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="angle" className={labelClasses}>
                Angle
              </label>
              <select
                id="angle"
                value={form.angle}
                onChange={(e) => updateField("angle", e.target.value)}
                className={selectClasses}
              >
                <option value="">Select angle...</option>
                {SHOT_ANGLES.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Lens + Frame Rate */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="lens" className={labelClasses}>
                Lens
              </label>
              <input
                id="lens"
                type="text"
                value={form.lens}
                onChange={(e) => updateField("lens", e.target.value)}
                className={inputClasses}
                placeholder="e.g. 50mm"
              />
            </div>
            <div>
              <label htmlFor="frameRate" className={labelClasses}>
                Frame Rate
              </label>
              <select
                id="frameRate"
                value={form.frameRate}
                onChange={(e) => updateField("frameRate", e.target.value)}
                className={selectClasses}
              >
                <option value="">Select frame rate...</option>
                {SHOT_FRAME_RATES.map((fr) => (
                  <option key={fr} value={fr}>
                    {fr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Equipment + Lighting */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="equipment" className={labelClasses}>
                Equipment
              </label>
              <input
                id="equipment"
                type="text"
                value={form.equipment}
                onChange={(e) => updateField("equipment", e.target.value)}
                className={inputClasses}
                placeholder="e.g. Steadicam"
              />
            </div>
            <div>
              <label htmlFor="lighting" className={labelClasses}>
                Lighting
              </label>
              <input
                id="lighting"
                type="text"
                value={form.lighting}
                onChange={(e) => updateField("lighting", e.target.value)}
                className={inputClasses}
                placeholder="e.g. Key + Fill"
              />
            </div>
          </div>

          {/* Notes */}
          <div>
            <label htmlFor="notes" className={labelClasses}>
              Notes
            </label>
            <textarea
              id="notes"
              value={form.notes}
              onChange={(e) => updateField("notes", e.target.value)}
              rows={2}
              className={inputClasses}
              placeholder="Additional notes..."
            />
          </div>

          {/* Storyboard Image */}
          <div>
            <label className={labelClasses}>Storyboard Image</label>
            {imageUrl ? (
              <div className="flex items-center gap-3">
                <div className="w-24 h-14 bg-black/40 border border-card-border rounded overflow-hidden relative">
                  <Image src={imageUrl} alt="Storyboard" fill className="object-cover" />
                </div>
                <button
                  type="button"
                  onClick={() => setImageUrl("")}
                  className="text-red-400/60 hover:text-red-400 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
                >
                  Remove
                </button>
              </div>
            ) : (
              <FileUpload
                onUpload={(result) => setImageUrl(result.url)}
                accept="image/*"
                maxSizeMB={10}
                label="Drop storyboard image or click to browse"
              />
            )}
          </div>

            </div>
          </details>

          {error && (
            <p role="alert" className="text-red-400 text-sm leading-relaxed">
              {error}
              {" Your entries are still here. Correct them or try saving again."}
            </p>
          )}

          {successMessage && (
            <p role="status" className="text-steel text-sm leading-relaxed">
              {successMessage}
            </p>
          )}

          {/* Actions */}
          <div className="flex items-center gap-3 pt-2 flex-wrap">
            {!isEdit && (
              <button
                type="button"
                onClick={handleSaveAndAddAnother}
                disabled={submitting}
                className="border border-steel text-steel px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/10 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
              >
                {submitting ? "Saving..." : "Save & Add Another"}
              </button>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {submitting
                ? "Saving..."
                : isEdit
                ? "Save Changes & Return to Shot List"
                : "Save & Return to Shot List"}
            </button>

            <Link
              href={backHref}
              className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-3"
            >
              {successMessage ? "Return to Shot List" : "Cancel"}
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
