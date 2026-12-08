"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import FileUpload from "@/components/admin/FileUpload";
import DialogShell from "@/components/admin/DialogShell";
import { SourceRow, sheetActionClasses, sheetPrimaryClasses } from "@/components/admin/AddSheetParts";
import LocationVisits from "@/components/admin/LocationVisits";
import { ApiMessageError, readApiError, displayErrorMessage } from "@/lib/safe-error";
import Toast from "@/components/admin/Toast";
import ProjectPersonSearchField from "@/components/admin/production/ProjectPersonSearchField";
import { MONEY_INPUT_PROPS, parseMoney } from "@/lib/money-input";
import {
  isProjectLocationSearchResponse,
  type ProjectLocationSearchResult as SearchResult,
} from "@/lib/project-location-search";
import {
  AGREEMENT_STATUSES as AGREEMENT_STATUS_VALUES,
  AGREEMENT_STATUS_DISPLAY,
} from "@/lib/location-agreement-status";
import AssistRow, { type AssistItem } from "@/components/admin/ai/AssistRow";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

// Shape returned by GET /api/production/projects/[id]/locations/suggestions.
// That endpoint is owned by a different lane; declared locally so this file
// typechecks whether or not the route (or a lib type for it) exists yet.
interface LocationSuggestionsResponse {
  items: {
    locationId: string;
    name: string;
    city: string | null;
    state: string | null;
    dayRate: number | null;
    projectCount: number;
    reason: string;
  }[];
}

// ── Types ──

interface LocationPhoto {
  id: string;
  url: string;
  caption: string | null;
  sortOrder: number;
}

interface LocationAgreement {
  id: string;
  fileName: string;
  fileUrl: string;
  fileType: string;
  status: string;
  createdAt: string;
}

interface LocationData {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  gps: string | null;
  description: string | null;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  dailyRate: number | string | null;
  status: string;
  amenities: AmenitiesData | null;
  notes: string | null;
  photos: LocationPhoto[];
  agreements: LocationAgreement[];
}

interface ProjectLocationItem {
  id: string;
  role: string | null;
  status: string;
  notes: string | null;
  location: LocationData;
}

interface CreatedLocation {
  projectId: string;
  id: string;
  name: string;
}

interface AmenitiesData {
  power?: boolean;
  bathrooms?: boolean;
  parking?: number;
  coveredAreas?: boolean;
  basecamp?: boolean;
  kitchen?: boolean;
  notes?: string;
  locationType?: string;
  category?: string;
  type?: string;
  tags?: string[];
}

// ── Constants ──

const LOCATION_STATUSES = [
  { value: "SCOUTING", label: "Scouting", color: "#2f6b7a" },
  { value: "CONFIRMED", label: "Confirmed", color: "#3b654d" },
  { value: "CONTRACTED", label: "Contracted", color: "#8a6228" },
  { value: "REJECTED", label: "Rejected", color: "#7e2f2f" },
  { value: "WRAPPED", label: "Wrapped", color: "#4a5560" },
];

const PROJECT_LOCATION_STATUSES = [
  { value: "SCOUTING", label: "Scouting", color: "#2f6b7a" },
  { value: "HOLD", label: "Hold", color: "#8a6228" },
  { value: "CONFIRMED", label: "Confirmed", color: "#3b654d" },
  { value: "NEEDS_PERMIT", label: "Needs Permit", color: "#96522a" },
  { value: "BLOCKED", label: "Needs attention", color: "#8a6228" },
  { value: "RELEASED", label: "Released", color: "#4a5560" },
];

// The values come from the same list the route validates against, so the
// dropdown cannot offer a status the server rejects. Labels live beside that
// list in lib/location-agreement-status.ts.
const AGREEMENT_STATUSES = AGREEMENT_STATUS_VALUES.map((value) => ({
  value,
  ...AGREEMENT_STATUS_DISPLAY[value],
}));

const DEFAULT_PROJECT_ROLE = "Scout option";
const DEFAULT_PROJECT_STATUS = "SCOUTING";
const PROJECT_LOCATION_ROLES = [
  "Scout option",
  "Primary Location",
  "Secondary Location",
  "Backup",
  "Hold",
  "Other",
];

function projectStatusConfig(status: string | null | undefined) {
  return (
    PROJECT_LOCATION_STATUSES.find((s) => s.value === status) ?? PROJECT_LOCATION_STATUSES[0]
  );
}

function agreementStatusConfig(status: string) {
  return AGREEMENT_STATUSES.find((s) => s.value === status) ?? AGREEMENT_STATUSES[0];
}

function locationCategory(amenities: AmenitiesData | null) {
  if (!amenities) return null;
  return amenities.locationType || amenities.category || amenities.type || null;
}

function locationTags(amenities: AmenitiesData | null) {
  return Array.isArray(amenities?.tags)
    ? amenities.tags.filter((tag) => Boolean(tag.trim())).slice(0, 3)
    : [];
}

function placeLabel(city: string | null, state: string | null, region?: string | null) {
  const cityState = [city, state].filter(Boolean).join(", ");
  return cityState || region || "Location not set";
}

function acceptedLocation(value: unknown, locationId: string): LocationData | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const location = value as Record<string, unknown>;
  return location.id === locationId && typeof location.name === "string"
    && Array.isArray(location.photos) && Array.isArray(location.agreements)
    ? value as LocationData : null;
}

function acceptedProjectLocation(
  value: unknown,
  locationId: string,
  projectId: string,
): ProjectLocationItem | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || !row.id || typeof row.status !== "string"
    || (row.projectId !== undefined && row.projectId !== projectId)
    || (row.locationId !== undefined && row.locationId !== locationId)) return null;
  return acceptedLocation(row.location, locationId)
    ? value as ProjectLocationItem : null;
}

// ── Component ──

export interface LocationsTabProps {
  projectId: string;
  onUpdate?: () => void;
}

