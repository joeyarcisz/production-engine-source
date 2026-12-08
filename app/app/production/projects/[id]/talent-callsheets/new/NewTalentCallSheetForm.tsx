"use client";

import { useState, useEffect, useCallback, type FormEvent } from "react";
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
import ProjectPersonSearchField from "@/components/admin/production/ProjectPersonSearchField";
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

export default function NewTalentCallSheetForm({
  projectId,
}: {
  projectId: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const presetScheduleDayId = searchParams.get("scheduleDayId") ?? "";

  // Day Info
  const [shootDate, setShootDate] = useState("");
  const [generalCallTime, setGeneralCallTime] = useState("07:00");
  const [wrapTime, setWrapTime] = useState("");

  // Location
  const [locationName, setLocationName] = useState("");
  const [locationAddress, setLocationAddress] = useState("");
  const [talentEntrance, setTalentEntrance] = useState("");
  const [parkingNotes, setParkingNotes] = useState("");
  const [holdingLocation, setHoldingLocation] = useState("");

  // Logistics
  const [mealInfo, setMealInfo] = useState("");
  const [wardrobeNotes, setWardrobeNotes] = useState("");
  const [generalNotes, setGeneralNotes] = useState("");
  const [specialInstructions, setSpecialInstructions] = useState("");

  // Digital / Connectivity
  const [wifiNetwork, setWifiNetwork] = useState("");
  const [wifiPassword, setWifiPassword] = useState("");
  const [fileTransferMethod, setFileTransferMethod] = useState("");
  const [fileTransferLink, setFileTransferLink] = useState("");

  // Brand / Social Team
  const [brandRepName, setBrandRepName] = useState("");
  const [brandRepPhone, setBrandRepPhone] = useState("");
  const [socialCoordinatorName, setSocialCoordinatorName] = useState("");
  const [socialCoordinatorPhone, setSocialCoordinatorPhone] = useState("");
  const [complianceContactName, setComplianceContactName] = useState("");
  const [complianceContactPhone, setComplianceContactPhone] = useState("");

  // Posting Protocol
  const [embargoNotes, setEmbargoNotes] = useState("");
  const [approvedHashtags, setApprovedHashtags] = useState("");
  const [postingProtocol, setPostingProtocol] = useState("");

  // Content Capture
  const [productStagingLead, setProductStagingLead] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [prefillError, setPrefillError] = useState<string | null>(null);
  const [prefilling, setPrefilling] = useState(false);

  // Pre-fill from schedule day if scheduleDayId is set.
  //
  // This fills the date, call time, and location that talent are told to show
  // up to. A failed prefill left every field at its default (call time 07:00,
  // no date) while the "From Schedule Day" badge still said the form came from
  // the schedule. The non-ok branch was silent too: a 500 fell straight
  // through `if (res.ok)`.
  const loadScheduleDay = useCallback(async () => {
    if (!presetScheduleDayId) return;
    setPrefilling(true);
    setPrefillError(null);
    try {
      const res = await fetch(
        `/api/production/schedule/${presetScheduleDayId}`,
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The shoot day details could not be loaded."),
        );
      }
      const data: ScheduleDayData = await res.json();
      const dateStr = data.date.split("T")[0];
      setShootDate(dateStr);
      if (data.startTime)
        setGeneralCallTime(toTimeInputValue(data.startTime) || "07:00");
      if (data.wrapTime) setWrapTime(toTimeInputValue(data.wrapTime));
      if (data.locationName) setLocationName(data.locationName);
      if (data.locationAddress) setLocationAddress(data.locationAddress);
    } catch (err) {
      setPrefillError(loadFailureMessage(err, "the shoot day details"));
    } finally {
      setPrefilling(false);
    }
  }, [presetScheduleDayId]);

  // Deferred one microtask, not called straight from the effect body.
  // react-hooks/set-state-in-effect resolves a zero-dependency useCallback and
  // inlines it, so a plain `void loadScheduleDay()` reads as a synchronous setState
  // inside the effect and fails `npm run lint`. Handing loadScheduleDay to a promise
  // callback is the shape the rule sanctions, and the mount render finishes
  // before any of this state lands.
  useEffect(() => {
    void Promise.resolve().then(loadScheduleDay);
  }, [loadScheduleDay]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    const data = {
      projectId,
      scheduleDayId: presetScheduleDayId || null,
      shootDate,
      generalCallTime: generalCallTime.trim(),
      wrapTime: wrapTime.trim() || null,
      locationName: locationName.trim() || null,
      locationAddress: locationAddress.trim() || null,
      talentEntrance: talentEntrance.trim() || null,
      parkingNotes: parkingNotes.trim() || null,
      holdingLocation: holdingLocation.trim() || null,
      mealInfo: mealInfo.trim() || null,
      wardrobeNotes: wardrobeNotes.trim() || null,
      generalNotes: generalNotes.trim() || null,
      specialInstructions: specialInstructions.trim() || null,
      wifiNetwork: wifiNetwork.trim() || null,
      wifiPassword: wifiPassword.trim() || null,
      fileTransferMethod: fileTransferMethod.trim() || null,
      fileTransferLink: fileTransferLink.trim() || null,
      brandRepName: brandRepName.trim() || null,
      brandRepPhone: brandRepPhone.trim() || null,
      socialCoordinatorName: socialCoordinatorName.trim() || null,
      socialCoordinatorPhone: socialCoordinatorPhone.trim() || null,
      complianceContactName: complianceContactName.trim() || null,
      complianceContactPhone: complianceContactPhone.trim() || null,
      embargoNotes: embargoNotes.trim() || null,
      approvedHashtags: approvedHashtags.trim() || null,
      postingProtocol: postingProtocol.trim() || null,
      productStagingLead: productStagingLead.trim() || null,
    };

    try {
      const res = await fetch("/api/production/talent-callsheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "The talent call sheet could not be created. Try again.",
          ),
        );
      }

      const created = await res.json();
      router.push(
        `/app/production/projects/${projectId}/talent-callsheets/${created.id}`,
      );
    } catch (err) {
      setError(
        displayErrorMessage(
          err,
          "The talent call sheet could not be created. Try again.",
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
            New Talent Call Sheet
          </h2>
          {presetScheduleDayId && (
            <span
              className="ml-auto text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] px-2 py-0.5 rounded-full"
              style={{ backgroundColor: "#4488ff20", color: "#4488ff" }}
            >
              From Schedule Day
            </span>
          )}
        </div>

        <div className="dashboard-card-body">
          {prefillError && (
            <LoadFailureNotice
              what="the shoot day details"
              detail={prefillError}
              retrying={prefilling}
              onRetry={() => void loadScheduleDay()}
              className="mb-6 max-w-2xl"
            />
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* ── Section 1: Day Info ── */}
            <details className="open:space-y-4" open>
              <summary className="form-band">Day Info</summary>
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                    <label htmlFor="generalCallTime" className={labelClasses}>
                      General Call Time <span className="text-steel">*</span>
                    </label>
                    <input
                      id="generalCallTime"
                      type="time"
                      value={generalCallTime}
                      onChange={(e) => setGeneralCallTime(e.target.value)}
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
                </div>
              </div>
            </details>

            {/* ── Section 2: Location ── */}
            <details className="open:space-y-4">
              <summary className="form-band">Location</summary>
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="locationName" className={labelClasses}>
                      Location Name
                    </label>
                    <input
                      id="locationName"
                      type="text"
                      value={locationName}
                      onChange={(e) => setLocationName(e.target.value)}
                      className={inputClasses}
                      placeholder="e.g. Studio A, Ranch exterior"
                    />
                  </div>
                  <div>
                    <label htmlFor="locationAddress" className={labelClasses}>
                      Location Address
                    </label>
                    <input
                      id="locationAddress"
                      type="text"
                      value={locationAddress}
                      onChange={(e) => setLocationAddress(e.target.value)}
                      className={inputClasses}
                      placeholder="Full street address"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="talentEntrance" className={labelClasses}>
                      Talent Entrance
                    </label>
                    <input
                      id="talentEntrance"
                      type="text"
                      value={talentEntrance}
                      onChange={(e) => setTalentEntrance(e.target.value)}
                      className={inputClasses}
                      placeholder="e.g. Side entrance, Gate B"
                    />
                  </div>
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
                    <label htmlFor="holdingLocation" className={labelClasses}>
                      Holding Location
                    </label>
                    <input
                      id="holdingLocation"
                      type="text"
                      value={holdingLocation}
                      onChange={(e) => setHoldingLocation(e.target.value)}
                      className={inputClasses}
                      placeholder="e.g. Green room, Trailer B"
                    />
                  </div>
                </div>
              </div>
            </details>

            {/* ── Section 3: Logistics ── */}
            <details className="open:space-y-4">
              <summary className="form-band">Logistics</summary>
              <div className="space-y-4">
                <div>
                  <label htmlFor="mealInfo" className={labelClasses}>
                    Meal Info
                  </label>
                  <textarea
                    id="mealInfo"
                    value={mealInfo}
                    onChange={(e) => setMealInfo(e.target.value)}
                    rows={2}
                    className={inputClasses}
                    placeholder="Breakfast time, lunch location, dietary accommodations..."
                  />
                </div>
                <div>
                  <label htmlFor="wardrobeNotes" className={labelClasses}>
                    Wardrobe Notes
                  </label>
                  <input
                    id="wardrobeNotes"
                    type="text"
                    value={wardrobeNotes}
                    onChange={(e) => setWardrobeNotes(e.target.value)}
                    className={inputClasses}
                    placeholder="Bring options, avoid logos, etc."
                  />
                </div>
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
                    placeholder="Any general information for talent"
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
                    placeholder="NDAs, safety requirements, conduct policies..."
                  />
                </div>
              </div>
            </details>

            {/* ── Section 4: Digital / Connectivity ── */}
            <details className="open:space-y-4">
              <summary className="form-band">Digital / Connectivity</summary>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="wifiNetwork" className={labelClasses}>
                    Wi-Fi Network
                  </label>
                  <input
                    id="wifiNetwork"
                    type="text"
                    value={wifiNetwork}
                    onChange={(e) => setWifiNetwork(e.target.value)}
                    className={inputClasses}
                    placeholder="Network name"
                  />
                </div>
                <div>
                  <label htmlFor="wifiPassword" className={labelClasses}>
                    Wi-Fi Password
                  </label>
                  <input
                    id="wifiPassword"
                    type="text"
                    value={wifiPassword}
                    onChange={(e) => setWifiPassword(e.target.value)}
                    className={inputClasses}
                    placeholder="Password"
                  />
                </div>
                <div>
                  <label htmlFor="fileTransferMethod" className={labelClasses}>
                    File Transfer Method
                  </label>
                  <input
                    id="fileTransferMethod"
                    type="text"
                    value={fileTransferMethod}
                    onChange={(e) => setFileTransferMethod(e.target.value)}
                    className={inputClasses}
                    placeholder="e.g. Frame.io, Dropbox, WeTransfer"
                  />
                </div>
                <div>
                  <label htmlFor="fileTransferLink" className={labelClasses}>
                    File Transfer Link
                  </label>
                  <input
                    id="fileTransferLink"
                    type="url"
                    value={fileTransferLink}
                    onChange={(e) => setFileTransferLink(e.target.value)}
                    className={inputClasses}
                    placeholder="https://"
                  />
                </div>
              </div>
            </details>

            {/* ── Section 5: Brand / Social Team ── */}
            <details className="open:space-y-4">
              <summary className="form-band">Brand / Social Team</summary>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <ProjectPersonSearchField
                    id="brandRepName"
                    label="Brand Rep Name"
                    value={brandRepName}
                    onChange={(v) => setBrandRepName(v)}
                    onSelect={(person) => setBrandRepName(person.displayName)}
                    inputClassName={inputClasses}
                    labelClassName={labelClasses}
                    placeholder="On-set brand representative"
                  />
                </div>
                <div>
                  <label htmlFor="brandRepPhone" className={labelClasses}>
                    Brand Rep Phone
                  </label>
                  <input
                    id="brandRepPhone"
                    type="text"
                    value={brandRepPhone}
                    onChange={(e) => setBrandRepPhone(e.target.value)}
                    className={inputClasses}
                    placeholder="(555) 000-0000"
                  />
                </div>
                <div>
                  <ProjectPersonSearchField
                    id="socialCoordinatorName"
                    label="Social Coordinator Name"
                    value={socialCoordinatorName}
                    onChange={(v) => setSocialCoordinatorName(v)}
                    onSelect={(person) =>
                      setSocialCoordinatorName(person.displayName)
                    }
                    inputClassName={inputClasses}
                    labelClassName={labelClasses}
                    placeholder="Social media coordinator"
                  />
                </div>
                <div>
                  <label
                    htmlFor="socialCoordinatorPhone"
                    className={labelClasses}
                  >
                    Social Coordinator Phone
                  </label>
                  <input
                    id="socialCoordinatorPhone"
                    type="text"
                    value={socialCoordinatorPhone}
                    onChange={(e) => setSocialCoordinatorPhone(e.target.value)}
                    className={inputClasses}
                    placeholder="(555) 000-0000"
                  />
                </div>
                <div>
                  <ProjectPersonSearchField
                    id="complianceContactName"
                    label="Compliance Contact Name"
                    value={complianceContactName}
                    onChange={(v) => setComplianceContactName(v)}
                    onSelect={(person) =>
                      setComplianceContactName(person.displayName)
                    }
                    inputClassName={inputClasses}
                    labelClassName={labelClasses}
                    placeholder="FTC / legal compliance contact"
                  />
                </div>
                <div>
                  <label
                    htmlFor="complianceContactPhone"
                    className={labelClasses}
                  >
                    Compliance Contact Phone
                  </label>
                  <input
                    id="complianceContactPhone"
                    type="text"
                    value={complianceContactPhone}
                    onChange={(e) => setComplianceContactPhone(e.target.value)}
                    className={inputClasses}
                    placeholder="(555) 000-0000"
                  />
                </div>
              </div>
            </details>

            {/* ── Section 6: Posting Protocol ── */}
            <details className="open:space-y-4">
              <summary className="form-band">Posting Protocol</summary>
              <div className="space-y-4">
                <div>
                  <label htmlFor="embargoNotes" className={labelClasses}>
                    Embargo Notes
                  </label>
                  <textarea
                    id="embargoNotes"
                    value={embargoNotes}
                    onChange={(e) => setEmbargoNotes(e.target.value)}
                    rows={2}
                    className={inputClasses}
                    placeholder="Do not post until... embargo lifts on..."
                  />
                </div>
                <div>
                  <label htmlFor="approvedHashtags" className={labelClasses}>
                    Approved Hashtags
                  </label>
                  <input
                    id="approvedHashtags"
                    type="text"
                    value={approvedHashtags}
                    onChange={(e) => setApprovedHashtags(e.target.value)}
                    className={inputClasses}
                    placeholder="#brand #campaign #ad"
                  />
                </div>
                <div>
                  <label htmlFor="postingProtocol" className={labelClasses}>
                    Posting Protocol
                  </label>
                  <textarea
                    id="postingProtocol"
                    value={postingProtocol}
                    onChange={(e) => setPostingProtocol(e.target.value)}
                    rows={3}
                    className={inputClasses}
                    placeholder="Submit drafts for approval before posting. FTC disclosure required (#ad)..."
                  />
                </div>
              </div>
            </details>

            {/* ── Section 7: Content Capture ── */}
            <details className="open:space-y-4">
              <summary className="form-band">Content Capture</summary>
              <div>
                <ProjectPersonSearchField
                  id="productStagingLead"
                  label="Product Staging Lead"
                  value={productStagingLead}
                  onChange={(v) => setProductStagingLead(v)}
                  onSelect={(person) =>
                    setProductStagingLead(person.displayName)
                  }
                  inputClassName={inputClasses}
                  labelClassName={labelClasses}
                  placeholder="Name of person responsible for product staging"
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
                disabled={submitting}
                className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
              >
                {submitting ? "Creating..." : "Create Talent Call Sheet"}
              </button>

              <Link
                href={`/app/production/projects/${projectId}?tab=cast`}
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
