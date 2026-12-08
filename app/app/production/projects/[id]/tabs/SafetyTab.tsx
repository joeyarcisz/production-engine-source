"use client";

import type { RiskSeverity, RiskStatus } from "@prisma/client";
import { useState, useCallback } from "react";
import FileUpload from "@/components/admin/FileUpload";
import { EmptyState } from "@/components/app/EmptyState";
import { formatAdminDate } from "@/lib/dates";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import ProjectPersonSearchField from "@/components/admin/production/ProjectPersonSearchField";
import { toast } from "sonner";
import DialogShell from "@/components/admin/DialogShell";
import { SourceRow, sheetActionClasses } from "@/components/admin/AddSheetParts";

// ── Types ──

interface SafetyRisk {
  id: string;
  sequence: string;
  description: string;
  severity: string;
  mitigation: string;
  status: string;
  sortOrder: number;
}

interface SafetyEquipmentItem {
  id: string;
  item: string;
  quantity: number;
  sourced: boolean;
  assignedTo: string | null;
  notes: string | null;
}

interface SafetyCertification {
  id: string;
  crewMemberId: string | null;
  crewMember: { id: string; name: string } | null;
  personName: string;
  certType: string;
  certNumber: string | null;
  expirationDate: string | null;
  fileUrl: string | null;
}

interface SafetyFileItem {
  id: string;
  category: string;
  fileName: string;
  fileUrl: string;
  fileType: string;
  notes: string | null;
  createdAt: string;
}

interface EmergencyContact {
  name: string;
  role: string;
  phone: string;
}

interface SafetyPlan {
  id: string;
  hospitalName: string | null;
  hospitalAddress: string | null;
  hospitalPhone: string | null;
  hospitalDistance: string | null;
  evacuationPlan: string | null;
  emergencyContacts: EmergencyContact[] | null;
  insuranceNotes: string | null;
  briefingDocument: string | null;
  notes: string | null;
  risks: SafetyRisk[];
  equipment: SafetyEquipmentItem[];
  certifications: SafetyCertification[];
  files: SafetyFileItem[];
}

// ── Constants ──

const SEVERITY_COLORS: Record<RiskSeverity, string> = {
  LOW: "#2f6b7a",
  MEDIUM: "#8a6228",
  HIGH: "#96522a",
  CRITICAL: "#7e2f2f",
};

const STATUS_COLORS: Record<RiskStatus, string> = {
  IDENTIFIED: "#8a6228",
  MITIGATED: "#3b654d",
  ACCEPTED: "#2f6b7a",
};

const RISK_FALLBACK_COLOR = "#4a5560";

const SEVERITY_LABELS: Record<RiskSeverity, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  CRITICAL: "Critical",
};

const STATUS_LABELS: Record<RiskStatus, string> = {
  IDENTIFIED: "Open",
  MITIGATED: "Handled",
  ACCEPTED: "Accepted as is",
};

// Risks arrive from the API as bare strings, so each lookup narrows once here
// instead of repeating the cast and the fallback at every swatch.
function severityColor(severity: string): string {
  return SEVERITY_COLORS[severity as RiskSeverity] ?? RISK_FALLBACK_COLOR;
}

function riskStatusColor(status: string): string {
  return STATUS_COLORS[status as RiskStatus] ?? RISK_FALLBACK_COLOR;
}

function severityLabel(severity: string): string {
  return SEVERITY_LABELS[severity as RiskSeverity] ?? severity;
}

function riskStatusLabel(status: string): string {
  return STATUS_LABELS[status as RiskStatus] ?? status;
}

const FILE_CATEGORIES = [
  { value: "INSURANCE", label: "Insurance" },
  { value: "PERMIT", label: "Permits" },
  { value: "NOTIFICATION", label: "Notifications" },
  { value: "CERTIFICATION", label: "Certifications" },
  { value: "OTHER", label: "Other" },
] as const;

const SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
const RISK_STATUSES = ["IDENTIFIED", "MITIGATED", "ACCEPTED"] as const;

function formatDate(iso: string) {
  return formatAdminDate(iso);
}

function isExpiringSoon(dateStr: string | null): "expired" | "warning" | null {
  if (!dateStr) return null;
  const exp = new Date(dateStr);
  const now = new Date();
  if (exp < now) return "expired";
  const thirtyDays = new Date();
  thirtyDays.setDate(thirtyDays.getDate() + 30);
  if (exp < thirtyDays) return "warning";
  return null;
}

// ── Collapsible Section ──