export default function LocationsTab({ projectId, onUpdate }: LocationsTabProps) {
  const isProjectClosed = useProjectClosed();
  const [projectLocations, setProjectLocations] = useState<ProjectLocationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [addMode, setAddMode] = useState<"new" | "existing">("existing");
  const [toast, setToast] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const openAddPanel = (mode: "existing" | "new") => {
    setAddSheetOpen(false);
    setShowAddModal(true);
    setAddMode(mode);
    setLinkError(null);
  };

  // New location form
  const [newName, setNewName] = useState("");
  const [newCity, setNewCity] = useState("");
  const [newState, setNewState] = useState("");
  const [newAddress, setNewAddress] = useState("");
  const [newRole, setNewRole] = useState("");
  const [newStatus, setNewStatus] = useState(DEFAULT_PROJECT_STATUS);
  const [newProjectNotes, setNewProjectNotes] = useState("");
  const [creating, setCreating] = useState(false);
  const [createdLocation, setCreatedLocation] = useState<CreatedLocation | null>(null);
  const createdLocationRef = useRef<CreatedLocation | null>(null);
  const addRequestRef = useRef<object | null>(null);
  const currentProjectRef = useRef<string | null>(projectId);
  const projectLifetimeRef = useRef<object | null>(null);
  const initialLoadRef = useRef<{
    projectId: string;
    accepted: Map<string, ProjectLocationItem>;
  } | null>(null);

  // Search existing
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [linkRole, setLinkRole] = useState(DEFAULT_PROJECT_ROLE);
  const [linkStatus, setLinkStatus] = useState(DEFAULT_PROJECT_STATUS);
  const [linkNotes, setLinkNotes] = useState("");
  const [searchSettledQuery, setSearchSettledQuery] = useState("");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchAttempt, setSearchAttempt] = useState(0);

  // Edit state for expanded location
  const [editForm, setEditForm] = useState<Record<string, string | null>>({});
  const [editAmenities, setEditAmenities] = useState<AmenitiesData>({});
  const [savingEdit, setSavingEdit] = useState(false);
  const [savingProjectLocationId, setSavingProjectLocationId] = useState<string | null>(null);
  const [savingAgreementId, setSavingAgreementId] = useState<string | null>(null);

  const linkedLocationIds = useMemo(
    () => new Set(projectLocations.map((pl) => pl.location.id)),
    [projectLocations]
  );

  const resetNewLocation = useCallback(() => {
    createdLocationRef.current = null;
    setCreatedLocation(null);
    setNewName("");
    setNewCity("");
    setNewState("");
    setNewAddress("");
    setNewRole("");
    setNewStatus(DEFAULT_PROJECT_STATUS);
    setNewProjectNotes("");
  }, []);

  useEffect(() => {
    currentProjectRef.current = projectId;
    projectLifetimeRef.current = {};
    addRequestRef.current = null;
    resetNewLocation();
    setCreating(false);
    setLinkingId(null);
    setShowAddModal(false);
    setExpandedId(null);
    setSavingEdit(false);
    setSavingProjectLocationId(null);
    setToast(null);
    setSearchQuery("");
    setSearchResults([]);
    setSearchSettledQuery("");
    setSearchError(null);
    setSearchAttempt(0);
    return () => {
      addRequestRef.current = null;
      currentProjectRef.current = null;
      projectLifetimeRef.current = null;
    };
  }, [projectId, resetNewLocation]);

  // Fetch on mount
  useEffect(() => {
    let cancelled = false;
    const initialLoad = { projectId, accepted: new Map<string, ProjectLocationItem>() };
    initialLoadRef.current = initialLoad;
    const applyInitialLocations = (rows: ProjectLocationItem[]) => {
      const merged = new Map(rows.map((row) => [row.location.id, row]));
      // A confirmed add may finish before this older read. Keep both that
      // accepted row and any preexisting rows the initial read returns.
      for (const [locationId, row] of initialLoad.accepted) merged.set(locationId, row);
      setProjectLocations([...merged.values()]);
    };
    async function loadLocations() {
      setLoading(true);
      setLinkError(null);
      try {
        const res = await fetch(`/api/production/projects/${projectId}/locations`, {
          credentials: "include",
        });
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok) {
          applyInitialLocations([]);
          setLinkError(data?.error || "Unable to load project locations");
          return;
        }
        applyInitialLocations(Array.isArray(data) ? data : []);
      } catch (error) {
        if (!cancelled) {
          applyInitialLocations([]);
          setLinkError(displayErrorMessage(error, "Project locations could not be loaded. Try again."));
        }
      } finally {
        if (!cancelled) {
          initialLoadRef.current = null;
          setLoading(false);
        }
      }
    }

    loadLocations();
    return () => {
      cancelled = true;
      if (initialLoadRef.current === initialLoad) initialLoadRef.current = null;
    };
  }, [projectId]);

  useEffect(() => {
    const query = searchQuery.trim();
    setSearchError(null);
    setSearchResults([]);
    setSearchSettledQuery("");

    if (!query) {
      setSearchResults([]);
      setSearching(false);
      setSearchSettledQuery("");
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/production/projects/${projectId}/locations/search?q=${encodeURIComponent(query)}`,
          { credentials: "include", signal: controller.signal }
        );
        if (!res.ok) throw new ApiMessageError(await readApiError(res, "Unable to search locations. Try again."));
        const data: unknown = await res.json();
        if (controller.signal.aborted) return;
        if (!isProjectLocationSearchResponse(data)) throw new ApiMessageError("Unable to read location search results. Try again.");
        setSearchResults(data.results);
        setSearchSettledQuery(query);
      } catch (error) {
        if (!controller.signal.aborted) {
          setSearchResults([]);
          setSearchSettledQuery(query);
          setSearchError(displayErrorMessage(error, "Unable to search locations. Check your connection and try again."));
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, searchQuery, searchAttempt]);

  // ── Handlers ──

  const refreshLocations = useCallback(async () => {
    const res = await fetch(`/api/production/projects/${projectId}/locations`, {
      credentials: "include",
    });
    if (res.ok) {
      const data = await res.json();
      setProjectLocations(Array.isArray(data) ? data : []);
    } else {
      // Every caller runs this after a write that already landed, so the list
      // on screen is now behind the database rather than wrong-and-unsaved.
      setLinkError("The location list could not be refreshed. Reload the page to see the current one.");
    }
  }, [projectId]);

  const acceptLinkedLocation = useCallback((linked: ProjectLocationItem) => {
    if (initialLoadRef.current?.projectId === currentProjectRef.current) {
      initialLoadRef.current.accepted.set(linked.location.id, linked);
    }
    setProjectLocations((prev) => prev.some((pl) => pl.location.id === linked.location.id)
      ? prev.map((pl) => pl.location.id === linked.location.id ? linked : pl)
      : [...prev, linked]);
    setSearchResults((prev) => prev.map((item) => item.locationId === linked.location.id
      ? { ...item, alreadyLinked: true } : item));
    onUpdate?.();
  }, [onUpdate]);

  const openLocation = useCallback((pl: ProjectLocationItem) => {
    setExpandedId(pl.location.id);
    const loc = pl.location;
    setEditForm({
      projectRole: pl.role || DEFAULT_PROJECT_ROLE,
      projectStatus: pl.status || DEFAULT_PROJECT_STATUS,
      projectNotes: pl.notes,
      name: loc.name,
      address: loc.address,
      city: loc.city,
      state: loc.state,
      zip: loc.zip,
      gps: loc.gps,
      description: loc.description,
      contactName: loc.contactName,
      contactPhone: loc.contactPhone,
      contactEmail: loc.contactEmail,
      dailyRate: loc.dailyRate != null ? String(loc.dailyRate) : "",
      status: loc.status,
      notes: loc.notes,
    });
    setEditAmenities((loc.amenities as AmenitiesData) || {});
  }, []);

  const handleCreateAndLink = useCallback(async () => {
    if (addRequestRef.current) return;
    let saved = createdLocationRef.current?.projectId === projectId ? createdLocationRef.current : null;
    if (!saved && !newName.trim()) return;
    const requestToken = {};
    addRequestRef.current = requestToken;
    const isCurrent = () => addRequestRef.current === requestToken;
    setCreating(true);
    setLinkError(null);
    try {
      if (!saved) {
        const createRes = await fetch("/api/production/locations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            name: newName.trim(),
            city: newCity.trim() || undefined,
            state: newState.trim() || undefined,
            address: newAddress.trim() || undefined,
          }),
        });
        if (!isCurrent()) return;
        if (!createRes.ok) throw new ApiMessageError(await readApiError(createRes, "The location could not be created. Review the details and try again."));
        const newLocation = await createRes.json();
        if (!isCurrent()) return;
        if (!newLocation || typeof newLocation.id !== "string" || !newLocation.id.trim()) {
          throw new ApiMessageError("We could not confirm the saved location's ID. Check the directory with Link Existing before trying to create it again.");
        }
        saved = {
          projectId,
          id: newLocation.id,
          name: typeof newLocation.name === "string" && newLocation.name.trim() ? newLocation.name : newName.trim(),
        };
        createdLocationRef.current = saved;
        setCreatedLocation(saved);
      }

      const locationId = saved.id;
      const linkRes = await fetch(`/api/production/projects/${projectId}/locations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          locationId,
          role: newRole.trim() || DEFAULT_PROJECT_ROLE,
          status: newStatus,
          notes: newProjectNotes.trim() || undefined,
        }),
      });
      if (!isCurrent()) return;
      let linked: ProjectLocationItem | null;
      if (linkRes.status === 409) {
        // A previous link may have succeeded even if its response was lost.
        const confirmRes = await fetch(`/api/production/projects/${projectId}/locations`, { credentials: "include" });
        if (!isCurrent()) return;
        if (!confirmRes.ok) throw new ApiMessageError(await readApiError(confirmRes, "The project link could not be confirmed. Retry Link."));
        const confirmed: unknown = await confirmRes.json();
        if (!isCurrent()) return;
        linked = Array.isArray(confirmed)
          ? confirmed.map((item) => acceptedProjectLocation(item, locationId, projectId)).find((item) => item !== null) ?? null
          : null;
      } else {
        if (!linkRes.ok) throw new ApiMessageError(await readApiError(linkRes, "The location could not be linked. Retry Link."));
        const accepted: unknown = await linkRes.json();
        if (!isCurrent()) return;
        linked = acceptedProjectLocation(accepted, locationId, projectId);
      }
      if (!linked) throw new ApiMessageError("The saved location's project link could not be confirmed. Retry Link to check the same record.");

      acceptLinkedLocation(linked);
      openLocation(linked);
      setShowAddModal(false);
      setToast("Location added to project");
      resetNewLocation();
      requestAnimationFrame(() => {
        if (currentProjectRef.current !== projectId) return;
        const el = document.getElementById(`location-card-${locationId}`);
        document.getElementById(`location-title-${locationId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
        el?.focus({ preventScroll: true });
      });
    } catch (error) {
      if (isCurrent()) {
        setLinkError(displayErrorMessage(error, saved
          ? "The location is saved in your directory, but its project link is not confirmed. Check your connection and Retry Link."
          : "We could not confirm whether the location was saved. Check the directory with Link Existing before trying to create it again."));
      }
    } finally {
      if (isCurrent()) {
        addRequestRef.current = null;
        setCreating(false);
      }
    }
  }, [
    projectId,
    newName,
    newCity,
    newState,
    newAddress,
    newRole,
    newStatus,
    newProjectNotes,
    acceptLinkedLocation,
    openLocation,
    resetNewLocation,
  ]);

  const handleSearch = useCallback((query: string) => {
    setSearchQuery(query);
    setSearchSettledQuery("");
    setSearching(Boolean(query.trim()));
  }, []);

  const handleLinkExisting = useCallback(
    async (result: SearchResult) => {
      if (addRequestRef.current || result.alreadyLinked || linkedLocationIds.has(result.locationId)) return;
      const requestToken = {};
      addRequestRef.current = requestToken;
      const isCurrent = () => addRequestRef.current === requestToken;

      setLinkingId(result.id);
      setLinkError(null);
      try {
        const res = await fetch(`/api/production/projects/${projectId}/locations`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(
            result.source === "listing"
              ? {
                  locationListingId: result.listingId,
                  role: linkRole,
                  status: linkStatus,
                  notes: linkNotes.trim() || undefined,
                }
              : {
                  locationId: result.locationId,
                  role: linkRole,
                  status: linkStatus,
                  notes: linkNotes.trim() || undefined,
                }
          ),
        });
        const data = await res.json();
        if (!isCurrent()) return;
        if (!res.ok) {
          setLinkError(data.error || "Unable to link location");
          if (res.status === 409) {
            setSearchResults((prev) =>
              prev.map((item) =>
                item.locationId === result.locationId ? { ...item, alreadyLinked: true } : item
              )
            );
          }
          return;
        }

        const linked = acceptedProjectLocation(data, result.locationId, projectId);
        if (!linked) throw new ApiMessageError("The project link could not be confirmed. Search for this location again before retrying.");
        acceptLinkedLocation(linked);
        if (createdLocationRef.current?.projectId === projectId
          && createdLocationRef.current.id === linked.location.id) resetNewLocation();
        setToast("Location added to project");
        setLinkNotes("");
      } catch (error) {
        if (isCurrent()) setLinkError(displayErrorMessage(error, "The location could not be linked. Try again."));
      } finally {
        if (isCurrent()) {
          addRequestRef.current = null;
          setLinkingId(null);
        }
      }
    },
    [projectId, linkedLocationIds, linkRole, linkStatus, linkNotes, acceptLinkedLocation, resetNewLocation]
  );

  // Location suggestions row: locations this workspace uses most for jobs
  // like this one. An aid, not a record, so a non-ok response or a network
  // failure just leaves the row empty rather than surfacing an error. The
  // request counter guards against an in-flight response landing after a
  // newer one already resolved.
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestItems, setSuggestItems] = useState<AssistItem[]>([]);
  const suggestRequestRef = useRef(0);

  const loadLocationSuggestions = useCallback(async () => {
    const requestId = ++suggestRequestRef.current;
    setSuggestLoading(true);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/locations/suggestions`,
        { credentials: "include" },
      );
      if (!res.ok) {
        if (suggestRequestRef.current === requestId) setSuggestItems([]);
        return;
      }
      const data: LocationSuggestionsResponse = await res.json();
      if (suggestRequestRef.current !== requestId) return;
      if (!Array.isArray(data?.items)) {
        setSuggestItems([]);
        return;
      }
      const items: AssistItem[] = [];
      for (const suggestion of data.items.slice(0, 6)) {
        const hintParts = [suggestion.city, suggestion.state].filter(Boolean);
        if (typeof suggestion.dayRate === "number") {
          hintParts.push(`$${suggestion.dayRate.toLocaleString("en-US")}/day`);
        }
        items.push({
          key: `loc:${suggestion.locationId}`,
          label: suggestion.name,
          hint: hintParts.length > 0 ? hintParts.join(", ") : undefined,
          reason: suggestion.reason,
          onApply: async () => {
            await handleLinkExisting({
              id: suggestion.locationId,
              source: "location",
              listingId: null,
              locationId: suggestion.locationId,
              name: suggestion.name,
              thumbnailUrl: null,
              city: suggestion.city,
              state: suggestion.state,
              region: null,
              category: null,
              descriptor: null,
              tags: [],
              readiness: "",
              alreadyLinked: false,
              projectCount: suggestion.projectCount,
            });
          },
        });
      }
      setSuggestItems(items);
    } catch {
      // failure-honesty: silent because the suggestion row is an aid, not a
      // record; an empty row is its honest state and the tab's own data is
      // untouched.
      if (suggestRequestRef.current === requestId) setSuggestItems([]);
    } finally {
      if (suggestRequestRef.current === requestId) setSuggestLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    void loadLocationSuggestions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, projectLocations.length]);

  const handleUnlink = useCallback(
    async (locationId: string) => {
      const lifetime = projectLifetimeRef.current;
      if (!lifetime || currentProjectRef.current !== projectId) return;
      const isCurrent = () => projectLifetimeRef.current === lifetime;
      setLinkError(null);
      try {
        const res = await fetch(
          `/api/production/projects/${projectId}/locations/${locationId}`,
          { method: "DELETE", credentials: "include" }
        );
        if (!isCurrent()) return;
        if (!res.ok) {
          throw new ApiMessageError(await readApiError(res, "Unable to unlink location"));
        }
        const data = await res.json();
        if (!isCurrent()) return;
        if (!data || data.success !== true) throw new ApiMessageError("The unlink could not be confirmed. The card is still here; try unlinking again.");
        setProjectLocations((prev) => prev.filter((pl) => pl.location.id !== locationId));
        setExpandedId(null);
        onUpdate?.();
      } catch (error) {
        if (isCurrent()) setLinkError(
          displayErrorMessage(error, "The unlink could not be confirmed. Check your connection and try again."),
        );
      }
    },
    [projectId, onUpdate]
  );

  const handleExpand = useCallback(
    (pl: ProjectLocationItem) => {
      if (expandedId === pl.location.id) {
        setExpandedId(null);
        return;
      }
      openLocation(pl);
    },
    [expandedId, openLocation]
  );

  const handleSaveProjectLocation = useCallback(
    async (locationId: string) => {
      const lifetime = projectLifetimeRef.current;
      const existing = projectLocations.find((row) => row.location.id === locationId);
      if (!lifetime || !existing || currentProjectRef.current !== projectId) return;
      const isCurrent = () => projectLifetimeRef.current === lifetime;
      setSavingProjectLocationId(locationId);
      setLinkError(null);
      try {
        const res = await fetch(`/api/production/projects/${projectId}/locations/${locationId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            role: editForm.projectRole?.trim() || DEFAULT_PROJECT_ROLE,
            status: editForm.projectStatus || DEFAULT_PROJECT_STATUS,
            notes: editForm.projectNotes?.trim() || null,
          }),
        });
        if (!isCurrent()) return;
        if (!res.ok) {
          throw new ApiMessageError(await readApiError(res, "Unable to update project location"));
        }
        const data: unknown = await res.json();
        if (!isCurrent()) return;
        const linked = acceptedProjectLocation(data, locationId, projectId);
        if (!linked || linked.id !== existing.id) throw new ApiMessageError("The project location save could not be confirmed. Your draft is still here; try saving again.");
        setProjectLocations((prev) =>
          prev.map((pl) => (pl.location.id === locationId ? linked : pl))
        );
        setToast("Project location updated");
        onUpdate?.();
      } catch (error) {
        if (isCurrent()) setLinkError(displayErrorMessage(error, "The project location save could not be confirmed. Check your connection and try again."));
      } finally {
        if (isCurrent()) setSavingProjectLocationId(null);
      }
    },
    [projectId, projectLocations, editForm, onUpdate]
  );

  const handleSaveLocation = useCallback(
    async (locationId: string) => {
      const lifetime = projectLifetimeRef.current;
      if (!lifetime || currentProjectRef.current !== projectId) return;
      const isCurrent = () => projectLifetimeRef.current === lifetime;
      setSavingEdit(true);
      setLinkError(null);
      try {
        const res = await fetch(`/api/production/locations/${locationId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            name: editForm.name?.trim(),
            address: editForm.address?.trim() || null,
            city: editForm.city?.trim() || null,
            state: editForm.state?.trim() || null,
            zip: editForm.zip?.trim() || null,
            gps: editForm.gps?.trim() || null,
            description: editForm.description?.trim() || null,
            contactName: editForm.contactName?.trim() || null,
            contactPhone: editForm.contactPhone?.trim() || null,
            contactEmail: editForm.contactEmail?.trim() || null,
            dailyRate: parseMoney(editForm.dailyRate),
            status: editForm.status,
            amenities: editAmenities,
            notes: editForm.notes?.trim() || null,
          }),
        });
        if (!isCurrent()) return;
        if (!res.ok) {
          throw new ApiMessageError(await readApiError(res, "Unable to save location"));
        }
        const data: unknown = await res.json();
        if (!isCurrent()) return;
        const location = acceptedLocation(data, locationId);
        if (!location) throw new ApiMessageError("The location save could not be confirmed. Your draft is still here; try saving again.");
        setProjectLocations((prev) => prev.map((pl) => pl.location.id === locationId
          ? { ...pl, location } : pl));
        setToast("Location saved");
        onUpdate?.();
      } catch (error) {
        if (isCurrent()) setLinkError(displayErrorMessage(error, "The location save could not be confirmed. Check your connection and try again."));
      } finally {
        if (isCurrent()) setSavingEdit(false);
      }
    },
    [projectId, editForm, editAmenities, onUpdate]
  );

  const handleAddPhoto = useCallback(
    async (locationId: string, url: string, fileName: string) => {
      setLinkError(null);
      try {
        const res = await fetch(`/api/production/locations/${locationId}/photos`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ url, caption: fileName }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          // The file already reached blob storage by the time this runs. Only
          // the record failed, so the scout photo is uploaded and invisible,
          // and "could not add photo" sends the producer back to the picker
          // to upload the same file again.
          setLinkError(
            data?.error ||
              `${fileName} was uploaded but could not be attached to this location`,
          );
          return;
        }
        await refreshLocations();
      } catch (error) {
        setLinkError(
          displayErrorMessage(error, "The photo could not be attached. Try again."),
        );
      }
    },
    [refreshLocations]
  );

  const handleDeletePhoto = useCallback(
    async (locationId: string, photoId: string) => {
      setLinkError(null);
      const res = await fetch(
        `/api/production/locations/${locationId}/photos/${photoId}`,
        { method: "DELETE", credentials: "include" }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setLinkError(data?.error || "Unable to delete photo");
        return;
      }
      setProjectLocations((prev) =>
        prev.map((pl) =>
          pl.location.id === locationId
            ? {
                ...pl,
                location: {
                  ...pl.location,
                  photos: pl.location.photos.filter((p) => p.id !== photoId),
                },
              }
            : pl
        )
      );
    },
    []
  );

  const handleAddAgreement = useCallback(
    async (locationId: string, fileName: string, fileUrl: string, fileType: string) => {
      setLinkError(null);
      try {
        const res = await fetch(`/api/production/locations/${locationId}/agreements`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ fileName, fileUrl, fileType }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setLinkError(data?.error || "Unable to add agreement");
          return;
        }
        await refreshLocations();
        setToast("Agreement added");
      } catch (error) {
        setLinkError(displayErrorMessage(error, "The agreement could not be added. Try again."));
      }
    },
    [refreshLocations]
  );

  const handleDeleteAgreement = useCallback(
    async (locationId: string, agreementId: string) => {
      if (!window.confirm("Delete this agreement?")) return;
      setLinkError(null);
      try {
        const res = await fetch(
          `/api/production/locations/${locationId}/agreements/${agreementId}`,
          { method: "DELETE", credentials: "include" }
        );
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setLinkError(data?.error || "Unable to delete agreement");
          return;
        }
        setProjectLocations((prev) =>
          prev.map((pl) =>
            pl.location.id === locationId
              ? {
                  ...pl,
                  location: {
                    ...pl.location,
                    agreements: pl.location.agreements.filter((a) => a.id !== agreementId),
                  },
                }
              : pl
          )
        );
        setToast("Agreement deleted");
      } catch (error) {
        setLinkError(displayErrorMessage(error, "The agreement could not be deleted. Try again."));
      }
    },
    []
  );

  const handleAgreementStatusChange = useCallback(
    async (locationId: string, agreementId: string, newStatus: string) => {
      setSavingAgreementId(agreementId);
      setLinkError(null);
      try {
        const res = await fetch(
          `/api/production/locations/${locationId}/agreements/${agreementId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ status: newStatus }),
          }
        );
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setLinkError(data?.error || "Unable to update agreement status");
          return;
        }
        setProjectLocations((prev) =>
          prev.map((pl) =>
            pl.location.id === locationId
              ? {
                  ...pl,
                  location: {
                    ...pl.location,
                    agreements: pl.location.agreements.map((a) =>
                      a.id === agreementId ? { ...a, status: data.status ?? newStatus } : a
                    ),
                  },
                }
              : pl
          )
        );
        setToast("Agreement status updated");
      } catch (error) {
        setLinkError(displayErrorMessage(error, "The agreement status could not be updated. Try again."));
      } finally {
        setSavingAgreementId(null);
      }
    },
    []
  );

  // ── Render ──

  const trimmedSearchQuery = searchQuery.trim();
  const searchHasSettled = trimmedSearchQuery !== "" && searchSettledQuery === trimmedSearchQuery;

  return (
    <div className="space-y-6">
      <div className="dashboard-card">
        {/* Below 375px the title and both buttons cannot share one row, so the buttons wrap under the title instead of running off the page. */}
        <div className="dashboard-card-header max-[375px]:flex-wrap">
          <div className="flex items-center gap-3">
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Project Locations
            </h2>
            <span className="text-[10px] px-2 py-0.5 bg-card-border/50 text-muted rounded-full">
              {projectLocations.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {isProjectClosed ? null : showAddModal ? (
              <button
                onClick={() => {
                  if (addRequestRef.current) return;
                  setShowAddModal(false);
                  setLinkError(null);
                }}
                disabled={creating || linkingId !== null}
                className="border border-card-border text-muted text-xs uppercase tracking-widest px-3 py-2 hover:text-white hover:border-steel transition-colors font-[family-name:var(--font-heading)]"
              >
                {createdLocation && !creating ? "Close" : "Cancel"}
              </button>
            ) : (
              <button type="button" hidden data-project-add-door onClick={() => setAddSheetOpen(true)} />
            )}
          </div>
        </div>
        {/* One door for both ways a location comes onto the job: a place
            already in your directory, or a new one. Each row opens the same
            inline panel the two header buttons used to. A closed job has no
            door to open, so the whole add surface (dialog and suggestions)
            stays out. */}
        {!isProjectClosed && (
          <>
            <DialogShell
              open={addSheetOpen}
              onClose={() => setAddSheetOpen(false)}
              title="Add location"
              description="Pick where this location comes from."
            >
              <ul className="divide-y divide-card-border">
                <SourceRow
                  name="From your locations"
                  detail="Search your directory and attach a place you have used before."
                  action={
                    <button type="button" onClick={() => openAddPanel("existing")} className={sheetPrimaryClasses}>
                      Link Existing
                    </button>
                  }
                />
                <SourceRow
                  name="A new place"
                  detail="Save it to your directory and attach it to this project in one step."
                  action={
                    <button type="button" onClick={() => openAddPanel("new")} className={sheetActionClasses}>
                      Create New
                    </button>
                  }
                />
              </ul>
            </DialogShell>
            <AssistRow
              label="Suggested"
              items={suggestItems}
              loading={suggestLoading}
            />
          </>
        )}
        <div className="dashboard-card-body space-y-4">
          {!isProjectClosed && createdLocation && (!showAddModal || addMode !== "new") && (
            <div className="border border-card-border px-3 py-3 space-y-2">
              <p className="text-sm text-muted">
                {createdLocation.name} is saved in your directory. Its project link is not confirmed yet.
              </p>
              <button
                onClick={() => { setShowAddModal(true); setAddMode("new"); }}
                disabled={creating || linkingId !== null}
                className="text-sm text-steel underline underline-offset-4 disabled:opacity-50"
              >
                Resume Link
              </button>
            </div>
          )}
          {!isProjectClosed && showAddModal && (
            <div className="border border-card-border bg-black/40 p-4 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                  {addMode === "existing" ? "Link Existing" : "Create New"}
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => { if (!addRequestRef.current) setAddMode("existing"); }}
                    disabled={creating || linkingId !== null}
                    className={`text-[10px] uppercase tracking-widest px-3 py-1.5 border transition-colors font-[family-name:var(--font-heading)] ${
                      addMode === "existing"
                        ? "border-steel text-steel"
                        : "border-card-border text-muted hover:text-white"
                    }`}
                  >
                    Link Existing
                  </button>
                  <button
                    onClick={() => { if (!addRequestRef.current) setAddMode("new"); }}
                    disabled={creating || linkingId !== null}
                    className={`text-[10px] uppercase tracking-widest px-3 py-1.5 border transition-colors font-[family-name:var(--font-heading)] ${
                      addMode === "new"
                        ? "border-steel text-steel"
                        : "border-card-border text-muted hover:text-white"
                    }`}
                  >
                    Create New
                  </button>
                </div>
              </div>

              {addMode === "new" ? (
                <>
                  <p className="text-sm text-muted leading-relaxed">
                    {createdLocation
                      ? `${createdLocation.name} is saved in your directory, but its project link is not confirmed yet. Retry Link uses that same record. Name and address fields stay locked; you can adjust the project's role, status, and notes before retrying.`
                      : "Start with a name. Create and Link saves the location in your directory, then adds it to this project. Its card opens for rates, contact details, photos, and agreements. Adding a location does not book it."}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="locations-tab-name" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                        Name *
                      </label>
                      <input id="locations-tab-name"
                        type="text"
                        value={newName}
                        disabled={creating || createdLocation !== null}
                        onChange={(e) => setNewName(e.target.value)}
                        className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
                        placeholder="Location name"
                      />
                    </div>
                    <div>
                      <label htmlFor="locations-tab-role" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                        Role
                      </label>
                      <input id="locations-tab-role"
                        type="text"
                        value={newRole}
                        disabled={creating}
                        onChange={(e) => setNewRole(e.target.value)}
                        className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
                        placeholder={DEFAULT_PROJECT_ROLE}
                      />
                    </div>
                    <div>
                      <label htmlFor="locations-tab-status" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                        Status
                      </label>
                      <select id="locations-tab-status"
                        value={newStatus}
                        disabled={creating}
                        onChange={(e) => setNewStatus(e.target.value)}
                        className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer"
                      >
                        {PROJECT_LOCATION_STATUSES.map((status) => (
                          <option key={status.value} value={status.value}>
                            {status.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="locations-tab-address" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                      Address
                    </label>
                    <input id="locations-tab-address"
                      type="text"
                      value={newAddress}
                      disabled={creating || createdLocation !== null}
                      onChange={(e) => setNewAddress(e.target.value)}
                      className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
                      placeholder="Street address"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="locations-tab-city" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                        City
                      </label>
                      <input id="locations-tab-city"
                        type="text"
                        value={newCity}
                        disabled={creating || createdLocation !== null}
                        onChange={(e) => setNewCity(e.target.value)}
                        className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
                        placeholder="City"
                      />
                    </div>
                    <div>
                      <label htmlFor="locations-tab-state" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                        State
                      </label>
                      <input id="locations-tab-state"
                        type="text"
                        value={newState}
                        disabled={creating || createdLocation !== null}
                        onChange={(e) => setNewState(e.target.value)}
                        className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
                        placeholder="State"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="locations-tab-project-notes" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                      Project Notes
                    </label>
                    <textarea id="locations-tab-project-notes"
                      value={newProjectNotes}
                      disabled={creating}
                      onChange={(e) => setNewProjectNotes(e.target.value)}
                      rows={2}
                      className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors resize-y placeholder:text-muted"
                      placeholder="Project-specific note"
                    />
                  </div>
                  {linkError && <p className="text-sm text-red-400">{linkError}</p>}
                  <button
                    onClick={handleCreateAndLink}
                    disabled={creating || (!createdLocation && !newName.trim())}
                    className="bg-white text-black text-xs uppercase tracking-widest px-6 py-2 hover:bg-steel transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
                  >
                    {creating ? (createdLocation ? "Linking..." : "Creating...") : (createdLocation ? "Retry Link" : "Create and Link")}
                  </button>
                </>
              ) : (
                <>
                  <div>
                    <label htmlFor="locations-tab-search-locations" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                      Search Locations
                    </label>
                    <input id="locations-tab-search-locations"
                      type="text"
                      value={searchQuery}
                      onChange={(e) => handleSearch(e.target.value)}
                      className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
                      placeholder="Name, city, or region"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="locations-tab-project-role" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                        Project Role
                      </label>
                      <select id="locations-tab-project-role"
                        value={linkRole}
                        disabled={linkingId !== null}
                        onChange={(e) => setLinkRole(e.target.value)}
                        className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer"
                      >
                        {PROJECT_LOCATION_ROLES.map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="locations-tab-project-status" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                        Project Status
                      </label>
                      <select id="locations-tab-project-status"
                        value={linkStatus}
                        disabled={linkingId !== null}
                        onChange={(e) => setLinkStatus(e.target.value)}
                        className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer"
                      >
                        {PROJECT_LOCATION_STATUSES.map((status) => (
                          <option key={status.value} value={status.value}>
                            {status.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="locations-tab-project-notes-2" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                      Project Notes
                    </label>
                    <textarea id="locations-tab-project-notes-2"
                      value={linkNotes}
                      disabled={linkingId !== null}
                      onChange={(e) => setLinkNotes(e.target.value)}
                      rows={2}
                      className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors resize-y placeholder:text-muted"
                      placeholder="Optional project-specific note"
                    />
                  </div>
                  {linkError && <p className="text-sm text-red-400">{linkError}</p>}
                  {searchError && (
                    <div className="space-y-2">
                      <p role="alert" className="text-sm text-red-400">{searchError}</p>
                      <button
                        type="button"
                        disabled={searching}
                        onClick={() => {
                          if (searching) return;
                          setSearching(true);
                          setSearchAttempt((attempt) => attempt + 1);
                        }}
                        className="text-sm text-steel underline underline-offset-4 disabled:opacity-50"
                      >
                        Retry Search
                      </button>
                    </div>
                  )}
                  {!trimmedSearchQuery && (
                    <p className="text-muted text-sm">
                      Search saved locations by name, city, or region. Choose a project role and status, then Add to Project. This does not book the location.
                    </p>
                  )}
                  {searching && <p role="status" className="text-muted text-sm">Searching...</p>}
                  {searchHasSettled && searchResults.length > 0 && (
                    <div className="space-y-1 max-h-[420px] overflow-y-auto">
                      {searchResults.map((loc) => {
                        const alreadyLinked =
                          loc.alreadyLinked || linkedLocationIds.has(loc.locationId);
                        return (
                          <div
                            key={loc.id}
                            className="flex items-center gap-3 py-2.5 px-3 border border-card-border/50 hover:bg-card-border/10 transition-colors"
                          >
                            <div className="w-12 h-12 bg-card-border/20 flex items-center justify-center overflow-hidden shrink-0">
                              {loc.thumbnailUrl ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={loc.thumbnailUrl}
                                  alt={loc.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                                  Loc
                                </span>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <p className="text-sm text-white font-bold truncate">
                                  {loc.name}
                                </p>
                                {loc.category && (
                                  <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                                    {loc.category}
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-muted">
                                {placeLabel(loc.city, loc.state, loc.region)}
                                {" · "}
                                {loc.readiness}
                              </p>
                              {(loc.descriptor || loc.tags.length > 0) && (
                                <p className="text-[10px] text-chrome truncate">
                                  {loc.descriptor || loc.tags.join(", ")}
                                </p>
                              )}
                            </div>
                            {alreadyLinked ? (
                              <span className="text-[10px] text-muted uppercase tracking-widest shrink-0 font-[family-name:var(--font-heading)]">
                                Already added
                              </span>
                            ) : (
                              <button
                                onClick={() => handleLinkExisting(loc)}
                                disabled={linkingId !== null}
                                className="text-[10px] text-steel hover:text-white uppercase tracking-widest font-[family-name:var(--font-heading)] shrink-0 transition-colors disabled:opacity-50"
                              >
                                {linkingId === loc.id ? "Adding..." : "Add to Project"}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {searchHasSettled && !searching && !searchError && searchResults.length === 0 && (
                    <div className="flex flex-col gap-3 border border-card-border/50 px-3 py-4">
                      <p className="text-muted text-sm">No matching locations found.</p>
                      <div className="flex gap-2">
                        <button
                          onClick={() => setSearchQuery("")}
                          className="border border-card-border text-muted text-[10px] uppercase tracking-widest px-3 py-1.5 hover:text-white hover:border-steel transition-colors font-[family-name:var(--font-heading)]"
                        >
                          Clear Search
                        </button>
                        <button
                          onClick={() => {
                            if (!createdLocation) {
                              setNewName(trimmedSearchQuery);
                              setNewRole(linkRole);
                              setNewStatus(linkStatus);
                              setNewProjectNotes(linkNotes);
                            }
                            setAddMode("new");
                          }}
                          className="bg-white text-black text-[10px] uppercase tracking-widest px-3 py-1.5 hover:bg-steel transition-colors font-[family-name:var(--font-heading)]"
                        >
                          Create New Location
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {loading ? (
            <p className="text-muted text-sm">Loading locations...</p>
          ) : projectLocations.length === 0 ? (
            <div className="border border-card-border/50 px-4 py-5 space-y-3">
              <p className="text-muted text-sm">
                Search the master locations database and attach locations to this project.
              </p>
            </div>
          ) : (
            projectLocations.map((pl) => {
              const loc = pl.location;
              const config = projectStatusConfig(pl.status);
              const isExpanded = expandedId === loc.id;
              const category = locationCategory(loc.amenities) || "Location";
              const tags = locationTags(loc.amenities);

              return (
                <div
                  key={pl.id}
                  id={`location-card-${loc.id}`}
                  role="group"
                  aria-labelledby={`location-title-${loc.id}`}
                  tabIndex={-1}
                  className="border border-card-border bg-black/40 scroll-mt-24"
                >
                  <div className="flex items-center gap-4 p-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1">
                        <span id={`location-title-${loc.id}`} className="text-sm text-white font-bold truncate">
                          {loc.name}
                        </span>
                        <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                          {category}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted">
                        <span>{placeLabel(loc.city, loc.state)}</span>
                        <span
                          className="inline-flex items-center px-2 py-0.5 uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full"
                          style={{
                            backgroundColor: `${config.color}20`,
                            color: config.color,
                          }}
                        >
                          {config.label}
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full bg-card-border/50 text-muted">
                          {pl.role || DEFAULT_PROJECT_ROLE}
                        </span>
                        {tags.length > 0 && <span>{tags.join(", ")}</span>}
                      </div>
                    </div>
                    <button
                      onClick={() => handleExpand(pl)}
                      className="text-[10px] text-steel hover:text-white uppercase tracking-widest font-[family-name:var(--font-heading)] shrink-0 transition-colors"
                    >
                      {isExpanded ? "Close" : "Manage"}
                    </button>
                  </div>

                  {/* Expanded Detail */}
                  {isExpanded && (
                    <div className="border-t border-card-border p-4 space-y-6">
                      {!isProjectClosed && (
                      <div className="space-y-4">
                        <p className="text-xs uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                          Project Use
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label htmlFor="locations-tab-role-2" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                              Role
                            </label>
                            <select id="locations-tab-role-2"
                              value={editForm.projectRole ?? DEFAULT_PROJECT_ROLE}
                              onChange={(e) =>
                                setEditForm((prev) => ({
                                  ...prev,
                                  projectRole: e.target.value,
                                }))
                              }
                              className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer"
                            >
                              {PROJECT_LOCATION_ROLES.map((role) => (
                                <option key={role} value={role}>
                                  {role}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label htmlFor="locations-tab-status-2" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                              Status
                            </label>
                            <select id="locations-tab-status-2"
                              value={editForm.projectStatus ?? DEFAULT_PROJECT_STATUS}
                              onChange={(e) =>
                                setEditForm((prev) => ({
                                  ...prev,
                                  projectStatus: e.target.value,
                                }))
                              }
                              className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer"
                            >
                              {PROJECT_LOCATION_STATUSES.map((status) => (
                                <option key={status.value} value={status.value}>
                                  {status.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <div>
                          <label htmlFor="locations-tab-project-notes-3" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                            Project Notes
                          </label>
                          <textarea id="locations-tab-project-notes-3"
                            value={editForm.projectNotes ?? ""}
                            onChange={(e) =>
                              setEditForm((prev) => ({
                                ...prev,
                                projectNotes: e.target.value,
                              }))
                            }
                            rows={2}
                            className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors resize-y"
                            placeholder="Project-specific notes..."
                          />
                        </div>
                        {linkError && <p className="text-sm text-red-400">{linkError}</p>}
                        <button
                          onClick={() => handleSaveProjectLocation(loc.id)}
                          disabled={savingProjectLocationId === loc.id}
                          className="bg-white text-black text-xs uppercase tracking-widest px-6 py-2 hover:bg-steel transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
                        >
                          {savingProjectLocationId === loc.id ? "Saving..." : "Save Project Use"}
                        </button>
                      </div>
                      )}

                      {/* Editable Form. A closed job cannot PATCH the location's
                          core fields (workspace-owned, not project-scoped), but
                          it still has no business offering the edit surface for
                          a job that is done. */}
                      {!isProjectClosed && (
                      <div className="space-y-4">
                        <p className="text-xs uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                          Location Details
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                          <div>
                            <label htmlFor="locations-tab-name-2" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                              Name
                            </label>
                            <input id="locations-tab-name-2"
                              type="text"
                              value={editForm.name ?? ""}
                              onChange={(e) =>
                                setEditForm((prev) => ({ ...prev, name: e.target.value }))
                              }
                              className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                            />
                          </div>
                          <div>
                            <label htmlFor="locations-tab-status-3" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                              Status
                            </label>
                            <select id="locations-tab-status-3"
                              value={editForm.status ?? "SCOUTING"}
                              onChange={(e) =>
                                setEditForm((prev) => ({ ...prev, status: e.target.value }))
                              }
                              className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer"
                            >
                              {LOCATION_STATUSES.map((s) => (
                                <option key={s.value} value={s.value}>
                                  {s.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label htmlFor="locations-tab-daily-rate" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                              Daily Rate
                            </label>
                            <input id="locations-tab-daily-rate"
                              {...MONEY_INPUT_PROPS}
                              value={editForm.dailyRate ?? ""}
                              onChange={(e) =>
                                setEditForm((prev) => ({ ...prev, dailyRate: e.target.value }))
                              }
                              className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                              placeholder="0"
                            />
                          </div>
                        </div>
                        <div>
                          <label htmlFor="locations-tab-address-2" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                            Address
                          </label>
                          <input id="locations-tab-address-2"
                            type="text"
                            value={editForm.address ?? ""}
                            onChange={(e) =>
                              setEditForm((prev) => ({ ...prev, address: e.target.value }))
                            }
                            className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                            placeholder="Street address"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <label htmlFor="locations-tab-city-2" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                              City
                            </label>
                            <input id="locations-tab-city-2"
                              type="text"
                              value={editForm.city ?? ""}
                              onChange={(e) =>
                                setEditForm((prev) => ({ ...prev, city: e.target.value }))
                              }
                              className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                            />
                          </div>
                          <div>
                            <label htmlFor="locations-tab-state-2" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                              State
                            </label>
                            <input id="locations-tab-state-2"
                              type="text"
                              value={editForm.state ?? ""}
                              onChange={(e) =>
                                setEditForm((prev) => ({ ...prev, state: e.target.value }))
                              }
                              className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                            />
                          </div>
                          <div>
                            <label htmlFor="locations-tab-zip" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                              ZIP
                            </label>
                            <input id="locations-tab-zip"
                              type="text"
                              value={editForm.zip ?? ""}
                              onChange={(e) =>
                                setEditForm((prev) => ({ ...prev, zip: e.target.value }))
                              }
                              className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                            />
                          </div>
                        </div>
                        <div>
                          <label htmlFor="locations-tab-gps-coordinates" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                            GPS Coordinates
                          </label>
                          <input id="locations-tab-gps-coordinates"
                            type="text"
                            value={editForm.gps ?? ""}
                            onChange={(e) =>
                              setEditForm((prev) => ({ ...prev, gps: e.target.value }))
                            }
                            className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                            placeholder="lat, lng"
                          />
                        </div>
                        <div>
                          <label htmlFor="locations-tab-description" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                            Description
                          </label>
                          <textarea id="locations-tab-description"
                            value={editForm.description ?? ""}
                            onChange={(e) =>
                              setEditForm((prev) => ({ ...prev, description: e.target.value }))
                            }
                            rows={3}
                            className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors resize-y"
                            placeholder="Location description..."
                          />
                        </div>

                        {/* Contact */}
                        <p className="text-xs uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] pt-2">
                          Contact
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <ProjectPersonSearchField
                              id="locations-tab-name-3"
                              label="Name"
                              value={editForm.contactName ?? ""}
                              onChange={(v) =>
                                setEditForm((prev) => ({
                                  ...prev,
                                  contactName: v,
                                }))
                              }
                              onSelect={(person) =>
                                setEditForm((prev) => ({
                                  ...prev,
                                  contactName: person.displayName,
                                }))
                              }
                              inputClassName="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                              labelClassName="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]"
                            />
                          </div>
                          <div>
                            <label htmlFor="locations-tab-phone" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                              Phone
                            </label>
                            <input id="locations-tab-phone"
                              type="text"
                              value={editForm.contactPhone ?? ""}
                              onChange={(e) =>
                                setEditForm((prev) => ({
                                  ...prev,
                                  contactPhone: e.target.value,
                                }))
                              }
                              className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                            />
                          </div>
                          <div>
                            <label htmlFor="locations-tab-email" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                              Email
                            </label>
                            <input id="locations-tab-email"
                              type="email"
                              value={editForm.contactEmail ?? ""}
                              onChange={(e) =>
                                setEditForm((prev) => ({
                                  ...prev,
                                  contactEmail: e.target.value,
                                }))
                              }
                              className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                            />
                          </div>
                        </div>

                        {/* Notes */}
                        <div>
                          <label htmlFor="locations-tab-notes" className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
                            Notes
                          </label>
                          <textarea id="locations-tab-notes"
                            value={editForm.notes ?? ""}
                            onChange={(e) =>
                              setEditForm((prev) => ({ ...prev, notes: e.target.value }))
                            }
                            rows={2}
                            className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors resize-y"
                            placeholder="Internal notes..."
                          />
                        </div>

                        <button
                          onClick={() => handleSaveLocation(loc.id)}
                          disabled={savingEdit}
                          className="bg-white text-black text-xs uppercase tracking-widest px-6 py-2 hover:bg-steel transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
                        >
                          {savingEdit ? "Saving..." : "Save Changes"}
                        </button>
                      </div>
                      )}

                      {/* Photo Gallery */}
                      <div>
                        <p className="text-xs uppercase tracking-widest text-muted mb-3 font-[family-name:var(--font-heading)]">
                          Photos ({loc.photos.length})
                        </p>
                        {loc.photos.length > 0 && (
                          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 mb-3">
                            {loc.photos.map((photo) => (
                              <div
                                key={photo.id}
                                className="relative group aspect-video bg-card-border/20 overflow-hidden"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={photo.url}
                                  alt={photo.caption || "Location photo"}
                                  className="w-full h-full object-cover"
                                />
                                {photo.caption && (
                                  <div className="absolute bottom-0 left-0 right-0 bg-black/70 px-2 py-1">
                                    <p className="text-[10px] text-white truncate">
                                      {photo.caption}
                                    </p>
                                  </div>
                                )}
                                {!isProjectClosed && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeletePhoto(loc.id, photo.id);
                                  }}
                                  aria-label="Delete photo"
                                  className="absolute top-1 right-1 w-6 h-6 bg-black/70 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                                >
                                  <svg
                                    className="w-3 h-3 text-red-400"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    strokeWidth={2}
                                  >
                                    <path
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      d="M6 18L18 6M6 6l12 12"
                                    />
                                  </svg>
                                </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        {!isProjectClosed && (
                        <FileUpload
                          accept="image/*"
                          onUpload={(result) => {
                            handleAddPhoto(loc.id, result.url, result.fileName);
                          }}
                          label="Drop location photos here or click to browse"
                        />
                        )}
                      </div>

                      {/* Amenities */}
                      {
                        // Saved by the same workspace-level Save Changes call
                        // as Location Details above, so it hides on the same
                        // condition.
                        !isProjectClosed && (
                      <div>
                        <p className="text-xs uppercase tracking-widest text-muted mb-3 font-[family-name:var(--font-heading)]">
                          Amenities
                        </p>
                        {/* One column on phones: a half-width cell cannot hold a 40px switch and "Bathrooms". */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          {(
                            [
                              { key: "power", label: "Power" },
                              { key: "bathrooms", label: "Bathrooms" },
                              { key: "coveredAreas", label: "Covered Areas" },
                              { key: "basecamp", label: "Basecamp" },
                              { key: "kitchen", label: "Kitchen" },
                            ] as const
                          ).map(({ key, label }) => (
                            <label
                              key={key}
                              className="flex items-center gap-3 py-2 px-3 border border-card-border/50 cursor-pointer hover:bg-card-border/10 transition-colors"
                            >
                              {/* The paper switch paints its own track and knob. A bg-white
                                  knob is ink on paper, and vanished into the ink track when on. */}
                              <button
                                type="button"
                                aria-pressed={Boolean(editAmenities[key])}
                                onClick={() =>
                                  setEditAmenities((prev) => ({
                                    ...prev,
                                    [key]: !prev[key],
                                  }))
                                }
                                className="paper-toggle"
                              >
                                <span />
                              </button>
                              <span className="text-sm text-chrome">{label}</span>
                            </label>
                          ))}
                          <div className="py-2 px-3 border border-card-border/50">
                            <label htmlFor="locations-tab-parking-spots" className="block text-xs uppercase tracking-widest text-muted mb-1 font-[family-name:var(--font-heading)]">
                              Parking Spots
                            </label>
                            <input id="locations-tab-parking-spots"
                              /* not-money-input: parking spot count */
                              type="number"
                              value={editAmenities.parking ?? ""}
                              onChange={(e) =>
                                setEditAmenities((prev) => ({
                                  ...prev,
                                  parking: e.target.value ? parseInt(e.target.value) : undefined,
                                }))
                              }
                              className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                              placeholder="0"
                              min={0}
                            />
                          </div>
                        </div>
                        <div className="mt-3">
                          <label htmlFor="locations-tab-amenity-notes" className="block text-xs uppercase tracking-widest text-muted mb-1 font-[family-name:var(--font-heading)]">
                            Amenity Notes
                          </label>
                          <input id="locations-tab-amenity-notes"
                            type="text"
                            value={editAmenities.notes ?? ""}
                            onChange={(e) =>
                              setEditAmenities((prev) => ({
                                ...prev,
                                notes: e.target.value || undefined,
                              }))
                            }
                            className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                            placeholder="Additional amenity details..."
                          />
                        </div>
                      </div>
                      )}

                      {/* Scouts and recces. A location gets walked before it
                          gets papered, so this sits above Agreements. */}
                      <LocationVisits
                        projectId={projectId}
                        locationId={loc.id}
                        locationName={loc.name}
                      />

                      {/* Agreements */}
                      <div>
                        <p className="text-xs uppercase tracking-widest text-muted mb-1 font-[family-name:var(--font-heading)]">
                          Agreements ({loc.agreements.length})
                        </p>
                        <p className="text-xs text-muted mb-3">
                          Drop the location release here, then mark it Signed
                          once it comes back. Signed is what clears the location
                          agreement item on this project&apos;s readiness list.
                        </p>
                        {loc.agreements.length > 0 && (
                          <div className="space-y-1 mb-3">
                            {loc.agreements.map((agreement) => {
                              const agConfig = agreementStatusConfig(agreement.status);
                              return (
                                <div
                                  key={agreement.id}
                                  className="flex items-center justify-between py-2 px-3 border border-card-border/50"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <svg
                                      className="w-4 h-4 text-muted shrink-0"
                                      fill="none"
                                      viewBox="0 0 24 24"
                                      stroke="currentColor"
                                      strokeWidth={2}
                                    >
                                      <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"
                                      />
                                    </svg>
                                    <a
                                      href={agreement.fileUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-sm text-steel hover:text-white truncate transition-colors"
                                    >
                                      {agreement.fileName}
                                    </a>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0 ml-2">
                                    {isProjectClosed ? (
                                      <span
                                        className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]"
                                        style={{ color: agConfig.color }}
                                      >
                                        {agConfig.label}
                                      </span>
                                    ) : (
                                      <>
                                        <select
                                          value={agreement.status}
                                          disabled={savingAgreementId === agreement.id}
                                          onChange={(e) =>
                                            handleAgreementStatusChange(
                                              loc.id,
                                              agreement.id,
                                              e.target.value
                                            )
                                          }
                                          className="bg-transparent border-none text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 disabled:cursor-not-allowed disabled:opacity-50"
                                          style={{ color: agConfig.color }}
                                        >
                                          {AGREEMENT_STATUSES.map((s) => (
                                            <option key={s.value} value={s.value}>
                                              {s.label}
                                            </option>
                                          ))}
                                        </select>
                                        <button
                                          onClick={() =>
                                            handleDeleteAgreement(loc.id, agreement.id)
                                          }
                                          className="text-red-400/60 hover:text-red-400 text-[10px] uppercase tracking-widest transition-colors"
                                        >
                                          Delete
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                        {!isProjectClosed && (
                        <FileUpload
                          accept=".pdf,.docx,.doc"
                          onUpload={(result) => {
                            handleAddAgreement(
                              loc.id,
                              result.fileName,
                              result.url,
                              result.fileType
                            );
                          }}
                          label="Drop agreement files here or click to browse"
                        />
                        )}
                      </div>

                      {/* Unlink Button */}
                      {!isProjectClosed && (
                      <div className="pt-2 border-t border-card-border">
                        <button
                          onClick={() => handleUnlink(loc.id)}
                          className="text-red-400/60 hover:text-red-400 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
                        >
                          Unlink from Project
                        </button>
                      </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </div>
  );
}
