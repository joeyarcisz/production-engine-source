"use client";

import { useState, useEffect } from "react";
import type { LocationOption } from "@/lib/production-types";

interface LocationSelectorProps {
  projectId: string;
  selectedLocationId: string | null;
  fallbackName?: string | null;
  fallbackAddress?: string | null;
  onChange: (locationId: string | null, name: string, address: string) => void;
  label?: string;
}

export default function LocationSelector({
  projectId,
  selectedLocationId,
  fallbackName,
  fallbackAddress,
  onChange,
  label = "Location",
}: LocationSelectorProps) {
  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [mode, setMode] = useState<"project" | "custom">(
    selectedLocationId ? "project" : (fallbackName ? "custom" : "project")
  );
  const [customName, setCustomName] = useState(fallbackName ?? "");
  const [customAddress, setCustomAddress] = useState(fallbackAddress ?? "");

  useEffect(() => {
    async function fetchLocations() {
      try {
        const res = await fetch(`/api/production/projects/${projectId}/locations`);
        if (res.ok) {
          const data = await res.json();
          const locs: LocationOption[] = data.map(
            (pl: { location: LocationOption }) => pl.location
          );
          setLocations(locs);
        } else {
          setLoadFailed(true);
        }
      } catch {
        setLoadFailed(true);
      } finally {
        setLoading(false);
      }
    }
    fetchLocations();
  }, [projectId]);

  function handleSelectChange(value: string) {
    if (value === "__custom__") {
      setMode("custom");
      onChange(null, customName, customAddress);
    } else if (value === "") {
      setMode("project");
      onChange(null, "", "");
    } else {
      setMode("project");
      const loc = locations.find((l) => l.id === value);
      if (loc) {
        onChange(loc.id, loc.name, loc.address ?? "");
      }
    }
  }

  function handleCustomNameChange(name: string) {
    setCustomName(name);
    onChange(null, name, customAddress);
  }

  function handleCustomAddressChange(address: string) {
    setCustomAddress(address);
    onChange(null, customName, address);
  }

  if (loading) {
    return (
      <div>
        <label className="block text-xs uppercase tracking-widest text-muted mb-1">
          {label}
        </label>
        <div className="text-muted text-sm">Loading locations...</div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <label className="block text-xs uppercase tracking-widest text-muted mb-1">
        {label}
      </label>

      <select
        value={mode === "custom" ? "__custom__" : (selectedLocationId ?? "")}
        onChange={(e) => handleSelectChange(e.target.value)}
        className="w-full bg-black border border-card-border text-white text-sm px-3 py-2 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
      >
        <option value="">Select a location...</option>
        {locations.map((loc) => (
          <option key={loc.id} value={loc.id}>
            {loc.name}
            {loc.city ? `, ${loc.city}` : ""}
            {loc.state ? ` ${loc.state}` : ""}
          </option>
        ))}
        <option value="__custom__">Custom location...</option>
      </select>

      {/* Without this the select reads as "this project has no locations",
          and the producer types the address again by hand not knowing the
          saved one exists. Custom entry still works, so this is a warning
          rather than a blocker. */}
      {loadFailed && (
        <p role="alert" className="text-xs text-red-300">
          The saved locations could not be loaded. Use Custom location, or
          reload to try again.
        </p>
      )}

      {mode === "custom" && (
        <div className="space-y-2 pl-3 border-l border-card-border">
          <input aria-label="Location name"
            type="text"
            placeholder="Location name"
            value={customName}
            onChange={(e) => handleCustomNameChange(e.target.value)}
            className="w-full bg-black border border-card-border text-white text-sm px-3 py-2 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
          />
          <input aria-label="Address"
            type="text"
            placeholder="Address"
            value={customAddress}
            onChange={(e) => handleCustomAddressChange(e.target.value)}
            className="w-full bg-black border border-card-border text-white text-sm px-3 py-2 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
          />
        </div>
      )}
    </div>
  );
}
