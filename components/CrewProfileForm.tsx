"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { validateCrewContact } from "@/lib/crew-intake-form";
import { ApiMessageError, displayErrorMessage } from "@/lib/safe-error";

/**
 * Public crew-profile form. Posts to /api/crew-profile, which matches an
 * existing contact (Email > Phone > Instagram) and fills only empty fields,
 * or creates a new Crew contact. The response never says which happened, so
 * the form just redirects to the thank-you page on any success.
 *
 * Built to be forgiving on mobile: client-side checks catch the common
 * mistakes before any network round-trip, errors are shown next to their
 * field AND summarized in a banner that is scrolled and focused into view, and
 * a double-tap can never fire two submissions.
 */

const inputClasses =
  "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
const inputErrorClasses =
  "w-full bg-black/60 border border-red-500/60 text-white text-sm px-4 py-3 rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-red-500/60 transition-colors placeholder:text-muted";
const labelClasses =
  "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";

type FieldErrors = Record<string, string>;

export default function CrewProfileForm({ workspaceSlug }: { workspaceSlug: string }) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  // Hard guard against a double-tap firing two POSTs before the disabled state
  // paints.
  const inFlight = useRef(false);
  const errorRef = useRef<HTMLDivElement>(null);

  // Pull any failure into view and announce it (mobile users tapped the bottom
  // button and would otherwise never see the banner above the fold).
  useEffect(() => {
    if (error && errorRef.current) {
      errorRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
      errorRef.current.focus();
    }
  }, [error]);

  function inputCls(name: string) {
    return fieldErrors[name] ? inputErrorClasses : inputClasses;
  }
  function describedBy(name: string) {
    return fieldErrors[name] ? `${name}-error` : undefined;
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current) return;

    const form = e.currentTarget;
    const value = (name: string) =>
      (
        form.elements.namedItem(name) as
          | HTMLInputElement
          | HTMLTextAreaElement
          | null
      )?.value.trim() ?? "";

    const data = {
      name: value("name"),
      email: value("email"),
      phone: value("phone"),
      instagram: value("instagram"),
      website: value("website"),
      dayRate: value("dayRate"),
      kitFee: value("kitFee"),
      gearNotes: value("gearNotes"),
      // Honeypot: hidden from humans; only bots fill it.
      companyName: value("companyName"),
    };

    // Client-side validation: catch the common mistakes before the network.
    const localErrors: FieldErrors = validateCrewContact({
      email: data.email,
      phone: data.phone,
      instagram: data.instagram,
    });
    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      setError("Please fix the highlighted field.");
      return;
    }

    setError("");
    setFieldErrors({});
    setSubmitting(true);
    inFlight.current = true;

    try {
      const res = await fetch("/api/crew-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, workspace: workspaceSlug }),
      });
      if (!res.ok) {
        if (res.status === 429) {
          throw new ApiMessageError(
            "Too many submissions from this network right now. Give it a few minutes and try again.",
          );
        }
        const json = (await res.json().catch(() => ({}))) as {
          error?: string;
          fieldErrors?: Record<string, string[]>;
        };
        if (json.fieldErrors) {
          const fe: FieldErrors = {};
          for (const [k, v] of Object.entries(json.fieldErrors)) {
            if (v && v[0]) fe[k] = v[0];
          }
          setFieldErrors(fe);
        }
        throw new ApiMessageError(
          json.error || "Something went wrong. Please try again.",
        );
      }
      router.push(`/crew-profile/${workspaceSlug}/thank-you`);
    } catch (err) {
      setError(displayErrorMessage(err));
      setSubmitting(false);
      inFlight.current = false;
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      {/* Honeypot. Off-screen, not focusable, not announced. */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          padding: 0,
          margin: -1,
          overflow: "hidden",
          clip: "rect(0,0,0,0)",
          whiteSpace: "nowrap",
          border: 0,
        }}
      >
        <label htmlFor="companyName">Company</label>
        <input
          type="text"
          id="companyName"
          name="companyName"
          tabIndex={-1}
          autoComplete="off"
        />
      </div>

      {error ? (
        <div
          ref={errorRef}
          tabIndex={-1}
          className="border border-red-500/30 bg-red-500/5 text-red-400 px-4 py-3 rounded-sm text-sm focus:outline-none"
          role="alert"
          aria-live="assertive"
        >
          {error}
        </div>
      ) : null}

      <div>
        <label htmlFor="name" className={labelClasses}>
          Name
        </label>
        <input
          type="text"
          id="name"
          name="name"
          autoComplete="name"
          placeholder="First and last name"
          className={inputCls("name")}
          aria-invalid={fieldErrors.name ? true : undefined}
          aria-describedby={describedBy("name")}
        />
        {fieldErrors.name ? (
          <p id="name-error" className="mt-1.5 text-xs text-red-400">
            {fieldErrors.name}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="email" className={labelClasses}>
          Email
        </label>
        <input
          type="email"
          id="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          className={inputCls("email")}
          aria-invalid={fieldErrors.email ? true : undefined}
          aria-describedby={describedBy("email")}
        />
        {fieldErrors.email ? (
          <p id="email-error" className="mt-1.5 text-xs text-red-400">
            {fieldErrors.email}
          </p>
        ) : null}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="phone" className={labelClasses}>
            Phone
          </label>
          <input
            type="tel"
            id="phone"
            name="phone"
            autoComplete="tel"
            inputMode="tel"
            placeholder="(555) 555-5555"
            className={inputCls("phone")}
            aria-invalid={fieldErrors.phone ? true : undefined}
            aria-describedby={describedBy("phone")}
          />
          {fieldErrors.phone ? (
            <p id="phone-error" className="mt-1.5 text-xs text-red-400">
              {fieldErrors.phone}
            </p>
          ) : null}
        </div>
        <div>
          <label htmlFor="instagram" className={labelClasses}>
            Instagram
          </label>
          <input
            type="text"
            id="instagram"
            name="instagram"
            autoComplete="off"
            placeholder="@yourhandle"
            className={inputCls("instagram")}
            aria-invalid={fieldErrors.instagram ? true : undefined}
            aria-describedby={describedBy("instagram")}
          />
          {fieldErrors.instagram ? (
            <p id="instagram-error" className="mt-1.5 text-xs text-red-400">
              {fieldErrors.instagram}
            </p>
          ) : null}
        </div>
      </div>

      <div>
        <label htmlFor="website" className={labelClasses}>
          Website
        </label>
        <input
          type="text"
          id="website"
          name="website"
          autoComplete="url"
          inputMode="url"
          placeholder="yoursite.com"
          className={inputClasses}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="dayRate" className={labelClasses}>
            Day rate (USD)
          </label>
          <input
            type="text"
            id="dayRate"
            name="dayRate"
            inputMode="decimal"
            placeholder="750"
            className={inputClasses}
          />
        </div>
        <div>
          <label htmlFor="kitFee" className={labelClasses}>
            Kit fee (USD / day)
          </label>
          <input
            type="text"
            id="kitFee"
            name="kitFee"
            inputMode="decimal"
            placeholder="150"
            className={inputClasses}
          />
        </div>
      </div>

      <div>
        <label htmlFor="gearNotes" className={labelClasses}>
          Gear notes
        </label>
        <textarea
          id="gearNotes"
          name="gearNotes"
          rows={4}
          placeholder="Cameras, lenses, grip, anything you bring to set."
          className={`${inputClasses} resize-y`}
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="w-full bg-steel text-black py-3.5 text-sm uppercase tracking-widest font-bold rounded-sm hover:bg-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer font-[family-name:var(--font-heading)] flex items-center justify-center gap-2"
      >
        {submitting ? (
          <>
            <span
              className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-black/30 border-t-black"
              aria-hidden="true"
            />
            Submitting...
          </>
        ) : (
          "Submit crew info"
        )}
      </button>
    </form>
  );
}