function Section({
  title,
  count,
  defaultOpen = true,
  id,
  forceOpen = false,
  children,
}: {
  title: string;
  count?: number;
  defaultOpen?: boolean;
  id?: string;
  // An add form opened from the project's + Add sheet shows even if the
  // section was collapsed.
  forceOpen?: boolean;
  children: React.ReactNode;
}) {
  const [userOpen, setOpen] = useState(defaultOpen);
  const open = userOpen || forceOpen;

  return (
    <div id={id} className="dashboard-card scroll-mt-4">
      <button
        onClick={() => setOpen(!open)}
        className="w-full dashboard-card-header cursor-pointer hover:bg-card-border/10 transition-colors"
      >
        <div className="flex items-center gap-3">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            {title}
          </h2>
          {count !== undefined && (
            <span className="text-[10px] px-2 py-0.5 bg-card-border/50 text-muted rounded-full">
              {count}
            </span>
          )}
        </div>
        <svg
          className={`w-4 h-4 text-muted transition-transform ${open ? "rotate-180" : ""}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && <div className="dashboard-card-body space-y-4">{children}</div>}
    </div>
  );
}

// ── Component ──

export interface SafetyTabProps {
  projectId: string;
}

export default function SafetyTab({ projectId }: SafetyTabProps) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [plan, setPlan] = useState<SafetyPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Emergency Info form state
  const [hospitalName, setHospitalName] = useState("");
  const [hospitalAddress, setHospitalAddress] = useState("");
  const [hospitalPhone, setHospitalPhone] = useState("");
  const [hospitalDistance, setHospitalDistance] = useState("");
  const [evacuationPlan, setEvacuationPlan] = useState("");
  const [emergencyContacts, setEmergencyContacts] = useState<EmergencyContact[]>([]);
  const [insuranceNotes, setInsuranceNotes] = useState("");
  const [savingEmergency, setSavingEmergency] = useState(false);

  // Risk form state
  const [showRiskForm, setShowRiskForm] = useState(false);
  const [riskSequence, setRiskSequence] = useState("");
  const [riskDescription, setRiskDescription] = useState("");
  const [riskSeverity, setRiskSeverity] = useState("MEDIUM");
  const [riskMitigation, setRiskMitigation] = useState("");
  const [riskStatus, setRiskStatus] = useState("IDENTIFIED");
  const [savingRisk, setSavingRisk] = useState(false);
  const [expandedRisk, setExpandedRisk] = useState<string | null>(null);
  const [editingRisk, setEditingRisk] = useState<SafetyRisk | null>(null);

  // Equipment form state
  const [showEquipForm, setShowEquipForm] = useState(false);
  const [equipItem, setEquipItem] = useState("");
  const [equipQty, setEquipQty] = useState("1");
  const [equipAssigned, setEquipAssigned] = useState("");
  const [equipNotes, setEquipNotes] = useState("");
  const [savingEquip, setSavingEquip] = useState(false);

  // Certification form state
  const [showCertForm, setShowCertForm] = useState(false);
  const [certPersonName, setCertPersonName] = useState("");
  const [certType, setCertType] = useState("");
  const [certNumber, setCertNumber] = useState("");
  const [certExpiration, setCertExpiration] = useState("");
  const [certFileUrl, setCertFileUrl] = useState("");
  const [savingCert, setSavingCert] = useState(false);

  // Files state
  const [activeFileCategory, setActiveFileCategory] = useState("INSURANCE");
  const [fileNotes, setFileNotes] = useState("");

  // Briefing state
  const [briefingDocument, setBriefingDocument] = useState("");
  const [savingBriefing, setSavingBriefing] = useState(false);
  const [addSheetOpen, setAddSheetOpen] = useState(false);

  // ── API helpers ──
  const apiBase = `/api/production/projects/${projectId}/safety`;

  const loadPlan = useCallback(
    async (data: SafetyPlan) => {
      setPlan(data);
      setHospitalName(data.hospitalName ?? "");
      setHospitalAddress(data.hospitalAddress ?? "");
      setHospitalPhone(data.hospitalPhone ?? "");
      setHospitalDistance(data.hospitalDistance ?? "");
      setEvacuationPlan(data.evacuationPlan ?? "");
      setEmergencyContacts(
        Array.isArray(data.emergencyContacts) ? data.emergencyContacts : []
      );
      setInsuranceNotes(data.insuranceNotes ?? "");
      setBriefingDocument(data.briefingDocument ?? "");
    },
    []
  );

  // Fetch on mount - auto-create if 404
  useState(() => {
    (async () => {
      try {
        let res = await fetch(apiBase, { credentials: "include" });
        if (res.status === 404) {
          // Auto-create
          res = await fetch(apiBase, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({}),
          });
        }
        if (!res.ok) throw new Error("Failed to load safety plan");
        const data = await res.json();
        loadPlan(data);
      } catch {
        setError("Failed to load safety plan");
      } finally {
        setLoading(false);
      }
    })();
  });

  // ── Emergency Info handlers ──

  const handleSaveEmergency = useCallback(async () => {
    setSavingEmergency(true);
    try {
      const res = await fetch(apiBase, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          hospitalName,
          hospitalAddress,
          hospitalPhone,
          hospitalDistance,
          evacuationPlan,
          emergencyContacts,
          insuranceNotes,
        }),
      });
      if (!res.ok) throw new Error("Failed to save");
      const data = await res.json();
      loadPlan(data);
    } catch {
      setError("Failed to save emergency info");
    } finally {
      setSavingEmergency(false);
    }
  }, [apiBase, hospitalName, hospitalAddress, hospitalPhone, hospitalDistance, evacuationPlan, emergencyContacts, insuranceNotes, loadPlan]);

  const addEmergencyContact = useCallback(() => {
    setEmergencyContacts((prev) => [...prev, { name: "", role: "", phone: "" }]);
  }, []);

  const updateEmergencyContact = useCallback(
    (index: number, field: keyof EmergencyContact, value: string) => {
      setEmergencyContacts((prev) =>
        prev.map((c, i) => (i === index ? { ...c, [field]: value } : c))
      );
    },
    []
  );

  const removeEmergencyContact = useCallback((index: number) => {
    setEmergencyContacts((prev) => prev.filter((_, i) => i !== index));
  }, []);

  // ── Risk handlers ──

  const handleAddRisk = useCallback(async () => {
    if (!riskSequence.trim() || !riskDescription.trim() || !riskMitigation.trim()) return;
    setSavingRisk(true);
    try {
      const res = await fetch(`${apiBase}/risks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          sequence: riskSequence,
          description: riskDescription,
          severity: riskSeverity,
          mitigation: riskMitigation,
          status: riskStatus,
        }),
      });
      if (!res.ok) throw new Error("Failed to add risk");
      const newRisk: SafetyRisk = await res.json();
      setPlan((prev) => prev ? { ...prev, risks: [...prev.risks, newRisk] } : prev);
      setShowRiskForm(false);
      setRiskSequence("");
      setRiskDescription("");
      setRiskSeverity("MEDIUM");
      setRiskMitigation("");
      setRiskStatus("IDENTIFIED");
    } catch {
      setError("Failed to add risk");
    } finally {
      setSavingRisk(false);
    }
  }, [apiBase, riskSequence, riskDescription, riskSeverity, riskMitigation, riskStatus]);

  const handleUpdateRisk = useCallback(
    async (risk: SafetyRisk) => {
      try {
        const res = await fetch(`${apiBase}/risks/${risk.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            sequence: risk.sequence,
            description: risk.description,
            severity: risk.severity,
            mitigation: risk.mitigation,
            status: risk.status,
          }),
        });
        if (!res.ok) throw new Error("Failed to update risk");
        const updated: SafetyRisk = await res.json();
        setPlan((prev) =>
          prev ? { ...prev, risks: prev.risks.map((r) => (r.id === updated.id ? updated : r)) } : prev
        );
        setEditingRisk(null);
      } catch {
        setError("Failed to update risk");
      }
    },
    [apiBase]
  );

  const handleDeleteRisk = useCallback(
    async (riskId: string) => {
      if (
        !(await confirm({
          message: "Delete this safety risk?",
          destructive: true,
          confirmLabel: "Delete risk",
        }))
      ) {
        return;
      }
      const res = await fetch(`${apiBase}/risks/${riskId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        setPlan((prev) =>
          prev ? { ...prev, risks: prev.risks.filter((r) => r.id !== riskId) } : prev
        );
      } else {
        toast.error("The risk could not be deleted. Try again.");
      }
    },
    [apiBase]
  );

  // ── Equipment handlers ──

  const handleAddEquipment = useCallback(async () => {
    if (!equipItem.trim()) return;
    setSavingEquip(true);
    try {
      const res = await fetch(`${apiBase}/equipment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          item: equipItem,
          quantity: parseInt(equipQty) || 1,
          assignedTo: equipAssigned || undefined,
          notes: equipNotes || undefined,
        }),
      });
      if (!res.ok) throw new Error("Failed to add equipment");
      const newItem: SafetyEquipmentItem = await res.json();
      setPlan((prev) => prev ? { ...prev, equipment: [...prev.equipment, newItem] } : prev);
      setShowEquipForm(false);
      setEquipItem("");
      setEquipQty("1");
      setEquipAssigned("");
      setEquipNotes("");
    } catch {
      setError("Failed to add equipment");
    } finally {
      setSavingEquip(false);
    }
  }, [apiBase, equipItem, equipQty, equipAssigned, equipNotes]);

  const handleToggleSourced = useCallback(
    async (equipId: string, currentSourced: boolean) => {
      // Optimistic update
      setPlan((prev) =>
        prev
          ? {
              ...prev,
              equipment: prev.equipment.map((e) =>
                e.id === equipId ? { ...e, sourced: !currentSourced } : e
              ),
            }
          : prev
      );
      const res = await fetch(`${apiBase}/equipment/${equipId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ sourced: !currentSourced }),
      });
      if (!res.ok) {
        // Revert on failure
        setPlan((prev) =>
          prev
            ? {
                ...prev,
                equipment: prev.equipment.map((e) =>
                  e.id === equipId ? { ...e, sourced: currentSourced } : e
                ),
              }
            : prev
        );
      }
    },
    [apiBase]
  );

  const handleDeleteEquipment = useCallback(
    async (equipId: string) => {
      if (
        !(await confirm({
          message: "Remove this safety equipment entry?",
          destructive: true,
          confirmLabel: "Remove",
        }))
      ) {
        return;
      }
      const res = await fetch(`${apiBase}/equipment/${equipId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        setPlan((prev) =>
          prev ? { ...prev, equipment: prev.equipment.filter((e) => e.id !== equipId) } : prev
        );
      } else {
        toast.error("The equipment entry could not be removed. Try again.");
      }
    },
    [apiBase]
  );

  // ── Certification handlers ──

  const handleAddCertification = useCallback(async () => {
    if (!certPersonName.trim() || !certType.trim()) return;
    setSavingCert(true);
    try {
      const res = await fetch(`${apiBase}/certifications`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          personName: certPersonName,
          certType,
          certNumber: certNumber || undefined,
          expirationDate: certExpiration || undefined,
          fileUrl: certFileUrl || undefined,
        }),
      });
      if (!res.ok) throw new Error("Failed to add certification");
      const newCert: SafetyCertification = await res.json();
      setPlan((prev) =>
        prev ? { ...prev, certifications: [...prev.certifications, newCert] } : prev
      );
      setShowCertForm(false);
      setCertPersonName("");
      setCertType("");
      setCertNumber("");
      setCertExpiration("");
      setCertFileUrl("");
    } catch {
      setError("Failed to add certification");
    } finally {
      setSavingCert(false);
    }
  }, [apiBase, certPersonName, certType, certNumber, certExpiration, certFileUrl]);

  const handleDeleteCertification = useCallback(
    async (certId: string) => {
      if (
        !(await confirm({
          message:
            "Remove this certification? The certificate file will stay in storage but the link from this safety plan is gone.",
          destructive: true,
          confirmLabel: "Remove certification",
        }))
      ) {
        return;
      }
      const res = await fetch(`${apiBase}/certifications/${certId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        setPlan((prev) =>
          prev
            ? { ...prev, certifications: prev.certifications.filter((c) => c.id !== certId) }
            : prev
        );
      } else {
        toast.error("The certification could not be removed. Try again.");
      }
    },
    [apiBase]
  );

  // ── File handlers ──

  const handleAddFile = useCallback(
    async (category: string, result: { url: string; fileName: string; fileType: string }) => {
      const res = await fetch(`${apiBase}/files`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          category,
          fileName: result.fileName,
          fileUrl: result.url,
          fileType: result.fileType,
          notes: fileNotes || undefined,
        }),
      });
      if (res.ok) {
        const newFile: SafetyFileItem = await res.json();
        setPlan((prev) => prev ? { ...prev, files: [...prev.files, newFile] } : prev);
        setFileNotes("");
      } else {
        toast.error("The file uploaded but could not be attached to the safety plan. Try again.");
      }
    },
    [apiBase, fileNotes]
  );

  const handleDeleteFile = useCallback(
    async (fileId: string) => {
      if (
        !(await confirm({
          message: "Delete this safety file?",
          destructive: true,
          confirmLabel: "Delete file",
        }))
      ) {
        return;
      }
      const res = await fetch(`${apiBase}/files/${fileId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        setPlan((prev) =>
          prev ? { ...prev, files: prev.files.filter((f) => f.id !== fileId) } : prev
        );
      } else {
        toast.error("The file could not be deleted. Try again.");
      }
    },
    [apiBase]
  );

  // ── Briefing handler ──

  const handleSaveBriefing = useCallback(async () => {
    setSavingBriefing(true);
    try {
      const res = await fetch(apiBase, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ briefingDocument }),
      });
      if (!res.ok) throw new Error("Failed to save");
    } catch {
      setError("Failed to save briefing");
    } finally {
      setSavingBriefing(false);
    }
  }, [apiBase, briefingDocument]);

  // ── Render ──

  if (loading) {
    return <p className="text-muted text-sm py-8 text-center">Loading safety plan...</p>;
  }

  if (error && !plan) {
    return <p className="text-red-400 text-sm py-8 text-center">{error}</p>;
  }

  if (!plan) return null;

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const labelClasses =
    "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";

  const filesForCategory = plan.files.filter((f) => f.category === activeFileCategory);

  function openFromSheet(show: (value: boolean) => void, anchor: string) {
    setAddSheetOpen(false);
    show(true);
    requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  return (
    <div className="space-y-6">
      <button type="button" hidden data-project-add-door onClick={() => setAddSheetOpen(true)} />
      {/* The tab's one Add door. Each row opens that section's own form. */}
      {addSheetOpen ? (
        <DialogShell
          open={addSheetOpen}
          onClose={() => setAddSheetOpen(false)}
          title="Add to the safety plan"
          description="Pick what you are adding."
        >
          <ul className="divide-y divide-card-border">
            {([
              ["Risk", "A hazard in a sequence, how bad it is, and how you will handle it.", setShowRiskForm, "safety-risks", "Add risk"],
              ["Safety equipment", "A first aid kit, fire extinguisher or other item, and who carries it.", setShowEquipForm, "safety-equipment", "Add item"],
              ["Certification", "A crew member's license or card, with its number and expiry.", setShowCertForm, "safety-certifications", "Add certification"],
            ] as const).map(([name, detail, show, anchor, cta]) => (
              <SourceRow
                key={name}
                name={name}
                detail={detail}
                action={
                  <button type="button" onClick={() => openFromSheet(show, anchor)} className={sheetActionClasses}>
                    {cta}
                  </button>
                }
              />
            ))}
          </ul>
        </DialogShell>
      ) : null}
      {error && (
        <div className="flex items-center justify-between bg-red-400/10 border border-red-400/30 px-4 py-2">
          <p className="text-red-400 text-xs">{error}</p>
          <button onClick={() => setError("")} className="text-red-400/60 hover:text-red-400 text-xs">
            Dismiss
          </button>
        </div>
      )}

      {/* ═══ EMERGENCY INFO ═══ */}
      <Section title="Emergency Info">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="safety-tab-hospital-name" className={labelClasses}>Hospital Name</label>
            <input id="safety-tab-hospital-name"
              type="text"
              value={hospitalName}
              onChange={(e) => setHospitalName(e.target.value)}
              className={inputClasses}
              placeholder="Nearest hospital"
            />
          </div>
          <div>
            <label htmlFor="safety-tab-distance" className={labelClasses}>Distance</label>
            <input id="safety-tab-distance"
              type="text"
              value={hospitalDistance}
              onChange={(e) => setHospitalDistance(e.target.value)}
              className={inputClasses}
              placeholder="e.g. 2.3 miles / 8 min"
            />
          </div>
          <div>
            <label htmlFor="safety-tab-hospital-address" className={labelClasses}>Hospital Address</label>
            <input id="safety-tab-hospital-address"
              type="text"
              value={hospitalAddress}
              onChange={(e) => setHospitalAddress(e.target.value)}
              className={inputClasses}
              placeholder="Full address"
            />
          </div>
          <div>
            <label htmlFor="safety-tab-hospital-phone" className={labelClasses}>Hospital Phone</label>
            <input id="safety-tab-hospital-phone"
              type="text"
              value={hospitalPhone}
              onChange={(e) => setHospitalPhone(e.target.value)}
              className={inputClasses}
              placeholder="(xxx) xxx-xxxx"
            />
          </div>
        </div>

        <div>
          <label htmlFor="safety-tab-evacuation-plan" className={labelClasses}>Evacuation Plan</label>
          <textarea id="safety-tab-evacuation-plan"
            value={evacuationPlan}
            onChange={(e) => setEvacuationPlan(e.target.value)}
            rows={3}
            className={`${inputClasses} resize-y`}
            placeholder="Describe primary and secondary evacuation routes..."
          />
        </div>

        <div>
          <label htmlFor="safety-tab-insurance-notes" className={labelClasses}>Insurance Notes</label>
          <textarea id="safety-tab-insurance-notes"
            value={insuranceNotes}
            onChange={(e) => setInsuranceNotes(e.target.value)}
            rows={2}
            className={`${inputClasses} resize-y`}
            placeholder="Production insurance details, policy numbers..."
          />
        </div>

        {/* Emergency Contacts Table */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className={labelClasses}>Emergency Contacts</label>
            <button
              onClick={addEmergencyContact}
              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
            >
              + Add Contact
            </button>
          </div>
          {emergencyContacts.length === 0 ? (
            <EmptyState
              title="No emergency contacts added."
              detail="Who gets called from set when something goes wrong: safety officer, unit medic, the production office. Add Contact puts one on this project's safety plan. A call sheet carries its own emergency contacts, so filling this list in does not fill that one."
            />
          ) : (
            <div className="space-y-2">
              {emergencyContacts.map((contact, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 items-center">
                  <ProjectPersonSearchField
                    id={`emergency-name-${i}`}
                    label="Name"
                    value={contact.name}
                    onChange={(v) => updateEmergencyContact(i, "name", v)}
                    onSelect={(person) => updateEmergencyContact(i, "name", person.displayName)}
                    inputClassName={inputClasses}
                    labelClassName={labelClasses}
                    placeholder="Name"
                  />
                  <input aria-label="Role"
                    type="text"
                    value={contact.role}
                    onChange={(e) => updateEmergencyContact(i, "role", e.target.value)}
                    className={inputClasses}
                    placeholder="Role"
                  />
                  <input aria-label="Phone"
                    type="text"
                    value={contact.phone}
                    onChange={(e) => updateEmergencyContact(i, "phone", e.target.value)}
                    className={inputClasses}
                    placeholder="Phone"
                  />
                  <button
                    onClick={() => removeEmergencyContact(i)}
                    aria-label="Remove emergency contact"
                    className="text-red-400/60 hover:text-red-400 transition-colors p-2"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <button
          onClick={handleSaveEmergency}
          disabled={savingEmergency}
          className="bg-white text-black text-xs uppercase tracking-widest px-6 py-2 hover:bg-steel transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
        >
          {savingEmergency ? "Saving..." : "Save Emergency Info"}
        </button>
      </Section>

      {/* ═══ RISK ASSESSMENT ═══ */}
      <Section title="Risk Assessment" count={plan.risks.length} id="safety-risks" forceOpen={showRiskForm}>
        {showRiskForm ? (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowRiskForm(false)}
              className="text-xs uppercase tracking-widest text-muted hover:text-white transition-colors font-[family-name:var(--font-heading)]"
            >
              Cancel
            </button>
          </div>
        ) : null}

        {showRiskForm && (
          <div className="border border-card-border bg-black/40 p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="safety-tab-sequence" className={labelClasses}>Sequence</label>
                <input id="safety-tab-sequence"
                  type="text"
                  value={riskSequence}
                  onChange={(e) => setRiskSequence(e.target.value)}
                  className={inputClasses}
                  placeholder="e.g. R-001"
                />
              </div>
              <div>
                <label htmlFor="safety-tab-severity" className={labelClasses}>Severity</label>
                <select id="safety-tab-severity"
                  value={riskSeverity}
                  onChange={(e) => setRiskSeverity(e.target.value)}
                  className={`${inputClasses} appearance-none cursor-pointer`}
                >
                  {SEVERITIES.map((s) => (
                    <option key={s} value={s}>{severityLabel(s)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="safety-tab-status" className={labelClasses}>Status</label>
                <select id="safety-tab-status"
                  value={riskStatus}
                  onChange={(e) => setRiskStatus(e.target.value)}
                  className={`${inputClasses} appearance-none cursor-pointer`}
                >
                  {RISK_STATUSES.map((s) => (
                    <option key={s} value={s}>{riskStatusLabel(s)}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="safety-tab-description" className={labelClasses}>Description</label>
              <textarea id="safety-tab-description"
                value={riskDescription}
                onChange={(e) => setRiskDescription(e.target.value)}
                rows={2}
                className={`${inputClasses} resize-y`}
                placeholder="Describe the hazard or risk..."
              />
            </div>
            <div>
              <label htmlFor="safety-tab-mitigation" className={labelClasses}>Mitigation</label>
              <textarea id="safety-tab-mitigation"
                value={riskMitigation}
                onChange={(e) => setRiskMitigation(e.target.value)}
                rows={2}
                className={`${inputClasses} resize-y`}
                placeholder="How will this risk be mitigated?"
              />
            </div>
            <button
              onClick={handleAddRisk}
              disabled={savingRisk || !riskSequence.trim() || !riskDescription.trim() || !riskMitigation.trim()}
              className="bg-white text-black text-xs uppercase tracking-widest px-6 py-2 hover:bg-steel transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
            >
              {savingRisk ? "Saving..." : "Add Risk"}
            </button>
          </div>
        )}

        {plan.risks.length === 0 ? (
          <EmptyState
            title="No risks identified yet."
            detail="One row per hazard the shoot actually carries: the sequence it happens in, what the hazard is, how bad it is, and how you are mitigating it. The project's + Add writes one. Producers usually walk the shot list and the location scout notes and log a row for anything involving height, water, fire, vehicles, weapons, animals or electrical."
          />
        ) : (
          <div className="space-y-1">
            {plan.risks.map((risk) => {
              const isExpanded = expandedRisk === risk.id;
              const isEditing = editingRisk?.id === risk.id;

              return (
                <div key={risk.id} className="border border-card-border bg-black/40">
                  <button
                    onClick={() => {
                      setExpandedRisk(isExpanded ? null : risk.id);
                      if (!isExpanded) setEditingRisk(null);
                    }}
                    className="w-full flex items-center justify-between p-3 text-left hover:bg-card-border/10 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-xs font-bold text-steel font-[family-name:var(--font-heading)] shrink-0">
                        {risk.sequence}
                      </span>
                      <span className="text-sm text-white truncate max-w-[300px]">
                        {risk.description}
                      </span>
                      <span
                        className="inline-flex items-center px-2 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full shrink-0"
                        style={{
                          backgroundColor: `${severityColor(risk.severity)}20`,
                          color: severityColor(risk.severity),
                        }}
                      >
                        {severityLabel(risk.severity)}
                      </span>
                      <span
                        className="inline-flex items-center px-2 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full shrink-0"
                        style={{
                          backgroundColor: `${riskStatusColor(risk.status)}20`,
                          color: riskStatusColor(risk.status),
                        }}
                      >
                        {riskStatusLabel(risk.status)}
                      </span>
                    </div>
                    <svg
                      className={`w-4 h-4 text-muted transition-transform shrink-0 ml-2 ${isExpanded ? "rotate-180" : ""}`}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-card-border p-4 space-y-3">
                      {isEditing ? (
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label htmlFor="safety-tab-sequence-2" className={labelClasses}>Sequence</label>
                              <input id="safety-tab-sequence-2"
                                type="text"
                                value={editingRisk.sequence}
                                onChange={(e) => setEditingRisk({ ...editingRisk, sequence: e.target.value })}
                                className={inputClasses}
                              />
                            </div>
                            <div>
                              <label htmlFor="safety-tab-severity-2" className={labelClasses}>Severity</label>
                              <select id="safety-tab-severity-2"
                                value={editingRisk.severity}
                                onChange={(e) => setEditingRisk({ ...editingRisk, severity: e.target.value })}
                                className={`${inputClasses} appearance-none cursor-pointer`}
                              >
                                {SEVERITIES.map((s) => (
                                  <option key={s} value={s}>{severityLabel(s)}</option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label htmlFor="safety-tab-status-2" className={labelClasses}>Status</label>
                              <select id="safety-tab-status-2"
                                value={editingRisk.status}
                                onChange={(e) => setEditingRisk({ ...editingRisk, status: e.target.value })}
                                className={`${inputClasses} appearance-none cursor-pointer`}
                              >
                                {RISK_STATUSES.map((s) => (
                                  <option key={s} value={s}>{riskStatusLabel(s)}</option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <div>
                            <label htmlFor="safety-tab-description-2" className={labelClasses}>Description</label>
                            <textarea id="safety-tab-description-2"
                              value={editingRisk.description}
                              onChange={(e) => setEditingRisk({ ...editingRisk, description: e.target.value })}
                              rows={2}
                              className={`${inputClasses} resize-y`}
                            />
                          </div>
                          <div>
                            <label htmlFor="safety-tab-mitigation-2" className={labelClasses}>Mitigation</label>
                            <textarea id="safety-tab-mitigation-2"
                              value={editingRisk.mitigation}
                              onChange={(e) => setEditingRisk({ ...editingRisk, mitigation: e.target.value })}
                              rows={2}
                              className={`${inputClasses} resize-y`}
                            />
                          </div>
                          <div className="flex gap-2">
                            <button
                              onClick={() => handleUpdateRisk(editingRisk)}
                              className="bg-white text-black text-xs uppercase tracking-widest px-4 py-2 hover:bg-steel transition-colors font-[family-name:var(--font-heading)]"
                            >
                              Save
                            </button>
                            <button
                              onClick={() => setEditingRisk(null)}
                              className="text-muted text-xs uppercase tracking-widest px-4 py-2 hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div>
                            <p className="text-xs uppercase tracking-widest text-muted mb-1 font-[family-name:var(--font-heading)]">
                              Description
                            </p>
                            <p className="text-sm text-chrome whitespace-pre-wrap">{risk.description}</p>
                          </div>
                          <div>
                            <p className="text-xs uppercase tracking-widest text-muted mb-1 font-[family-name:var(--font-heading)]">
                              Mitigation
                            </p>
                            <p className="text-sm text-chrome whitespace-pre-wrap">{risk.mitigation}</p>
                          </div>
                          <div className="flex gap-2">
                            <button
                              onClick={() => setEditingRisk({ ...risk })}
                              className="text-steel text-[10px] uppercase tracking-widest hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => handleDeleteRisk(risk.id)}
                              className="text-red-400/60 text-[10px] uppercase tracking-widest hover:text-red-400 transition-colors font-[family-name:var(--font-heading)]"
                            >
                              Delete
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Section>

      {/* ═══ SAFETY EQUIPMENT ═══ */}
      <Section title="Safety Equipment" count={plan.equipment.length} id="safety-equipment" forceOpen={showEquipForm}>
        {showEquipForm ? (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowEquipForm(false)}
              className="text-xs uppercase tracking-widest text-muted hover:text-white transition-colors font-[family-name:var(--font-heading)]"
            >
              Cancel
            </button>
          </div>
        ) : null}

        {showEquipForm && (
          <div className="border border-card-border bg-black/40 p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="safety-tab-item" className={labelClasses}>Item</label>
                <input id="safety-tab-item"
                  type="text"
                  value={equipItem}
                  onChange={(e) => setEquipItem(e.target.value)}
                  className={inputClasses}
                  placeholder="e.g. Fire extinguisher"
                />
              </div>
              <div>
                <label htmlFor="safety-tab-quantity" className={labelClasses}>Quantity</label>
                <input id="safety-tab-quantity"
                  type="number"
                  value={equipQty}
                  onChange={(e) => setEquipQty(e.target.value)}
                  min="1"
                  className={inputClasses}
                />
              </div>
              <div>
                <ProjectPersonSearchField
                  id="safety-tab-assigned-to"
                  label="Assigned To"
                  value={equipAssigned}
                  onChange={(v) => setEquipAssigned(v)}
                  onSelect={(person) => setEquipAssigned(person.displayName)}
                  inputClassName={inputClasses}
                  labelClassName={labelClasses}
                  placeholder="Person or dept"
                />
              </div>
            </div>
            <div>
              <label htmlFor="safety-tab-notes" className={labelClasses}>Notes</label>
              <input id="safety-tab-notes"
                type="text"
                value={equipNotes}
                onChange={(e) => setEquipNotes(e.target.value)}
                className={inputClasses}
                placeholder="Location on set, special instructions..."
              />
            </div>
            <button
              onClick={handleAddEquipment}
              disabled={savingEquip || !equipItem.trim()}
              className="bg-white text-black text-xs uppercase tracking-widest px-6 py-2 hover:bg-steel transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
            >
              {savingEquip ? "Saving..." : "Add Item"}
            </button>
          </div>
        )}

        {plan.equipment.length === 0 ? (
          <EmptyState
            title="No safety equipment added."
            detail="The safety gear the shoot needs and who is carrying it: first aid kit, fire extinguisher, eye and ear protection, cones, high-vis. The project's + Add logs one with a quantity, a person or department, and whether it is sourced yet. This is separate from the Equipment tab, which is the production gear list."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-card-border">
                  <th scope="col" className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] py-2 px-3">Item</th>
                  <th scope="col" className="text-center text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] py-2 px-3 w-16">Qty</th>
                  <th scope="col" className="text-center text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] py-2 px-3 w-20">Sourced</th>
                  <th scope="col" className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] py-2 px-3">Assigned To</th>
                  <th scope="col" className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] py-2 px-3">Notes</th>
                  <th scope="col" className="w-10"></th>
                </tr>
              </thead>
              <tbody>
                {plan.equipment.map((eq) => (
                  <tr key={eq.id} className="border-b border-card-border/50 hover:bg-card-border/10 transition-colors">
                    <td className="py-2 px-3 text-white">{eq.item}</td>
                    <td className="py-2 px-3 text-center text-chrome">{eq.quantity}</td>
                    <td className="py-2 px-3 text-center">
                      <button
                        onClick={() => handleToggleSourced(eq.id, eq.sourced)}
                        className={`w-5 h-5 border rounded-sm flex items-center justify-center transition-colors ${
                          eq.sourced
                            ? "bg-[#3b654d]/12 border-[#3b654d]/40 text-[#3b654d]"
                            : "border-card-border hover:border-muted"
                        }`}
                      >
                        {eq.sourced && (
                          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                        )}
                      </button>
                    </td>
                    <td className="py-2 px-3 text-chrome">{eq.assignedTo ?? ""}</td>
                    <td className="py-2 px-3 text-muted text-xs">{eq.notes ?? ""}</td>
                    <td className="py-2 px-1">
                      <button
                        onClick={() => handleDeleteEquipment(eq.id)}
                        aria-label="Delete safety equipment"
                        className="text-red-400/40 hover:text-red-400 transition-colors"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* ═══ CERTIFICATIONS ═══ */}
      <Section title="Certifications" count={plan.certifications.length} id="safety-certifications" forceOpen={showCertForm}>
        {showCertForm ? (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowCertForm(false)}
              className="text-xs uppercase tracking-widest text-muted hover:text-white transition-colors font-[family-name:var(--font-heading)]"
            >
              Cancel
            </button>
          </div>
        ) : null}

        {showCertForm && (
          <div className="border border-card-border bg-black/40 p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <ProjectPersonSearchField
                  id="safety-tab-person-name"
                  label="Person Name"
                  value={certPersonName}
                  onChange={(v) => setCertPersonName(v)}
                  onSelect={(person) => setCertPersonName(person.displayName)}
                  inputClassName={inputClasses}
                  labelClassName={labelClasses}
                  placeholder="Full name"
                />
              </div>
              <div>
                <label htmlFor="safety-tab-certification-type" className={labelClasses}>Certification Type</label>
                <input id="safety-tab-certification-type"
                  type="text"
                  value={certType}
                  onChange={(e) => setCertType(e.target.value)}
                  className={inputClasses}
                  placeholder="e.g. CPR, First Aid, Pyrotechnics"
                />
              </div>
              <div>
                <label htmlFor="safety-tab-cert-number" className={labelClasses}>Cert Number</label>
                <input id="safety-tab-cert-number"
                  type="text"
                  value={certNumber}
                  onChange={(e) => setCertNumber(e.target.value)}
                  className={inputClasses}
                  placeholder="Optional"
                />
              </div>
              <div>
                <label htmlFor="safety-tab-expiration-date" className={labelClasses}>Expiration Date</label>
                <input id="safety-tab-expiration-date"
                  type="date"
                  value={certExpiration}
                  onChange={(e) => setCertExpiration(e.target.value)}
                  className={inputClasses}
                />
              </div>
            </div>
            <div>
              <label className={labelClasses}>Scan / Document</label>
              {certFileUrl ? (
                <div className="flex items-center gap-2 text-sm text-steel py-2">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  File uploaded
                  <button
                    onClick={() => setCertFileUrl("")}
                    className="text-red-400/60 hover:text-red-400 text-[10px] uppercase tracking-widest ml-2 transition-colors"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <FileUpload
                  accept="image/*,.pdf"
                  onUpload={(result) => setCertFileUrl(result.url)}
                  label="Upload certification scan"
                />
              )}
            </div>
            <button
              onClick={handleAddCertification}
              disabled={savingCert || !certPersonName.trim() || !certType.trim()}
              className="bg-white text-black text-xs uppercase tracking-widest px-6 py-2 hover:bg-steel transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
            >
              {savingCert ? "Saving..." : "Add Certification"}
            </button>
          </div>
        )}

        {plan.certifications.length === 0 ? (
          <EmptyState
            title="No certifications on file."
            detail="Proof that the people doing the risky work are qualified: first aid, drone license, rigging, water safety, pyro. The project's + Add records the person, the certificate type, its expiry date and a scan. Expiring ones are flagged here so you find out before the shoot day, not on it."
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {plan.certifications.map((cert) => {
              const expiryStatus = isExpiringSoon(cert.expirationDate);

              return (
                <div key={cert.id} className="border border-card-border bg-black/40 p-4 group">
                  <div className="flex items-start justify-between mb-2">
                    <div className="min-w-0">
                      <p className="text-sm text-white font-medium truncate">{cert.personName}</p>
                      <p className="text-xs text-steel">{cert.certType}</p>
                    </div>
                    <button
                      onClick={() => handleDeleteCertification(cert.id)}
                      aria-label="Delete certification"
                      className="text-red-400/40 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </div>
                  {cert.certNumber && (
                    <p className="text-[10px] text-muted mb-1">#{cert.certNumber}</p>
                  )}
                  {cert.expirationDate && (
                    <p
                      className={`text-xs ${
                        expiryStatus === "expired"
                          ? "text-red-400"
                          : expiryStatus === "warning"
                          ? "text-amber-400"
                          : "text-muted"
                      }`}
                    >
                      {expiryStatus === "expired" ? "EXPIRED " : expiryStatus === "warning" ? "EXPIRING SOON " : "Exp. "}
                      {formatDate(cert.expirationDate)}
                    </p>
                  )}
                  {cert.fileUrl && (
                    <a
                      href={cert.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] text-steel hover:text-white transition-colors mt-2 uppercase tracking-widest font-[family-name:var(--font-heading)]"
                    >
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                      </svg>
                      View Scan
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Section>

      {/* ═══ FILES ═══ */}
      <Section title="Safety Files" count={plan.files.length}>
        {/* Category tabs */}
        <div className="flex flex-wrap gap-1">
          {FILE_CATEGORIES.map((cat) => {
            const count = plan.files.filter((f) => f.category === cat.value).length;
            return (
              <button
                key={cat.value}
                onClick={() => setActiveFileCategory(cat.value)}
                className={`text-[10px] uppercase tracking-widest px-3 py-1.5 border transition-colors font-[family-name:var(--font-heading)] ${
                  activeFileCategory === cat.value
                    ? "border-steel text-steel"
                    : "border-card-border text-muted hover:text-white"
                }`}
              >
                {cat.label} {count > 0 && `(${count})`}
              </button>
            );
          })}
        </div>

        {/* Files for active category */}
        {filesForCategory.length === 0 ? (
          // Two different situations wear the same empty list here. The
          // category tabs always have one selected, so "no files" can mean the
          // plan has none at all, or that every file it has is filed under
          // another tab. Saying which one saves a producer clicking all five.
          <EmptyState
            title={`No ${FILE_CATEGORIES.find((c) => c.value === activeFileCategory)?.label.toLowerCase()} files uploaded.`}
            detail={
              plan.files.length > 0
                ? `Every file on this safety plan is filed under one of the other category tabs above. The upload box below files into ${FILE_CATEGORIES.find((c) => c.value === activeFileCategory)?.label.toLowerCase()}.`
                : "Certificates of insurance, film permits, location notifications and certification scans live here, filed under the category tab they belong to. Upload the first one with the box below."
            }
          />
        ) : (
          <div className="space-y-1">
            {filesForCategory.map((file) => (
              <div
                key={file.id}
                className="flex items-center justify-between py-2 px-3 border border-card-border/50 group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <svg className="w-4 h-4 text-muted shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                  </svg>
                  <a
                    href={file.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-steel hover:text-white truncate transition-colors"
                  >
                    {file.fileName}
                  </a>
                  {file.notes && (
                    <span className="text-[10px] text-muted truncate">{file.notes}</span>
                  )}
                  <span className="text-[10px] text-muted shrink-0">
                    {formatDate(file.createdAt)}
                  </span>
                </div>
                <button
                  onClick={() => handleDeleteFile(file.id)}
                  aria-label="Delete safety file"
                  className="text-red-400/40 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-2"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Upload for this category */}
        <div className="space-y-2">
          <input aria-label="Optional notes for this file..."
            type="text"
            value={fileNotes}
            onChange={(e) => setFileNotes(e.target.value)}
            className={inputClasses}
            placeholder="Optional notes for this file..."
          />
          <FileUpload
            accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
            onUpload={(result) => handleAddFile(activeFileCategory, result)}
            label={`Upload ${FILE_CATEGORIES.find((c) => c.value === activeFileCategory)?.label.toLowerCase()} file`}
          />
        </div>
      </Section>

      {/* ═══ SAFETY BRIEFING ═══ */}
      <Section title="Safety Briefing" defaultOpen={false}>
        <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-2">
          This content is included in the Production Book
        </p>
        <textarea aria-label="Write the crew safety briefing document here. Include general safety rules, location-specific hazards, emergency procedures, and any special requirements for this production..."
          value={briefingDocument}
          onChange={(e) => setBriefingDocument(e.target.value)}
          onBlur={handleSaveBriefing}
          rows={12}
          className={`${inputClasses} resize-y`}
          placeholder="Write the crew safety briefing document here. Include general safety rules, location-specific hazards, emergency procedures, and any special requirements for this production..."
        />
        {savingBriefing && (
          <p className="text-[10px] text-muted uppercase tracking-widest font-[family-name:var(--font-heading)]">
            Saving...
          </p>
        )}
      </Section>
      {ConfirmDialogEl}
    </div>
  );
}
