"use client";

import { useState, useEffect, useCallback, type FormEvent } from "react";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { CALL_SHEET_STATUSES } from "@/lib/production-types";
import type { CallSheetStatus } from "@/lib/production-types";
import { toTimeInputValue } from "@/lib/time-of-day";
import CastSelector from "@/components/admin/production/CastSelector";
import type { CastMemberOption } from "@/components/admin/production/CastSelector";
import LocationSelector from "@/components/admin/production/LocationSelector";
import ProjectPersonSearchField from "@/components/admin/production/ProjectPersonSearchField";
import { ShareDocPanel } from "@/components/shared/ShareDocPanel";
import TalentCallSheetRecipientStatus from "@/components/admin/production/TalentCallSheetRecipientStatus";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { formatTime } from "@/lib/printable-helpers";

// ── Types ──

interface TalentCallEntry {
  id: string;
  castMemberId: string | null;
  castMember: {
    id: string;
    name: string;
    instagramHandle: string | null;
    influencerTier: string;
    followerCount: number | null;
    photoUrl: string | null;
  } | null;
  name: string;
  characterName: string | null;
  roleType: string | null;
  callTime: string;
  hmuTime: string | null;
  wardrobeTime: string | null;
  onSetTime: string | null;
  scenes: string | null;
  notes: string | null;
  onSetLiaison: string | null;
  onSetLiaisonPhone: string | null;
  contentCaptureStart: string | null;
  contentCaptureEnd: string | null;
  contentCaptureLocation: string | null;
  contentCaptureCrewSupport: string | null;
  contentCaptureNotes: string | null;
  realTimePostingAllowed: boolean;
  draftSubmissionDeadline: string | null;
}

interface TalentCallSheetDetail {
  id: string;
  projectId: string;
  project: { id: string; title: string };
  scheduleDayId: string | null;
  locationId: string | null;
  shootDate: string;
  generalCallTime: string;
  wrapTime: string | null;
  locationName: string | null;
  locationAddress: string | null;
  talentEntrance: string | null;
  parkingNotes: string | null;
  holdingLocation: string | null;
  mealInfo: string | null;
  wardrobeNotes: string | null;
  generalNotes: string | null;
  specialInstructions: string | null;
  weatherSummary: string | null;
  weatherTemp: string | null;
  sunrise: string | null;
  sunset: string | null;
  hospitalName: string | null;
  hospitalAddress: string | null;
  hospitalPhone: string | null;
  hospitalDistance: string | null;
  wifiNetwork: string | null;
  wifiPassword: string | null;
  fileTransferMethod: string | null;
  fileTransferLink: string | null;
  brandRepName: string | null;
  brandRepPhone: string | null;
  socialCoordinatorName: string | null;
  socialCoordinatorPhone: string | null;
  complianceContactName: string | null;
  complianceContactPhone: string | null;
  embargoNotes: string | null;
  approvedHashtags: string | null;
  postingProtocol: string | null;
  productStagingLead: string | null;
  status: CallSheetStatus;
  talentCalls: TalentCallEntry[];
}

// ── Helpers ──

function formatDateLong(iso: string, timeZone: string) {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone,
  });
}

function formatDateShort(iso: string) {
  return iso.split("T")[0];
}

function wmoDescription(code: number): string {
  if (code === 0) return "Clear sky";
  if (code === 1) return "Mainly clear";
  if (code === 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code === 45 || code === 48) return "Fog";
  if (code >= 51 && code <= 55) return "Drizzle";
  if (code >= 61 && code <= 65) return "Rain";
  if (code >= 71 && code <= 77) return "Snow";
  if (code >= 80 && code <= 82) return "Rain showers";
  if (code === 95) return "Thunderstorm";
  if (code >= 96 && code <= 99) return "Thunderstorm with hail";
  return "Variable";
}

// ── Sub-components ──

function StatusBadge({
  status,
  onClick,
}: {
  status: CallSheetStatus;
  onClick?: () => void;
}) {
  const config = CALL_SHEET_STATUSES.find((s) => s.value === status);
  const color = config?.color ?? "#707070";
  const label = config?.label ?? status;
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center px-3 py-1 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full transition-opacity hover:opacity-80"
      style={{ backgroundColor: `${color}20`, color }}
      title="Click to change status"
    >
      {label}
    </button>
  );
}

