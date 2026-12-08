"use client";

import { useState, useEffect } from "react";

interface BurdenProfile {
  enabled: boolean;
  payrollFringePercent: number;
  workersCompPercent: number;
  healthWelfarePercent: number;
}

const DEFAULT_PROFILE: BurdenProfile = {
  enabled: false,
  payrollFringePercent: 0,
  workersCompPercent: 0,
  healthWelfarePercent: 0,
};

const labelClasses = "text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";

export default function BurdenSettings() {
  const [profile, setProfile] = useState<BurdenProfile>(DEFAULT_PROFILE);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");

  useEffect(() => {
    fetch("/api/admin/burden-profile")
      .then((r) => r.json())
      .then((data: BurdenProfile) => {
        setProfile({
          enabled: data.enabled ?? false,
          payrollFringePercent: data.payrollFringePercent ?? 0,
          workersCompPercent: data.workersCompPercent ?? 0,
          healthWelfarePercent: data.healthWelfarePercent ?? 0,
        });
      })
      .catch(() => setStatus("error"))
      .finally(() => setLoading(false));
  }, []);

  async function save(next: BurdenProfile) {
    setSaving(true);
    setStatus("idle");
    try {
      const res = await fetch("/api/admin/burden-profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!res.ok) throw new Error("Save failed");
      setStatus("saved");
      setTimeout(() => setStatus("idle"), 2000);
    } catch {
      setStatus("error");
    } finally {
      setSaving(false);
    }
  }

  function handleNumberChange(field: keyof BurdenProfile, raw: string) {
    const n = parseFloat(raw);
    const next = { ...profile, [field]: Number.isFinite(n) ? n : 0 };
    setProfile(next);
  }

  if (loading) {
    return <div className="text-muted text-sm">Loading fringes...</div>;
  }

  const totalEffectivePercent =
    profile.payrollFringePercent + profile.workersCompPercent + profile.healthWelfarePercent;

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className={labelClasses}>Fringes</h2>
        {status === "saved" && (
          <span className="ml-auto text-[10px] text-green-400">Saved</span>
        )}
        {status === "error" && (
          <span className="ml-auto text-[10px] text-red-400">Error saving</span>
        )}
      </div>
      <div className="dashboard-card-body space-y-4">
        <p className="text-[11px] text-muted/80 leading-relaxed">
          Apply payroll fringes on top of crew + cast spend so margin reflects the real cost
          of labor. When enabled, applies to AICP categories B (Shooting Crew) and C
          (Cast / Talent) across every project budget. Other categories pass through without fringes.
          Margin tiles will read as &quot;loaded&quot; instead of &quot;unloaded&quot; when this is on.
        </p>

        {/* Master toggle */}
        <div className="flex items-center justify-between pb-3 border-b border-card-border/30">
          <div>
            <p className={labelClasses}>Enable Fringes</p>
            <p className="text-[10px] text-muted/60 mt-0.5">
              Master toggle. Off = rates stay unloaded (no fringes added).
            </p>
          </div>
          <button
            onClick={() => {
              const next = { ...profile, enabled: !profile.enabled };
              setProfile(next);
              save(next);
            }}
            disabled={saving}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              profile.enabled ? "bg-green-500" : "bg-card-border"
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                profile.enabled ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </button>
        </div>

        {/* Three percent inputs */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <p className={labelClasses}>Payroll Fringe %</p>
            <p className="text-[9px] text-muted mb-1">FICA + FUTA + SUTA + state</p>
            <PercentField
              value={profile.payrollFringePercent}
              onChange={(v) => handleNumberChange("payrollFringePercent", v)}
              onCommit={() => save(profile)}
              disabled={saving}
            />
          </div>
          <div>
            <p className={labelClasses}>Workers Comp %</p>
            <p className="text-[9px] text-muted mb-1">Indie/commercial typical 3–7%</p>
            <PercentField
              value={profile.workersCompPercent}
              onChange={(v) => handleNumberChange("workersCompPercent", v)}
              onCommit={() => save(profile)}
              disabled={saving}
            />
          </div>
          <div>
            <p className={labelClasses}>Health & Welfare %</p>
            <p className="text-[9px] text-muted mb-1">Union shows only: leave 0 otherwise</p>
            <PercentField
              value={profile.healthWelfarePercent}
              onChange={(v) => handleNumberChange("healthWelfarePercent", v)}
              onCommit={() => save(profile)}
              disabled={saving}
            />
          </div>
        </div>

        {/* Effective total */}
        <div className="pt-3 border-t border-card-border/30">
          <p className="text-[11px] text-muted">
            Total fringes on AICP B + C:{" "}
            <span className="text-white font-semibold tabular-nums">
              {totalEffectivePercent.toFixed(2)}%
            </span>
            {!profile.enabled && (
              <span className="text-amber-300 ml-2">(toggle off, not applied)</span>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}

function PercentField({
  value,
  onChange,
  onCommit,
  disabled,
}: {
  value: number;
  onChange: (v: string) => void;
  onCommit: () => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center gap-1">
      <input
        /* not-money-input: a burden percentage, 0-100 */
        type="number"
        step="0.1"
        min="0"
        max="100"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onCommit}
        disabled={disabled}
        className="w-24 bg-transparent text-right text-lg font-semibold tabular-nums border-b border-card-border/40 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 px-1 text-white"
      />
      <span className="text-sm text-muted/60">%</span>
    </div>
  );
}
