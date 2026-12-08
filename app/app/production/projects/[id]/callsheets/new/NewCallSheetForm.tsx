"use client";

import {
  useState,
  useEffect,
  useCallback,
  useRef,
  type FormEvent,
} from "react";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { toTimeInputValue } from "@/lib/time-of-day";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import LocationSelector from "@/components/admin/production/LocationSelector";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

interface ScheduleDayData {
  id: string;
  date: string;
  startTime: string;
  wrapTime: string | null;
  locationName: string | null;
  locationAddress: string | null;
  projectId: string;
}

export default function NewCallSheetForm({ projectId }: { projectId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const presetScheduleDayId = searchParams?.get("scheduleDayId") ?? "";

  const scheduleDayId = presetScheduleDayId;
  const [shootDate, setShootDate] = useState("");
  const [callTime, setCallTime] = useState("07:00");
  const [wrapTime, setWrapTime] = useState("");
  const [lunchTime, setLunchTime] = useState("");
  const [locationId, setLocationId] = useState<string | null>(null);
  const [locationName, setLocationName] = useState("");
  const [locationAddress, setLocationAddress] = useState("");
  const [parkingNotes, setParkingNotes] = useState("");
  const [hospitalName, setHospitalName] = useState("");
  const [hospitalAddress, setHospitalAddress] = useState("");
  const [hospitalPhone, setHospitalPhone] = useState("");
  const [hospitalDistance, setHospitalDistance] = useState("");
  const [generalNotes, setGeneralNotes] = useState("");
  const [specialInstructions, setSpecialInstructions] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [prefillError, setPrefillError] = useState<string | null>(null);
  const [prefilling, setPrefilling] = useState(false);
  const [loadedPrefillKey, setLoadedPrefillKey] = useState<string | null>(null);
  const prefillRequest = useRef(0);
  const prefillKey = `${projectId}:${scheduleDayId}`;
  const prefillReady = !scheduleDayId || (
    loadedPrefillKey === prefillKey && !prefilling && !prefillError
  );

  // Pre-fill from schedule day if scheduleDayId is set.
  //
  // This fills the date, times, and location that go out to crew. A failed
  // prefill left every field at its default (call time 07:00, no date) while
  // the "From Schedule Day" badge still said the form came from the schedule,
  // so a producer could send a call sheet built on defaults. The non-ok branch
  // was silent too: a 500 fell straight through `if (res.ok)`.
  const loadScheduleDay = useCallback(async () => {
    const requestId = ++prefillRequest.current;
    setPrefillError(null);
    setLoadedPrefillKey(null);
    setPrefilling(Boolean(scheduleDayId));
    if (!scheduleDayId) return;
    try {
      const res = await fetch(`/api/production/schedule/${scheduleDayId}`);
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The shoot day details could not be loaded."),
        );
      }
      const data: ScheduleDayData = await res.json();
      if (requestId !== prefillRequest.current) return;
      if (data.projectId !== projectId || data.id !== scheduleDayId) {
        throw new ApiMessageError("This shoot day does not belong to this project. Choose a shoot day from this project or continue without a shoot day link.");
      }
      // Pre-fill dates and times
      const dateStr = data.date.split("T")[0];
      setShootDate(dateStr);
      if (data.startTime)
        setCallTime(toTimeInputValue(data.startTime) || "07:00");
      if (data.wrapTime) setWrapTime(toTimeInputValue(data.wrapTime));
      if (data.locationName) setLocationName(data.locationName);
      if (data.locationAddress) setLocationAddress(data.locationAddress);
      setLoadedPrefillKey(prefillKey);
    } catch (err) {
      if (requestId === prefillRequest.current) {
        setPrefillError(loadFailureMessage(err, "the shoot day details"));
      }
    } finally {
      if (requestId === prefillRequest.current) setPrefilling(false);
    }
  }, [scheduleDayId, projectId, prefillKey]);

  // Deferred one microtask, not called straight from the effect body.
  // react-hooks/set-state-in-effect resolves a zero-dependency useCallback and
  // inlines it, so a plain `void loadScheduleDay()` reads as a synchronous setState
  // inside the effect and fails `npm run lint`. Handing loadScheduleDay to a promise
  // callback is the shape the rule sanctions, and the mount render finishes
  // before any of this state lands.
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadScheduleDay();
    });
    return () => {
      cancelled = true;
      prefillRequest.current += 1;
    };
  }, [loadScheduleDay]);

  function continueWithoutScheduleDay() {
    prefillRequest.current += 1;
    const params = new URLSearchParams(searchParams?.toString());
    params.delete("scheduleDayId");
    const query = params.toString();
    router.replace(`/app/production/projects/${projectId}/callsheets/new${query ? `?${query}` : ""}`, { scroll: false });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting || !prefillReady) return;
    setError("");
    setSubmitting(true);

    const data = {
      projectId,
      scheduleDayId: scheduleDayId || null,
      shootDate,
      callTime: callTime.trim(),
      wrapTime: wrapTime.trim() || null,
      lunchTime: lunchTime.trim() || null,
      locationId: locationId || null,
      locationName: locationName.trim() || null,
      locationAddress: locationAddress.trim() || null,
      parkingNotes: parkingNotes.trim() || null,
      hospitalName: hospitalName.trim() || null,
      hospitalAddress: hospitalAddress.trim() || null,
      hospitalPhone: hospitalPhone.trim() || null,
      hospitalDistance: hospitalDistance.trim() || null,
      generalNotes: generalNotes.trim() || null,
      specialInstructions: specialInstructions.trim() || null,
    };

    try {
      const res = await fetch("/api/production/callsheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "The call sheet could not be created. Try again.",
          ),
        );
      }

      const created = await res.json();
      router.push(
        `/app/production/projects/${projectId}/callsheets/${created.id}`,
      );
    } catch (err) {
      setError(
        displayErrorMessage(
          err,
          "The call sheet could not be created. Try again.",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const labelClasses =
    "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";
  return (
    <AdminPaperPage width="standard">
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            New Call Sheet
          </h2>
          {presetScheduleDayId && (
            <span
              className="ml-auto text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] px-2 py-0.5 rounded-full"
              style={{ backgroundColor: "#4488ff20", color: "#4488ff" }}
            >
              {prefillReady ? "From Schedule Day" : "Shoot Day Link Pending"}
            </span>
          )}
        </div>

        <div className="dashboard-card-body">
          <p className="mb-5 max-w-2xl text-sm text-chrome leading-relaxed">
            Start with the shoot date and crew call time. You can add crew, locations,
            and safety details in the draft before sharing it.
          </p>
          {scheduleDayId && !prefillReady && !prefillError && (
            <p role="status" className="mb-5 text-sm text-chrome">Loading the shoot day before creating your call sheet...</p>
          )}
          {scheduleDayId && prefillError && (
            <div className="mb-5 space-y-3">
            <LoadFailureNotice
              what="the shoot day details"
              detail={prefillError}
              retrying={prefilling}
              onRetry={() => void loadScheduleDay()}
              className="max-w-2xl"
            />
            <button
              type="button"
              onClick={continueWithoutScheduleDay}
              className="text-sm text-steel underline underline-offset-4 hover:text-white"
            >
              Continue without a shoot day link
            </button>
            <p className="text-xs text-muted">Your entered details stay in this draft.</p>
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            <details className="open:space-y-4" open>
              <summary className="form-band">Day Info</summary>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="shootDate" className={labelClasses}>
                    Shoot Date <span className="text-steel">*</span>
                  </label>
                  <input
                    id="shootDate"
                    type="date"
                    value={shootDate}
                    onChange={(e) => setShootDate(e.target.value)}
                    className={inputClasses}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="callTime" className={labelClasses}>
                    Call Time <span className="text-steel">*</span>
                  </label>
                  <input
                    id="callTime"
                    type="time"
                    value={callTime}
                    onChange={(e) => setCallTime(e.target.value)}
                    className={inputClasses}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="wrapTime" className={labelClasses}>
                    Wrap Time
                  </label>
                  <input
                    id="wrapTime"
                    type="time"
                    value={wrapTime}
                    onChange={(e) => setWrapTime(e.target.value)}
                    className={inputClasses}
                  />
                </div>
                <div>
                  <label htmlFor="lunchTime" className={labelClasses}>
                    Lunch Time
                  </label>
                  <input
                    id="lunchTime"
                    type="time"
                    value={toTimeInputValue(lunchTime)}
                    onChange={(e) => setLunchTime(e.target.value)}
                    className={inputClasses}
                  />
                </div>
              </div>
            </details>

            <details className="open:space-y-4">
              <summary className="form-band">Location</summary>
              <LocationSelector
                projectId={projectId}
                selectedLocationId={locationId}
                fallbackName={locationName || null}
                fallbackAddress={locationAddress || null}
                onChange={(id, name, address) => {
                  setLocationId(id);
                  setLocationName(name);
                  setLocationAddress(address);
                }}
              />
            </details>

            <details className="open:space-y-4">
              <summary className="form-band">Safety</summary>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="parkingNotes" className={labelClasses}>
                    Parking Notes
                  </label>
                  <input
                    id="parkingNotes"
                    type="text"
                    value={parkingNotes}
                    onChange={(e) => setParkingNotes(e.target.value)}
                    className={inputClasses}
                    placeholder="Where to park"
                  />
                </div>
                <div>
                  <label htmlFor="hospitalName" className={labelClasses}>
                    Nearest Hospital
                  </label>
                  <input
                    id="hospitalName"
                    type="text"
                    value={hospitalName}
                    onChange={(e) => setHospitalName(e.target.value)}
                    className={inputClasses}
                    placeholder="Hospital name"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="hospitalAddress" className={labelClasses}>
                    Hospital Address
                  </label>
                  <input
                    id="hospitalAddress"
                    type="text"
                    value={hospitalAddress}
                    onChange={(e) => setHospitalAddress(e.target.value)}
                    className={inputClasses}
                    placeholder="Full street address"
                  />
                </div>
                <div>
                  <label htmlFor="hospitalPhone" className={labelClasses}>
                    Hospital Phone
                  </label>
                  <input
                    id="hospitalPhone"
                    type="text"
                    value={hospitalPhone}
                    onChange={(e) => setHospitalPhone(e.target.value)}
                    className={inputClasses}
                    placeholder="e.g. (972) 555-0100"
                  />
                </div>
                <div>
                  <label htmlFor="hospitalDistance" className={labelClasses}>
                    Hospital Distance
                  </label>
                  <input
                    id="hospitalDistance"
                    type="text"
                    value={hospitalDistance}
                    onChange={(e) => setHospitalDistance(e.target.value)}
                    className={inputClasses}
                    placeholder="e.g. 2.3 miles"
                  />
                </div>
              </div>
            </details>

            <details className="open:space-y-4">
              <summary className="form-band">Notes</summary>
              <div>
                <label htmlFor="generalNotes" className={labelClasses}>
                  General Notes
                </label>
                <textarea
                  id="generalNotes"
                  value={generalNotes}
                  onChange={(e) => setGeneralNotes(e.target.value)}
                  rows={3}
                  className={inputClasses}
                  placeholder="Any general information for the crew"
                />
              </div>

              <div>
                <label htmlFor="specialInstructions" className={labelClasses}>
                  Special Instructions
                </label>
                <textarea
                  id="specialInstructions"
                  value={specialInstructions}
                  onChange={(e) => setSpecialInstructions(e.target.value)}
                  rows={3}
                  className={inputClasses}
                  placeholder="NDAs, wardrobe, safety requirements, etc."
                />
              </div>
            </details>

            {error && (
              <p className="text-red-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
                {error}
              </p>
            )}

            {/* Actions */}
            <div className="flex items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={submitting || !prefillReady}
                className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
              >
                {submitting ? "Creating..." : "Create Call Sheet"}
              </button>

              <Link
                href={`/app/production/projects/${projectId}?tab=callsheets`}
                className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-3"
              >
                Cancel
              </Link>
            </div>
          </form>
        </div>
      </div>
    </AdminPaperPage>
  );
}