function InfoRow({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  if (!value) return null;
  return (
    <div>
      <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
      </span>
      <p className="text-chrome text-sm mt-0.5 whitespace-pre-wrap">{value}</p>
    </div>
  );
}

// ── Main Component ──

// PE seam: workspace timezone (TenantConfig.ianaTimezone) formats shoot dates
// and scopes the weather forecast; threaded from the server page.
export default function TalentCallSheetDetailClient({
  workspaceTimeZone,
}: {
  workspaceTimeZone: string;
}) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const params = useParams();
  // Nested under projects/[id]/talent-callsheets/[talentCallSheetId]: the talent
  // call sheet id is the inner segment; params.id is the project segment.
  const id = params.talentCallSheetId as string;
  const projectIdParam = params.id as string;

  const [callSheet, setCallSheet] = useState<TalentCallSheetDetail | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Edit state
  const [editing, setEditing] = useState(false);
  const [editData, setEditData] = useState({
    shootDate: "",
    generalCallTime: "",
    wrapTime: "",
    locationId: null as string | null,
    locationName: "",
    locationAddress: "",
    talentEntrance: "",
    parkingNotes: "",
    holdingLocation: "",
    mealInfo: "",
    wardrobeNotes: "",
    generalNotes: "",
    specialInstructions: "",
    weatherSummary: "",
    weatherTemp: "",
    sunrise: "",
    sunset: "",
    hospitalName: "",
    hospitalAddress: "",
    hospitalPhone: "",
    hospitalDistance: "",
    wifiNetwork: "",
    wifiPassword: "",
    fileTransferMethod: "",
    fileTransferLink: "",
    brandRepName: "",
    brandRepPhone: "",
    socialCoordinatorName: "",
    socialCoordinatorPhone: "",
    complianceContactName: "",
    complianceContactPhone: "",
    embargoNotes: "",
    approvedHashtags: "",
    postingProtocol: "",
    productStagingLead: "",
  });
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState("");

  // Weather
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState("");

  // Add talent
  const [showCastSelector, setShowCastSelector] = useState(false);
  const [addTalentError, setAddTalentError] = useState("");

  // Apply-cast
  const [applyingCast, setApplyingCast] = useState(false);
  const [applyResult, setApplyResult] = useState<string | null>(null);

  // Inline edit talent
  const [editingTalentId, setEditingTalentId] = useState<string | null>(null);
  const [editTalentData, setEditTalentData] = useState<{
    callTime: string;
    hmuTime: string;
    wardrobeTime: string;
    onSetTime: string;
    scenes: string;
    notes: string;
    characterName: string;
    // Content Capture & Posting
    contentCaptureStart: string;
    contentCaptureEnd: string;
    contentCaptureLocation: string;
    contentCaptureCrewSupport: string;
    contentCaptureNotes: string;
    onSetLiaison: string;
    onSetLiaisonPhone: string;
    realTimePostingAllowed: boolean;
    draftSubmissionDeadline: string;
  }>({
    callTime: "",
    hmuTime: "",
    wardrobeTime: "",
    onSetTime: "",
    scenes: "",
    notes: "",
    characterName: "",
    contentCaptureStart: "",
    contentCaptureEnd: "",
    contentCaptureLocation: "",
    contentCaptureCrewSupport: "",
    contentCaptureNotes: "",
    onSetLiaison: "",
    onSetLiaisonPhone: "",
    realTimePostingAllowed: false,
    draftSubmissionDeadline: "",
  });
  const [savingTalent, setSavingTalent] = useState(false);

  // Send panel
  const [showSendPanel, setShowSendPanel] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<string | null>(null);

  // ── Import Hospital from Safety ──

  const [importingHospital, setImportingHospital] = useState(false);
  const [importHospitalResult, setImportHospitalResult] = useState<
    string | null
  >(null);

  // The 404 is the only status the old copy was written for: this project has
  // no safety plan, so go type the hospital in by hand. Every other non-ok
  // answered with that same sentence, so a 500 on the safety route reported a
  // missing safety plan on a project that has one. The lookup failing and the
  // plan being absent are different facts and only one of them is about the
  // project, so anything that is not a 404 now says the lookup failed and
  // claims nothing about whether a safety plan exists.
  async function handleImportHospital() {
    if (!callSheet) return;
    setImportingHospital(true);
    setImportHospitalResult(null);
    try {
      const res = await fetch(
        `/api/production/projects/${callSheet.projectId}/safety`,
      );
      if (res.status === 404) {
        setImportHospitalResult("Error: No safety plan found");
        return;
      }
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The safety plan lookup failed. Try again."),
        );
      }
      const safety = await res.json();
      if (!safety.hospitalName && !safety.hospitalAddress) {
        setImportHospitalResult("No hospital info in safety plan");
        return;
      }
      setEditData((d) => ({
        ...d,
        hospitalName: safety.hospitalName ?? d.hospitalName,
        hospitalAddress: safety.hospitalAddress ?? d.hospitalAddress,
        hospitalPhone: safety.hospitalPhone ?? d.hospitalPhone,
        hospitalDistance: safety.hospitalDistance ?? d.hospitalDistance,
      }));
      setImportHospitalResult("Imported hospital info from safety plan");
    } catch (err) {
      // The "Error:" prefix is what this inline status reads to render red;
      // without it a failure paints in the success green.
      setImportHospitalResult(
        `Error: ${displayErrorMessage(
          err,
          "Could not reach the server to check the safety plan. Try again.",
        )}`,
      );
    } finally {
      setImportingHospital(false);
    }
  }

  // Fetch call sheet. A 500 used to fall straight through `if (res.ok)` and a
  // dropped connection used to land in an empty catch, so both rendered the
  // same "Talent call sheet not found." as a real 404. A sheet that was deleted
  // and a server that could not be reached are different facts, and a producer
  // standing on set has to be able to tell them apart.
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setNotFound(false);
    try {
      const res = await fetch(`/api/production/talent-callsheets/${id}`);
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "This talent call sheet could not be loaded.",
          ),
        );
      }
      const data = await res.json();
      setCallSheet(data);
    } catch (error) {
      setLoadError(loadFailureMessage(error, "this talent call sheet"));
    } finally {
      setLoading(false);
    }
  }, [id]);

  // load() clears the previous failure and re-enters the loading state before
  // it awaits, so a retry cannot leave the stale notice on screen next to a
  // request already in flight. That synchronous reset is what the rule flags.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    void load();
  }, [load]);

  // ── Status cycle ──
  const cycleStatus = useCallback(async () => {
    if (!callSheet) return;
    const statusOrder: CallSheetStatus[] = ["draft", "sent", "confirmed"];
    const currentIdx = statusOrder.indexOf(callSheet.status);
    const nextStatus = statusOrder[(currentIdx + 1) % statusOrder.length];

    try {
      const res = await fetch(`/api/production/talent-callsheets/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "Could not change the call sheet status. Try again.",
          ),
        );
      }
      const updated = await res.json();
      setCallSheet((prev) =>
        prev ? { ...prev, status: updated.status } : prev,
      );
    } catch (err) {
      // The badge keeps the old status, which is true. Without this the click
      // just did nothing and "Sent" never happened.
      toast.error(
        displayErrorMessage(
          err,
          "Could not change the call sheet status. Try again.",
        ),
      );
    }
  }, [callSheet, id]);

  // ── Open edit panel ──
  function openEdit() {
    if (!callSheet) return;
    setEditData({
      shootDate: formatDateShort(callSheet.shootDate),
      generalCallTime: toTimeInputValue(callSheet.generalCallTime),
      wrapTime: toTimeInputValue(callSheet.wrapTime),
      locationId: callSheet.locationId ?? null,
      locationName: callSheet.locationName ?? "",
      locationAddress: callSheet.locationAddress ?? "",
      talentEntrance: callSheet.talentEntrance ?? "",
      parkingNotes: callSheet.parkingNotes ?? "",
      holdingLocation: callSheet.holdingLocation ?? "",
      mealInfo: callSheet.mealInfo ?? "",
      wardrobeNotes: callSheet.wardrobeNotes ?? "",
      generalNotes: callSheet.generalNotes ?? "",
      specialInstructions: callSheet.specialInstructions ?? "",
      weatherSummary: callSheet.weatherSummary ?? "",
      weatherTemp: callSheet.weatherTemp ?? "",
      sunrise: callSheet.sunrise ?? "",
      sunset: callSheet.sunset ?? "",
      hospitalName: callSheet.hospitalName ?? "",
      hospitalAddress: callSheet.hospitalAddress ?? "",
      hospitalPhone: callSheet.hospitalPhone ?? "",
      hospitalDistance: callSheet.hospitalDistance ?? "",
      wifiNetwork: callSheet.wifiNetwork ?? "",
      wifiPassword: callSheet.wifiPassword ?? "",
      fileTransferMethod: callSheet.fileTransferMethod ?? "",
      fileTransferLink: callSheet.fileTransferLink ?? "",
      brandRepName: callSheet.brandRepName ?? "",
      brandRepPhone: callSheet.brandRepPhone ?? "",
      socialCoordinatorName: callSheet.socialCoordinatorName ?? "",
      socialCoordinatorPhone: callSheet.socialCoordinatorPhone ?? "",
      complianceContactName: callSheet.complianceContactName ?? "",
      complianceContactPhone: callSheet.complianceContactPhone ?? "",
      embargoNotes: callSheet.embargoNotes ?? "",
      approvedHashtags: callSheet.approvedHashtags ?? "",
      postingProtocol: callSheet.postingProtocol ?? "",
      productStagingLead: callSheet.productStagingLead ?? "",
    });
    setEditError("");
    setEditing(true);
  }

  async function handleEditSave(e: FormEvent) {
    e.preventDefault();
    setEditError("");
    setEditSaving(true);

    try {
      const res = await fetch(`/api/production/talent-callsheets/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shootDate: editData.shootDate,
          generalCallTime: editData.generalCallTime,
          wrapTime: editData.wrapTime || null,
          locationId: editData.locationId || null,
          locationName: editData.locationName || null,
          locationAddress: editData.locationAddress || null,
          talentEntrance: editData.talentEntrance || null,
          parkingNotes: editData.parkingNotes || null,
          holdingLocation: editData.holdingLocation || null,
          mealInfo: editData.mealInfo || null,
          wardrobeNotes: editData.wardrobeNotes || null,
          generalNotes: editData.generalNotes || null,
          specialInstructions: editData.specialInstructions || null,
          weatherSummary: editData.weatherSummary || null,
          weatherTemp: editData.weatherTemp || null,
          sunrise: editData.sunrise || null,
          sunset: editData.sunset || null,
          hospitalName: editData.hospitalName || null,
          hospitalAddress: editData.hospitalAddress || null,
          hospitalPhone: editData.hospitalPhone || null,
          hospitalDistance: editData.hospitalDistance || null,
          wifiNetwork: editData.wifiNetwork || null,
          wifiPassword: editData.wifiPassword || null,
          fileTransferMethod: editData.fileTransferMethod || null,
          fileTransferLink: editData.fileTransferLink || null,
          brandRepName: editData.brandRepName || null,
          brandRepPhone: editData.brandRepPhone || null,
          socialCoordinatorName: editData.socialCoordinatorName || null,
          socialCoordinatorPhone: editData.socialCoordinatorPhone || null,
          complianceContactName: editData.complianceContactName || null,
          complianceContactPhone: editData.complianceContactPhone || null,
          embargoNotes: editData.embargoNotes || null,
          approvedHashtags: editData.approvedHashtags || null,
          postingProtocol: editData.postingProtocol || null,
          productStagingLead: editData.productStagingLead || null,
        }),
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "The talent call sheet could not be updated. Try again.",
          ),
        );
      }

      const updated = await res.json();
      setCallSheet((prev) =>
        prev
          ? {
              ...prev,
              shootDate: updated.shootDate,
              generalCallTime: updated.generalCallTime,
              wrapTime: updated.wrapTime,
              locationId: updated.locationId,
              locationName: updated.locationName,
              locationAddress: updated.locationAddress,
              talentEntrance: updated.talentEntrance,
              parkingNotes: updated.parkingNotes,
              holdingLocation: updated.holdingLocation,
              mealInfo: updated.mealInfo,
              wardrobeNotes: updated.wardrobeNotes,
              generalNotes: updated.generalNotes,
              specialInstructions: updated.specialInstructions,
              weatherSummary: updated.weatherSummary,
              weatherTemp: updated.weatherTemp,
              sunrise: updated.sunrise,
              sunset: updated.sunset,
              hospitalName: updated.hospitalName,
              hospitalAddress: updated.hospitalAddress,
              hospitalPhone: updated.hospitalPhone,
              hospitalDistance: updated.hospitalDistance,
              wifiNetwork: updated.wifiNetwork,
              wifiPassword: updated.wifiPassword,
              fileTransferMethod: updated.fileTransferMethod,
              fileTransferLink: updated.fileTransferLink,
              brandRepName: updated.brandRepName,
              brandRepPhone: updated.brandRepPhone,
              socialCoordinatorName: updated.socialCoordinatorName,
              socialCoordinatorPhone: updated.socialCoordinatorPhone,
              complianceContactName: updated.complianceContactName,
              complianceContactPhone: updated.complianceContactPhone,
              embargoNotes: updated.embargoNotes,
              approvedHashtags: updated.approvedHashtags,
              postingProtocol: updated.postingProtocol,
              productStagingLead: updated.productStagingLead,
            }
          : prev,
      );
      setEditing(false);
    } catch (err) {
      setEditError(
        displayErrorMessage(
          err,
          "The talent call sheet could not be updated. Try again.",
        ),
      );
    } finally {
      setEditSaving(false);
    }
  }

  // ── Weather fetch ──
  async function fetchWeather() {
    const locName = editData.locationName.trim();
    const locAddress = editData.locationAddress.trim();
    if (!locName && !locAddress) {
      setWeatherError("Enter a location first");
      return;
    }
    setWeatherError("");
    setWeatherLoading(true);

    try {
      // Geocode via Nominatim (handles addresses, "City, TX", venue names)
      // Try address first (most reliable), fall back to location name
      const queries = [locAddress, locName].filter(Boolean);
      let latitude: number | null = null;
      let longitude: number | null = null;
      // A non-ok geocode used to fall through the Array.isArray guard and land
      // on "Couldn't find location", which blames the producer's address for a
      // geocoder that was down. Two different facts, two different sentences.
      let geocoderFailed = false;

      for (const query of queries) {
        const geoRes = await fetch(
          `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1`,
          // PE seam: neutral user agent, no tenant brand literal.
          { headers: { "User-Agent": "ProductionEngine-Admin" } },
        );
        if (!geoRes.ok) {
          geocoderFailed = true;
          continue;
        }
        const geoData = await geoRes.json();
        if (Array.isArray(geoData) && geoData.length > 0) {
          latitude = parseFloat(geoData[0].lat);
          longitude = parseFloat(geoData[0].lon);
          break;
        }
      }

      if (latitude === null || longitude === null) {
        setWeatherError(
          geocoderFailed
            ? "Location lookup is unavailable. Enter the weather by hand."
            : "Couldn't find location",
        );
        return;
      }

      const shootDate = editData.shootDate;
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const shoot = new Date(shootDate);
      const diffDays = Math.floor(
        (shoot.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
      );
      if (diffDays > 16) {
        setWeatherError("Forecast not available yet (beyond 16-day range)");
        return;
      }

      const wxRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&daily=temperature_2m_max,temperature_2m_min,weather_code,sunrise,sunset&timezone=${encodeURIComponent(workspaceTimeZone)}&start_date=${shootDate}&end_date=${shootDate}`,
      );
      if (!wxRes.ok) {
        setWeatherError("Weather fetch failed");
        return;
      }
      const wxData = await wxRes.json();
      if (!wxData.daily || !wxData.daily.temperature_2m_max?.length) {
        setWeatherError("Weather fetch failed");
        return;
      }

      const wmoCode: number = wxData.daily.weather_code[0];
      const tempMaxC: number = wxData.daily.temperature_2m_max[0];
      const tempMinC: number = wxData.daily.temperature_2m_min[0];
      const sunriseStr: string = wxData.daily.sunrise[0];
      const sunsetStr: string = wxData.daily.sunset[0];

      const cToF = (c: number) => Math.round((c * 9) / 5 + 32);
      const summary = wmoDescription(wmoCode);
      const tempStr = `High: ${cToF(tempMaxC)}°F / Low: ${cToF(tempMinC)}°F`;

      function extractTime(dtStr: string): string {
        const timePart = dtStr.split("T")[1];
        if (!timePart) return dtStr;
        return formatTime(timePart) ?? dtStr;
      }

      const newWeatherData = {
        weatherSummary: summary,
        weatherTemp: tempStr,
        sunrise: extractTime(sunriseStr),
        sunset: extractTime(sunsetStr),
      };

      setEditData((d) => ({ ...d, ...newWeatherData }));

      // Also save to the call sheet immediately. The status went unchecked
      // here, so a producer who auto-fetched and then closed the panel without
      // saving believed the sheet carried a forecast it never took. Reported on
      // its own channel: the lookup succeeded, only the write failed, so
      // weatherError would name the wrong step.
      const weatherSaveFailure =
        "Could not save the weather to the call sheet. The values are still in the form; save the sheet to keep them.";
      try {
        const saveRes = await fetch(`/api/production/talent-callsheets/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(newWeatherData),
        });
        if (!saveRes.ok) toast.error(weatherSaveFailure);
      } catch {
        toast.error(weatherSaveFailure);
      }
    } catch {
      setWeatherError("Weather fetch failed");
    } finally {
      setWeatherLoading(false);
    }
  }

  // ── Add talent via CastSelector ──
  async function handleCastSelectMultiple(members: CastMemberOption[]) {
    if (members.length === 0 || !callSheet) return;
    setAddTalentError("");

    try {
      const payload = members.map((m) => ({
        castMemberId: m.id,
        name: m.name,
        callTime:
          toTimeInputValue(callSheet.generalCallTime) ||
          callSheet.generalCallTime,
      }));

      const res = await fetch(
        `/api/production/talent-callsheets/${id}/talent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setAddTalentError(body.error || "Failed to add talent");
        return;
      }

      const result = await res.json();
      const newCalls: TalentCallEntry[] = Array.isArray(result)
        ? result
        : [result];
      setCallSheet((prev) =>
        prev
          ? {
              ...prev,
              talentCalls: [...prev.talentCalls, ...newCalls].sort((a, b) =>
                a.callTime.localeCompare(b.callTime),
              ),
            }
          : prev,
      );
    } catch {
      setAddTalentError("Failed to add talent");
    } finally {
      setShowCastSelector(false);
    }
  }

  // ── Apply project cast ──
  async function handleApplyCast() {
    setApplyingCast(true);
    setApplyResult(null);
    try {
      const res = await fetch(
        `/api/production/talent-callsheets/${id}/apply-cast`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setApplyResult(`Error: ${data.error || "Apply failed"}`);
      } else {
        setApplyResult(
          `Added ${data.added} talent member${data.added !== 1 ? "s" : ""}${
            data.skipped > 0 ? ` (${data.skipped} already on sheet)` : ""
          }`,
        );
        // Refresh the talent list. The cast was applied, so this is the one
        // failure on the page that must not read as a failed apply: a silent
        // non-ok left "Added 3 talent members" sitting above a list that did
        // not contain them, which reads as the write having half-landed.
        const refreshRes = await fetch(
          `/api/production/talent-callsheets/${id}`,
        );
        if (refreshRes.ok) {
          const refreshed = await refreshRes.json();
          setCallSheet(refreshed);
        } else {
          toast.error(
            "The talent was added. The list below could not be refreshed; reload the page to see it.",
          );
        }
      }
    } catch {
      setApplyResult("Error: Apply failed");
    } finally {
      setApplyingCast(false);
    }
  }

  // ── Inline edit talent ──
  function startEditTalent(tc: TalentCallEntry) {
    setEditingTalentId(tc.id);
    setEditTalentData({
      callTime: toTimeInputValue(tc.callTime),
      hmuTime: toTimeInputValue(tc.hmuTime),
      wardrobeTime: toTimeInputValue(tc.wardrobeTime),
      onSetTime: toTimeInputValue(tc.onSetTime),
      scenes: tc.scenes ?? "",
      notes: tc.notes ?? "",
      characterName: tc.characterName ?? "",
      contentCaptureStart: toTimeInputValue(tc.contentCaptureStart),
      contentCaptureEnd: toTimeInputValue(tc.contentCaptureEnd),
      contentCaptureLocation: tc.contentCaptureLocation ?? "",
      contentCaptureCrewSupport: tc.contentCaptureCrewSupport ?? "",
      contentCaptureNotes: tc.contentCaptureNotes ?? "",
      onSetLiaison: tc.onSetLiaison ?? "",
      onSetLiaisonPhone: tc.onSetLiaisonPhone ?? "",
      realTimePostingAllowed: tc.realTimePostingAllowed ?? false,
      draftSubmissionDeadline: tc.draftSubmissionDeadline ?? "",
    });
  }

  async function saveTalentEdit(tcId: string) {
    setSavingTalent(true);
    try {
      const res = await fetch(
        `/api/production/talent-callsheets/${id}/talent/${tcId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            callTime: editTalentData.callTime,
            hmuTime: editTalentData.hmuTime || null,
            wardrobeTime: editTalentData.wardrobeTime || null,
            onSetTime: editTalentData.onSetTime || null,
            scenes: editTalentData.scenes || null,
            notes: editTalentData.notes || null,
            characterName: editTalentData.characterName || null,
            contentCaptureStart: editTalentData.contentCaptureStart || null,
            contentCaptureEnd: editTalentData.contentCaptureEnd || null,
            contentCaptureLocation:
              editTalentData.contentCaptureLocation || null,
            contentCaptureCrewSupport:
              editTalentData.contentCaptureCrewSupport || null,
            contentCaptureNotes: editTalentData.contentCaptureNotes || null,
            onSetLiaison: editTalentData.onSetLiaison || null,
            onSetLiaisonPhone: editTalentData.onSetLiaisonPhone || null,
            realTimePostingAllowed: editTalentData.realTimePostingAllowed,
            draftSubmissionDeadline:
              editTalentData.draftSubmissionDeadline || null,
          }),
        },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not save this talent row. Try again."),
        );
      }
      const updated = await res.json();
      setCallSheet((prev) =>
        prev
          ? {
              ...prev,
              talentCalls: prev.talentCalls
                .map((tc) => (tc.id === tcId ? { ...tc, ...updated } : tc))
                .sort((a, b) => a.callTime.localeCompare(b.callTime)),
            }
          : prev,
      );
    } catch (err) {
      // The editor closes either way and the row falls back to the stored call
      // times, so without this the producer reads the old times as the ones
      // they just typed.
      toast.error(
        displayErrorMessage(err, "Could not save this talent row. Try again."),
      );
    } finally {
      setSavingTalent(false);
      setEditingTalentId(null);
    }
  }

  // ── Remove talent ──
  async function handleRemoveTalent(tcId: string) {
    if (
      !(await confirm({
        message: "Remove this talent from the call sheet?",
        destructive: true,
      }))
    )
      return;
    try {
      const res = await fetch(
        `/api/production/talent-callsheets/${id}/talent/${tcId}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "Could not remove that talent from the call sheet. Try again.",
          ),
        );
      }
      setCallSheet((prev) =>
        prev
          ? {
              ...prev,
              talentCalls: prev.talentCalls.filter((tc) => tc.id !== tcId),
            }
          : prev,
      );
    } catch (err) {
      toast.error(
        displayErrorMessage(
          err,
          "Could not remove that talent from the call sheet. Try again.",
        ),
      );
    }
  }

  // ── Share link ──
  const [showSharePanel, setShowSharePanel] = useState(false);

  // ── Send to talent ──
  async function handleSendToTalent() {
    setSending(true);
    setSendResult(null);
    try {
      const res = await fetch(`/api/production/talent-callsheets/${id}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSendResult(`Error: ${data.error || "Send failed"}`);
      } else {
        setSendResult(
          `Sent to ${data.sent} talent${data.sent !== 1 ? " members" : ""}${
            data.skipped > 0 ? ` (${data.skipped} skipped - no email)` : ""
          }`,
        );
      }
    } catch {
      setSendResult("Error: Network failure. Try again.");
    } finally {
      setSending(false);
    }
  }

  // ── Delete ──
  async function handleDelete() {
    if (
      !(await confirm({
        message:
          "Delete this talent call sheet? This will also remove all talent calls. This cannot be undone.",
        destructive: true,
      }))
    )
      return;
    try {
      const res = await fetch(`/api/production/talent-callsheets/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "Could not delete this talent call sheet. Try again.",
          ),
        );
      }
      router.push(`/app/production/projects/${projectIdParam}?tab=cast`);
      router.refresh();
    } catch (err) {
      // A failed delete leaves the producer on the page they just confirmed
      // deleting, which on its own looks like the confirm button missed.
      toast.error(
        displayErrorMessage(
          err,
          "Could not delete this talent call sheet. Try again.",
        ),
      );
    }
  }

  // ── Loading states ──

  if (loading) {
    return (
      <div className="p-6 text-center">
        <p className="text-muted text-sm">Loading...</p>
      </div>
    );
  }

  // Ahead of the not-found branch on purpose: a failed request is not a missing
  // call sheet, and the producer needs a way back to the same sheet.
  if (loadError) {
    return (
      <div className="p-6 space-y-4">
        <LoadFailureNotice
          what="this talent call sheet"
          detail={loadError}
          onRetry={() => void load()}
        />
        <Link
          href={`/app/production/projects/${projectIdParam}?tab=cast`}
          className="text-steel hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
        >
          Back to Talent Call Sheets
        </Link>
      </div>
    );
  }

  if (notFound || !callSheet) {
    return (
      <div className="p-6 text-center space-y-4">
        <p className="text-muted text-sm">Talent call sheet not found.</p>
        <Link
          href={`/app/production/projects/${projectIdParam}?tab=cast`}
          className="text-steel hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
        >
          Back to Talent Call Sheets
        </Link>
      </div>
    );
  }

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const labelClasses =
    "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";

  function renderEditForm() {
    if (!callSheet) return null;

    return (
      <form onSubmit={handleEditSave} className="space-y-6">
        <details className="open:space-y-4" open>
          <summary className="form-band">Day Info</summary>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-shoot-date"
                className={labelClasses}
              >
                Shoot Date
              </label>
              <input
                id="talent-call-sheet-detail-client-shoot-date"
                type="date"
                value={editData.shootDate}
                onChange={(e) =>
                  setEditData((d) => ({ ...d, shootDate: e.target.value }))
                }
                className={inputClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-general-call-time"
                className={labelClasses}
              >
                General Call Time
              </label>
              <input
                id="talent-call-sheet-detail-client-general-call-time"
                type="time"
                value={editData.generalCallTime}
                onChange={(e) =>
                  setEditData((d) => ({
                    ...d,
                    generalCallTime: e.target.value,
                  }))
                }
                className={inputClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-wrap-time"
                className={labelClasses}
              >
                Wrap Time
              </label>
              <input
                id="talent-call-sheet-detail-client-wrap-time"
                type="time"
                value={editData.wrapTime}
                onChange={(e) =>
                  setEditData((d) => ({ ...d, wrapTime: e.target.value }))
                }
                className={inputClasses}
              />
            </div>
          </div>
        </details>

        <details className="open:space-y-4">
          <summary className="form-band">Location</summary>
          <div className="space-y-3">
            <LocationSelector
              projectId={callSheet.projectId}
              selectedLocationId={editData.locationId}
              fallbackName={editData.locationName || null}
              fallbackAddress={editData.locationAddress || null}
              onChange={(locationId, name, address) => {
                setEditData((d) => ({
                  ...d,
                  locationId,
                  locationName: name,
                  locationAddress: address,
                }));
              }}
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="talent-call-sheet-detail-client-talent-entrance"
                  className={labelClasses}
                >
                  Talent Entrance
                </label>
                <input
                  id="talent-call-sheet-detail-client-talent-entrance"
                  type="text"
                  value={editData.talentEntrance}
                  onChange={(e) =>
                    setEditData((d) => ({
                      ...d,
                      talentEntrance: e.target.value,
                    }))
                  }
                  className={inputClasses}
                />
              </div>
              <div>
                <label
                  htmlFor="talent-call-sheet-detail-client-parking-notes"
                  className={labelClasses}
                >
                  Parking Notes
                </label>
                <input
                  id="talent-call-sheet-detail-client-parking-notes"
                  type="text"
                  value={editData.parkingNotes}
                  onChange={(e) =>
                    setEditData((d) => ({ ...d, parkingNotes: e.target.value }))
                  }
                  className={inputClasses}
                />
              </div>
              <div>
                <label
                  htmlFor="talent-call-sheet-detail-client-holding-location"
                  className={labelClasses}
                >
                  Holding Location
                </label>
                <input
                  id="talent-call-sheet-detail-client-holding-location"
                  type="text"
                  value={editData.holdingLocation}
                  onChange={(e) =>
                    setEditData((d) => ({
                      ...d,
                      holdingLocation: e.target.value,
                    }))
                  }
                  className={inputClasses}
                />
              </div>
            </div>
          </div>
        </details>

        <details className="open:space-y-4">
          <summary className="form-band">Weather</summary>
          <div className="flex items-center justify-end mb-3 gap-3 flex-wrap">
            <button
              type="button"
              onClick={fetchWeather}
              disabled={weatherLoading}
              className="text-[10px] uppercase tracking-widest text-steel hover:text-white font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
            >
              {weatherLoading ? "Fetching..." : "Auto-fetch"}
            </button>
          </div>
          {weatherError && (
            <p className="text-red-400 text-xs mb-3 uppercase tracking-widest font-[family-name:var(--font-heading)]">
              {weatherError}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-weather-summary"
                className={labelClasses}
              >
                Weather Summary
              </label>
              <input
                id="talent-call-sheet-detail-client-weather-summary"
                type="text"
                value={editData.weatherSummary}
                onChange={(e) =>
                  setEditData((d) => ({
                    ...d,
                    weatherSummary: e.target.value,
                  }))
                }
                className={inputClasses}
                placeholder="e.g. Partly cloudy"
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-temperature"
                className={labelClasses}
              >
                Temperature
              </label>
              <input
                id="talent-call-sheet-detail-client-temperature"
                type="text"
                value={editData.weatherTemp}
                onChange={(e) =>
                  setEditData((d) => ({ ...d, weatherTemp: e.target.value }))
                }
                className={inputClasses}
                placeholder="High: 78°F / Low: 62°F"
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-sunrise"
                className={labelClasses}
              >
                Sunrise
              </label>
              <input
                id="talent-call-sheet-detail-client-sunrise"
                type="text"
                value={editData.sunrise}
                onChange={(e) =>
                  setEditData((d) => ({ ...d, sunrise: e.target.value }))
                }
                className={inputClasses}
                placeholder="6:45 AM"
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-sunset"
                className={labelClasses}
              >
                Sunset
              </label>
              <input
                id="talent-call-sheet-detail-client-sunset"
                type="text"
                value={editData.sunset}
                onChange={(e) =>
                  setEditData((d) => ({ ...d, sunset: e.target.value }))
                }
                className={inputClasses}
                placeholder="7:30 PM"
              />
            </div>
          </div>
        </details>

        <details className="open:space-y-4">
          <summary className="form-band">Logistics</summary>
          <div className="space-y-3">
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-meal-info"
                className={labelClasses}
              >
                Meal Info
              </label>
              <textarea
                id="talent-call-sheet-detail-client-meal-info"
                value={editData.mealInfo}
                onChange={(e) =>
                  setEditData((d) => ({ ...d, mealInfo: e.target.value }))
                }
                rows={2}
                className={inputClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-wardrobe-notes"
                className={labelClasses}
              >
                Wardrobe Notes
              </label>
              <input
                id="talent-call-sheet-detail-client-wardrobe-notes"
                type="text"
                value={editData.wardrobeNotes}
                onChange={(e) =>
                  setEditData((d) => ({ ...d, wardrobeNotes: e.target.value }))
                }
                className={inputClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-general-notes"
                className={labelClasses}
              >
                General Notes
              </label>
              <textarea
                id="talent-call-sheet-detail-client-general-notes"
                value={editData.generalNotes}
                onChange={(e) =>
                  setEditData((d) => ({ ...d, generalNotes: e.target.value }))
                }
                rows={3}
                className={inputClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-special-instructions"
                className={labelClasses}
              >
                Special Instructions
              </label>
              <textarea
                id="talent-call-sheet-detail-client-special-instructions"
                value={editData.specialInstructions}
                onChange={(e) =>
                  setEditData((d) => ({
                    ...d,
                    specialInstructions: e.target.value,
                  }))
                }
                rows={3}
                className={inputClasses}
              />
            </div>
          </div>
        </details>

        <details className="open:space-y-4">
          <summary className="form-band">Nearest Hospital</summary>
          <div className="flex items-center gap-3 mb-3 flex-wrap">
            <button
              type="button"
              onClick={handleImportHospital}
              disabled={importingHospital}
              className="text-[10px] uppercase tracking-widest border border-steel text-steel hover:bg-steel hover:text-black px-3 py-1.5 rounded transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {importingHospital
                ? "Importing..."
                : "Import Hospital from Safety"}
            </button>
            {importHospitalResult && (
              <span
                className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${importHospitalResult.startsWith("Error") ? "text-red-400" : "text-[#44cc88]"}`}
              >
                {importHospitalResult}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-hospital-name"
                className={labelClasses}
              >
                Hospital Name
              </label>
              <input
                id="talent-call-sheet-detail-client-hospital-name"
                type="text"
                value={editData.hospitalName}
                onChange={(e) =>
                  setEditData((d) => ({ ...d, hospitalName: e.target.value }))
                }
                className={inputClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-hospital-address"
                className={labelClasses}
              >
                Hospital Address
              </label>
              <input
                id="talent-call-sheet-detail-client-hospital-address"
                type="text"
                value={editData.hospitalAddress}
                onChange={(e) =>
                  setEditData((d) => ({
                    ...d,
                    hospitalAddress: e.target.value,
                  }))
                }
                className={inputClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-hospital-phone"
                className={labelClasses}
              >
                Hospital Phone
              </label>
              <input
                id="talent-call-sheet-detail-client-hospital-phone"
                type="text"
                value={editData.hospitalPhone}
                onChange={(e) =>
                  setEditData((d) => ({ ...d, hospitalPhone: e.target.value }))
                }
                className={inputClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-distance"
                className={labelClasses}
              >
                Distance
              </label>
              <input
                id="talent-call-sheet-detail-client-distance"
                type="text"
                value={editData.hospitalDistance}
                onChange={(e) =>
                  setEditData((d) => ({
                    ...d,
                    hospitalDistance: e.target.value,
                  }))
                }
                className={inputClasses}
                placeholder="e.g. 2.3 miles"
              />
            </div>
          </div>
        </details>

        <details className="open:space-y-4">
          <summary className="form-band">Digital / Connectivity</summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-wi-fi-network"
                className={labelClasses}
              >
                Wi-Fi Network
              </label>
              <input
                id="talent-call-sheet-detail-client-wi-fi-network"
                type="text"
                value={editData.wifiNetwork}
                onChange={(e) =>
                  setEditData((d) => ({ ...d, wifiNetwork: e.target.value }))
                }
                className={inputClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-wi-fi-password"
                className={labelClasses}
              >
                Wi-Fi Password
              </label>
              <input
                id="talent-call-sheet-detail-client-wi-fi-password"
                type="text"
                value={editData.wifiPassword}
                onChange={(e) =>
                  setEditData((d) => ({ ...d, wifiPassword: e.target.value }))
                }
                className={inputClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-file-transfer-method"
                className={labelClasses}
              >
                File Transfer Method
              </label>
              <input
                id="talent-call-sheet-detail-client-file-transfer-method"
                type="text"
                value={editData.fileTransferMethod}
                onChange={(e) =>
                  setEditData((d) => ({
                    ...d,
                    fileTransferMethod: e.target.value,
                  }))
                }
                className={inputClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-file-transfer-link"
                className={labelClasses}
              >
                File Transfer Link
              </label>
              <input
                id="talent-call-sheet-detail-client-file-transfer-link"
                type="text"
                value={editData.fileTransferLink}
                onChange={(e) =>
                  setEditData((d) => ({
                    ...d,
                    fileTransferLink: e.target.value,
                  }))
                }
                className={inputClasses}
              />
            </div>
          </div>
        </details>

        <details className="open:space-y-4">
          <summary className="form-band">Brand / Social Team</summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <ProjectPersonSearchField
                id="talent-call-sheet-detail-client-brand-rep-name"
                label="Brand Rep Name"
                value={editData.brandRepName}
                onChange={(v) =>
                  setEditData((d) => ({ ...d, brandRepName: v }))
                }
                onSelect={(person) =>
                  setEditData((d) => ({
                    ...d,
                    brandRepName: person.displayName,
                  }))
                }
                inputClassName={inputClasses}
                labelClassName={labelClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-brand-rep-phone"
                className={labelClasses}
              >
                Brand Rep Phone
              </label>
              <input
                id="talent-call-sheet-detail-client-brand-rep-phone"
                type="text"
                value={editData.brandRepPhone}
                onChange={(e) =>
                  setEditData((d) => ({ ...d, brandRepPhone: e.target.value }))
                }
                className={inputClasses}
              />
            </div>
            <div>
              <ProjectPersonSearchField
                id="talent-call-sheet-detail-client-social-coordinator"
                label="Social Coordinator"
                value={editData.socialCoordinatorName}
                onChange={(v) =>
                  setEditData((d) => ({
                    ...d,
                    socialCoordinatorName: v,
                  }))
                }
                onSelect={(person) =>
                  setEditData((d) => ({
                    ...d,
                    socialCoordinatorName: person.displayName,
                  }))
                }
                inputClassName={inputClasses}
                labelClassName={labelClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-social-coordinator-phone"
                className={labelClasses}
              >
                Social Coordinator Phone
              </label>
              <input
                id="talent-call-sheet-detail-client-social-coordinator-phone"
                type="text"
                value={editData.socialCoordinatorPhone}
                onChange={(e) =>
                  setEditData((d) => ({
                    ...d,
                    socialCoordinatorPhone: e.target.value,
                  }))
                }
                className={inputClasses}
              />
            </div>
            <div>
              <ProjectPersonSearchField
                id="talent-call-sheet-detail-client-compliance-contact"
                label="Compliance Contact"
                value={editData.complianceContactName}
                onChange={(v) =>
                  setEditData((d) => ({
                    ...d,
                    complianceContactName: v,
                  }))
                }
                onSelect={(person) =>
                  setEditData((d) => ({
                    ...d,
                    complianceContactName: person.displayName,
                  }))
                }
                inputClassName={inputClasses}
                labelClassName={labelClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-compliance-phone"
                className={labelClasses}
              >
                Compliance Phone
              </label>
              <input
                id="talent-call-sheet-detail-client-compliance-phone"
                type="text"
                value={editData.complianceContactPhone}
                onChange={(e) =>
                  setEditData((d) => ({
                    ...d,
                    complianceContactPhone: e.target.value,
                  }))
                }
                className={inputClasses}
              />
            </div>
          </div>
        </details>

        <details className="open:space-y-4">
          <summary className="form-band">Posting Protocol</summary>
          <div className="space-y-3">
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-embargo-notes"
                className={labelClasses}
              >
                Embargo Notes
              </label>
              <textarea
                id="talent-call-sheet-detail-client-embargo-notes"
                value={editData.embargoNotes}
                onChange={(e) =>
                  setEditData((d) => ({ ...d, embargoNotes: e.target.value }))
                }
                rows={2}
                className={inputClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-approved-hashtags"
                className={labelClasses}
              >
                Approved Hashtags
              </label>
              <input
                id="talent-call-sheet-detail-client-approved-hashtags"
                type="text"
                value={editData.approvedHashtags}
                onChange={(e) =>
                  setEditData((d) => ({
                    ...d,
                    approvedHashtags: e.target.value,
                  }))
                }
                className={inputClasses}
              />
            </div>
            <div>
              <label
                htmlFor="talent-call-sheet-detail-client-posting-protocol"
                className={labelClasses}
              >
                Posting Protocol
              </label>
              <textarea
                id="talent-call-sheet-detail-client-posting-protocol"
                value={editData.postingProtocol}
                onChange={(e) =>
                  setEditData((d) => ({
                    ...d,
                    postingProtocol: e.target.value,
                  }))
                }
                rows={3}
                className={inputClasses}
              />
            </div>
          </div>
        </details>

        <details className="open:space-y-4">
          <summary className="form-band">Content Capture</summary>
          <div>
            <ProjectPersonSearchField
              id="talent-call-sheet-detail-client-product-staging-lead"
              label="Product Staging Lead"
              value={editData.productStagingLead}
              onChange={(v) =>
                setEditData((d) => ({
                  ...d,
                  productStagingLead: v,
                }))
              }
              onSelect={(person) =>
                setEditData((d) => ({
                  ...d,
                  productStagingLead: person.displayName,
                }))
              }
              inputClassName={inputClasses}
              labelClassName={labelClasses}
            />
          </div>
        </details>

        {editError && (
          <p className="text-red-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
            {editError}
          </p>
        )}

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={editSaving}
            className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
          >
            {editSaving ? "Saving..." : "Save Changes"}
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-3"
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }

  const existingTalentIds = callSheet.talentCalls
    .filter((tc) => tc.castMemberId)
    .map((tc) => tc.castMemberId as string);

  return (
    <AdminPaperPage width="wide" className="print:hidden">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
        <Link
          href={`/app/production/projects/${projectIdParam}?tab=cast`}
          className="text-muted hover:text-white transition-colors"
        >
          Talent Call Sheets
        </Link>
        <span className="text-muted">/</span>
        <Link
          href={`/app/production/projects/${callSheet.project.id}`}
          className="text-muted hover:text-white transition-colors"
        >
          {callSheet.project.title}
        </Link>
        <span className="text-muted">/</span>
        <span className="text-white">
          {new Date(callSheet.shootDate).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
            timeZone: workspaceTimeZone,
          })}
        </span>
      </div>

      {/* Action bar */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
            {formatDateLong(callSheet.shootDate, workspaceTimeZone)}
          </span>
          <StatusBadge status={callSheet.status} onClick={cycleStatus} />
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => setShowSharePanel(true)}
            className="text-[10px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)] transition-colors px-3 py-1.5 border border-steel rounded hover:bg-steel hover:text-black"
          >
            Share Link
          </button>
          <button
            type="button"
            onClick={() => {
              setShowSendPanel((v) => !v);
              setSendResult(null);
            }}
            className="text-[10px] uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)] transition-colors px-3 py-1.5 border border-card-border rounded hover:border-steel"
          >
            Send to Talent
          </button>
          <button
            type="button"
            onClick={handleDelete}
            className="text-[10px] uppercase tracking-widest text-red-400 hover:text-red-300 font-[family-name:var(--font-heading)] transition-colors px-3 py-1.5"
          >
            Delete
          </button>
        </div>
      </div>

      {/* Send panel */}
      {showSendPanel && (
        <div className="border border-card-border bg-black/40 rounded p-4 space-y-3">
          <p className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Send Talent Call Sheet
          </p>
          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleSendToTalent}
              disabled={sending}
              className="bg-steel text-black px-5 py-2 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {sending ? "Sending..." : "Send"}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSendPanel(false);
                setSendResult(null);
              }}
              className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-2"
            >
              Cancel
            </button>
          </div>
          {sendResult && (
            <p
              className={`text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] ${
                sendResult.startsWith("Error")
                  ? "text-red-400"
                  : "text-[#44cc88]"
              }`}
            >
              {sendResult}
            </p>
          )}
        </div>
      )}

      {/* Distribution worklist: who has confirmed / viewed / bounced. Renders
          nothing until a send exists, so it stays out of the way pre-send. */}
      <TalentCallSheetRecipientStatus talentCallSheetId={callSheet.id} />

      {/* Header card */}
      <div className="dashboard-card">
        <div className="dashboard-card-header flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              {callSheet.project.title}
            </h2>
            {callSheet.scheduleDayId && (
              <Link
                href={`/app/production/projects/${callSheet.projectId}/schedule/${callSheet.scheduleDayId}`}
                className="inline-flex items-center px-2.5 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full transition-opacity hover:opacity-80"
                style={{ backgroundColor: "#44cc8820", color: "#44cc88" }}
              >
                Schedule Day
              </Link>
            )}
          </div>
          <button
            type="button"
            onClick={editing ? () => setEditing(false) : openEdit}
            className="text-[10px] uppercase tracking-widest text-steel hover:text-white font-[family-name:var(--font-heading)] transition-colors"
          >
            {editing ? "Cancel Edit" : "Edit"}
          </button>
        </div>

        <div className="dashboard-card-body">
          {editing ? (
            renderEditForm()
          ) : (
            <>
              {/* Date and Times */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 mb-6">
                <div>
                  <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Shoot Date
                  </span>
                  <p className="text-white text-lg font-[family-name:var(--font-heading)] mt-0.5">
                    {formatDateLong(callSheet.shootDate, workspaceTimeZone)}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    General Call Time
                  </span>
                  <p className="text-white text-lg font-[family-name:var(--font-heading)] mt-0.5">
                    {formatTime(callSheet.generalCallTime)}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Wrap Time
                  </span>
                  <p className="text-white text-lg font-[family-name:var(--font-heading)] mt-0.5">
                    {callSheet.wrapTime
                      ? formatTime(callSheet.wrapTime)
                      : "TBD"}
                  </p>
                </div>
              </div>

              {/* Info grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-6">
                <div className="space-y-4">
                  <InfoRow label="Location" value={callSheet.locationName} />
                  <InfoRow label="Address" value={callSheet.locationAddress} />
                  <InfoRow
                    label="Talent Entrance"
                    value={callSheet.talentEntrance}
                  />
                  <InfoRow
                    label="Holding Location"
                    value={callSheet.holdingLocation}
                  />
                  <InfoRow label="Parking" value={callSheet.parkingNotes} />
                </div>
                <div className="space-y-4">
                  <InfoRow label="Meals" value={callSheet.mealInfo} />
                  <InfoRow label="Wardrobe" value={callSheet.wardrobeNotes} />
                  <InfoRow label="Weather" value={callSheet.weatherSummary} />
                  <InfoRow label="Temperature" value={callSheet.weatherTemp} />
                  <div className="flex gap-8">
                    {callSheet.sunrise && (
                      <div>
                        <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                          Sunrise
                        </span>
                        <p className="text-chrome text-sm mt-0.5">
                          {formatTime(callSheet.sunrise)}
                        </p>
                      </div>
                    )}
                    {callSheet.sunset && (
                      <div>
                        <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                          Sunset
                        </span>
                        <p className="text-chrome text-sm mt-0.5">
                          {formatTime(callSheet.sunset)}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Hospital */}
              {callSheet.hospitalName && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-4 border-t border-card-border/50 mb-6">
                  <InfoRow
                    label="Nearest Hospital"
                    value={callSheet.hospitalName}
                  />
                  <InfoRow
                    label="Hospital Address"
                    value={callSheet.hospitalAddress}
                  />
                  <InfoRow
                    label="Hospital Phone"
                    value={callSheet.hospitalPhone}
                  />
                  <InfoRow
                    label="Distance"
                    value={callSheet.hospitalDistance}
                  />
                </div>
              )}

              {/* Wi-Fi + File Transfer */}
              {(callSheet.wifiNetwork || callSheet.fileTransferMethod) && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-4 border-t border-card-border/50 mb-6">
                  <InfoRow
                    label="Wi-Fi Network"
                    value={callSheet.wifiNetwork}
                  />
                  <InfoRow
                    label="Wi-Fi Password"
                    value={callSheet.wifiPassword}
                  />
                  <InfoRow
                    label="File Transfer"
                    value={callSheet.fileTransferMethod}
                  />
                  <InfoRow
                    label="Transfer Link"
                    value={callSheet.fileTransferLink}
                  />
                </div>
              )}

              {/* Brand / Social Team */}
              {(callSheet.brandRepName ||
                callSheet.socialCoordinatorName ||
                callSheet.complianceContactName) && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-card-border/50 mb-6">
                  <div className="space-y-1">
                    <InfoRow label="Brand Rep" value={callSheet.brandRepName} />
                    <InfoRow
                      label="Brand Rep Phone"
                      value={callSheet.brandRepPhone}
                    />
                  </div>
                  <div className="space-y-1">
                    <InfoRow
                      label="Social Coordinator"
                      value={callSheet.socialCoordinatorName}
                    />
                    <InfoRow
                      label="Social Coordinator Phone"
                      value={callSheet.socialCoordinatorPhone}
                    />
                  </div>
                  <div className="space-y-1">
                    <InfoRow
                      label="Compliance Contact"
                      value={callSheet.complianceContactName}
                    />
                    <InfoRow
                      label="Compliance Phone"
                      value={callSheet.complianceContactPhone}
                    />
                  </div>
                </div>
              )}

              {/* Posting Protocol: highlighted in amber */}
              {(callSheet.embargoNotes ||
                callSheet.approvedHashtags ||
                callSheet.postingProtocol) && (
                <div
                  className="pt-4 border-t border-card-border/50 mb-6 p-4 rounded"
                  style={{
                    backgroundColor: "#F5A62310",
                    borderLeft: "3px solid #F5A623",
                  }}
                >
                  <p
                    className="text-[10px] uppercase tracking-widest mb-3 font-[family-name:var(--font-heading)]"
                    style={{ color: "#F5A623" }}
                  >
                    Posting Protocol
                  </p>
                  <div className="space-y-3">
                    <InfoRow
                      label="Embargo Notes"
                      value={callSheet.embargoNotes}
                    />
                    <InfoRow
                      label="Approved Hashtags"
                      value={callSheet.approvedHashtags}
                    />
                    <InfoRow
                      label="Protocol"
                      value={callSheet.postingProtocol}
                    />
                  </div>
                </div>
              )}

              {/* Content Capture Lead */}
              {callSheet.productStagingLead && (
                <div className="pt-4 border-t border-card-border/50">
                  <InfoRow
                    label="Product Staging Lead"
                    value={callSheet.productStagingLead}
                  />
                </div>
              )}

              {/* Notes */}
              {(callSheet.generalNotes || callSheet.specialInstructions) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-card-border/50">
                  <InfoRow
                    label="General Notes"
                    value={callSheet.generalNotes}
                  />
                  <InfoRow
                    label="Special Instructions"
                    value={callSheet.specialInstructions}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Talent Section */}
      <div className="dashboard-card">
        <div className="dashboard-card-header flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Talent ({callSheet.talentCalls.length})
          </h2>
          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleApplyCast}
              disabled={applyingCast}
              className="text-[10px] uppercase tracking-widest border border-card-border text-muted hover:text-white px-3 py-1.5 rounded transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {applyingCast ? "Applying..." : "Apply Project Cast"}
            </button>
            <button
              type="button"
              onClick={() => setShowCastSelector(true)}
              className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded hover:bg-white transition-colors font-[family-name:var(--font-heading)]"
            >
              + Add Talent
            </button>
          </div>
        </div>

        {applyResult && (
          <div className="px-4 py-2 border-b border-card-border/50">
            <p
              className={`text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] ${
                applyResult.startsWith("Error")
                  ? "text-red-400"
                  : "text-[#44cc88]"
              }`}
            >
              {applyResult}
            </p>
          </div>
        )}

        {addTalentError && (
          <div className="px-4 py-2 border-b border-card-border/50">
            <p className="text-red-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
              {addTalentError}
            </p>
          </div>
        )}

        <div className="dashboard-card-body p-0">
          {callSheet.talentCalls.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-muted text-sm">No talent assigned yet.</p>
              <button
                type="button"
                onClick={() => setShowCastSelector(true)}
                className="mt-3 text-steel hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
              >
                Add talent from cast roster
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-card-border">
                    <th
                      scope="col"
                      className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3"
                    >
                      Name
                    </th>
                    <th
                      scope="col"
                      className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden md:table-cell"
                    >
                      Character
                    </th>
                    <th
                      scope="col"
                      className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden lg:table-cell"
                    >
                      Role Type
                    </th>
                    <th
                      scope="col"
                      className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3"
                    >
                      Call
                    </th>
                    <th
                      scope="col"
                      className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden sm:table-cell"
                    >
                      H&MU
                    </th>
                    <th
                      scope="col"
                      className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden sm:table-cell"
                    >
                      Wardrobe
                    </th>
                    <th
                      scope="col"
                      className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden sm:table-cell"
                    >
                      On Set
                    </th>
                    <th
                      scope="col"
                      className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden lg:table-cell"
                    >
                      Scenes
                    </th>
                    <th
                      scope="col"
                      className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden lg:table-cell"
                    >
                      Content Capture
                    </th>
                    <th
                      scope="col"
                      className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden xl:table-cell"
                    >
                      Notes
                    </th>
                    <th scope="col" className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {callSheet.talentCalls.map((tc) =>
                    editingTalentId === tc.id ? (
                      // ── Inline edit: full-width expanded row ──
                      <tr
                        key={`edit-${tc.id}`}
                        className="border-b border-card-border/50 bg-white/[0.01]"
                      >
                        <td colSpan={99} className="px-4 py-3">
                          {/* Row 1: schedule fields */}
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
                            <div>
                              <label
                                htmlFor="talent-call-sheet-detail-client-character"
                                className="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              >
                                Character
                              </label>
                              <input
                                id="talent-call-sheet-detail-client-character"
                                type="text"
                                value={editTalentData.characterName}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    characterName: e.target.value,
                                  }))
                                }
                                placeholder="Character name"
                                className="w-full bg-black/60 border border-card-border text-white text-xs px-3 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="talent-call-sheet-detail-client-call-time"
                                className="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              >
                                Call Time
                              </label>
                              <input
                                id="talent-call-sheet-detail-client-call-time"
                                type="time"
                                value={editTalentData.callTime}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    callTime: e.target.value,
                                  }))
                                }
                                className="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="talent-call-sheet-detail-client-h-mu-time"
                                className="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              >
                                H&amp;MU Time
                              </label>
                              <input
                                id="talent-call-sheet-detail-client-h-mu-time"
                                type="time"
                                value={editTalentData.hmuTime}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    hmuTime: e.target.value,
                                  }))
                                }
                                className="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="talent-call-sheet-detail-client-wardrobe-time"
                                className="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              >
                                Wardrobe Time
                              </label>
                              <input
                                id="talent-call-sheet-detail-client-wardrobe-time"
                                type="time"
                                value={editTalentData.wardrobeTime}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    wardrobeTime: e.target.value,
                                  }))
                                }
                                className="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="talent-call-sheet-detail-client-on-set-time"
                                className="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              >
                                On Set Time
                              </label>
                              <input
                                id="talent-call-sheet-detail-client-on-set-time"
                                type="time"
                                value={editTalentData.onSetTime}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    onSetTime: e.target.value,
                                  }))
                                }
                                className="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="talent-call-sheet-detail-client-scenes"
                                className="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              >
                                Scenes
                              </label>
                              <input
                                id="talent-call-sheet-detail-client-scenes"
                                type="text"
                                value={editTalentData.scenes}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    scenes: e.target.value,
                                  }))
                                }
                                placeholder="e.g. 1, 3, 5"
                                className="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label
                                htmlFor="talent-call-sheet-detail-client-notes"
                                className="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              >
                                Notes
                              </label>
                              <input
                                id="talent-call-sheet-detail-client-notes"
                                type="text"
                                value={editTalentData.notes}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    notes: e.target.value,
                                  }))
                                }
                                placeholder="Notes"
                                className="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                              />
                            </div>
                          </div>

                          {/* Row 2: Content Capture & Posting sub-section */}
                          <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-2 border-t border-card-border/30 pt-3">
                            Content Capture &amp; Posting
                          </p>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            <div>
                              <label
                                htmlFor="talent-call-sheet-detail-client-content-capture-start"
                                className="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              >
                                Content Capture Start
                              </label>
                              <input
                                id="talent-call-sheet-detail-client-content-capture-start"
                                type="text"
                                value={editTalentData.contentCaptureStart}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    contentCaptureStart: e.target.value,
                                  }))
                                }
                                placeholder="e.g. 09:00"
                                className="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="talent-call-sheet-detail-client-content-capture-end"
                                className="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              >
                                Content Capture End
                              </label>
                              <input
                                id="talent-call-sheet-detail-client-content-capture-end"
                                type="text"
                                value={editTalentData.contentCaptureEnd}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    contentCaptureEnd: e.target.value,
                                  }))
                                }
                                placeholder="e.g. 11:00"
                                className="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="talent-call-sheet-detail-client-capture-location"
                                className="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              >
                                Capture Location
                              </label>
                              <input
                                id="talent-call-sheet-detail-client-capture-location"
                                type="text"
                                value={editTalentData.contentCaptureLocation}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    contentCaptureLocation: e.target.value,
                                  }))
                                }
                                placeholder="Room / area"
                                className="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="talent-call-sheet-detail-client-crew-support"
                                className="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              >
                                Crew Support
                              </label>
                              <input
                                id="talent-call-sheet-detail-client-crew-support"
                                type="text"
                                value={editTalentData.contentCaptureCrewSupport}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    contentCaptureCrewSupport: e.target.value,
                                  }))
                                }
                                placeholder="e.g. 1 DP, 1 AC"
                                className="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="talent-call-sheet-detail-client-capture-notes"
                                className="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              >
                                Capture Notes
                              </label>
                              <input
                                id="talent-call-sheet-detail-client-capture-notes"
                                type="text"
                                value={editTalentData.contentCaptureNotes}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    contentCaptureNotes: e.target.value,
                                  }))
                                }
                                placeholder="Additional notes"
                                className="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                              />
                            </div>
                            <div>
                              <ProjectPersonSearchField
                                id="talent-call-sheet-detail-client-on-set-liaison"
                                label="On-Set Liaison"
                                value={editTalentData.onSetLiaison}
                                onChange={(v) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    onSetLiaison: v,
                                  }))
                                }
                                onSelect={(person) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    onSetLiaison: person.displayName,
                                  }))
                                }
                                placeholder="Liaison name"
                                inputClassName="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                                labelClassName="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="talent-call-sheet-detail-client-liaison-phone"
                                className="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              >
                                Liaison Phone
                              </label>
                              <input
                                id="talent-call-sheet-detail-client-liaison-phone"
                                type="text"
                                value={editTalentData.onSetLiaisonPhone}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    onSetLiaisonPhone: e.target.value,
                                  }))
                                }
                                placeholder="(555) 000-0000"
                                className="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="talent-call-sheet-detail-client-draft-deadline"
                                className="block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-1"
                              >
                                Draft Deadline
                              </label>
                              <input
                                id="talent-call-sheet-detail-client-draft-deadline"
                                type="text"
                                value={editTalentData.draftSubmissionDeadline}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    draftSubmissionDeadline: e.target.value,
                                  }))
                                }
                                placeholder="e.g. 48 hrs after shoot"
                                className="w-full bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                              />
                            </div>
                          </div>
                          <div className="mt-3 flex items-center justify-between flex-wrap gap-3">
                            <label className="flex items-center gap-2 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={editTalentData.realTimePostingAllowed}
                                onChange={(e) =>
                                  setEditTalentData((d) => ({
                                    ...d,
                                    realTimePostingAllowed: e.target.checked,
                                  }))
                                }
                                className="accent-steel w-3.5 h-3.5"
                              />
                              <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                                Real-time Posting Allowed
                              </span>
                            </label>
                            <div className="flex gap-3">
                              <button
                                type="button"
                                onClick={() => saveTalentEdit(tc.id)}
                                disabled={savingTalent}
                                className="text-[#44cc88] text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] hover:opacity-80 transition-opacity disabled:opacity-50"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTalentId(null)}
                                className="text-muted text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] hover:text-white transition-colors"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      // ── Normal row ──
                      <tr
                        key={tc.id}
                        className="border-b border-card-border/50 hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="px-4 py-3">
                          <div className="text-white text-sm">{tc.name}</div>
                          {tc.castMember?.instagramHandle && (
                            <div className="text-[10px] text-muted font-[family-name:var(--font-heading)] uppercase tracking-widest">
                              @{tc.castMember.instagramHandle}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 hidden md:table-cell">
                          <span className="text-muted text-sm">
                            {tc.characterName || ""}
                          </span>
                        </td>
                        <td className="px-4 py-3 hidden lg:table-cell">
                          <span className="text-muted text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
                            {tc.roleType
                              ? tc.roleType.replace(/_/g, " ").toLowerCase()
                              : ""}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span className="text-white text-sm font-medium">
                            {formatTime(tc.callTime)}
                          </span>
                        </td>
                        <td className="px-4 py-3 hidden sm:table-cell">
                          <span className="text-muted text-sm">
                            {tc.hmuTime ? formatTime(tc.hmuTime) : ""}
                          </span>
                        </td>
                        <td className="px-4 py-3 hidden sm:table-cell">
                          <span className="text-muted text-sm">
                            {tc.wardrobeTime ? formatTime(tc.wardrobeTime) : ""}
                          </span>
                        </td>
                        <td className="px-4 py-3 hidden sm:table-cell">
                          <span className="text-muted text-sm">
                            {tc.onSetTime ? formatTime(tc.onSetTime) : ""}
                          </span>
                        </td>
                        <td className="px-4 py-3 hidden lg:table-cell">
                          <span className="text-muted text-sm">
                            {tc.scenes || ""}
                          </span>
                        </td>
                        <td className="px-4 py-3 hidden lg:table-cell">
                          {tc.contentCaptureStart ? (
                            <span
                              className="text-sm"
                              style={{ color: "#F5A623" }}
                            >
                              {formatTime(tc.contentCaptureStart)}
                              {tc.contentCaptureEnd &&
                                ` – ${formatTime(tc.contentCaptureEnd)}`}
                            </span>
                          ) : (
                            <span className="text-muted text-sm"></span>
                          )}
                        </td>
                        <td className="px-4 py-3 hidden xl:table-cell">
                          <span className="text-muted text-sm">
                            {tc.notes || ""}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex gap-3">
                            <button
                              type="button"
                              onClick={() => startEditTalent(tc)}
                              className="text-[10px] uppercase tracking-widest text-steel hover:text-white font-[family-name:var(--font-heading)] transition-colors"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveTalent(tc.id)}
                              className="text-[10px] uppercase tracking-widest text-red-400 hover:text-red-300 font-[family-name:var(--font-heading)] transition-colors"
                            >
                              Remove
                            </button>
                          </div>
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Cast Selector Modal */}
      {showCastSelector && (
        <CastSelector
          onSelectMultiple={handleCastSelectMultiple}
          excludeIds={existingTalentIds}
          onClose={() => setShowCastSelector(false)}
        />
      )}

      {ConfirmDialogEl}
      {showSharePanel && (
        <ShareDocPanel
          apiPath={`/api/production/talent-callsheets/${id}/share`}
          docLabel="Talent Call Sheet"
          onClose={() => setShowSharePanel(false)}
        />
      )}
    </AdminPaperPage>
  );
}
