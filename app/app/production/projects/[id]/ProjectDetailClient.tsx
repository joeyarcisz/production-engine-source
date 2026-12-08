"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props / fetch-into-state
   effects are kept VERBATIM; PE's stricter compiler rule flags the pattern.
   Revisit per-component when the clone stabilizes. */

import ConnectPrompt from "@/components/integrations/ConnectPrompt";
import { useState, useCallback, useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/app/EmptyState";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { AdminDateInput } from "@/components/admin/AdminDateInput";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { copyText } from "@/lib/clipboard";
import { formatAdminDate } from "@/lib/dates";
import { parseMoney } from "@/lib/money-input";
import { FILE_UPLOAD_ACCEPT } from "@/lib/portal-types";
import { AdminFetchError, adminJson, adminOk, adminErrorMessage } from "@/lib/admin-fetch";
import {
  stageAssetCount,
  waitForStageAssets,
  assetWaitPendingMessage,
} from "@/lib/portal-asset-upload-wait";
import type { ProjectDetail, LocationOption } from "@/lib/production-types";
import type { ReadinessCategoryKey } from "@/lib/production-intelligence/types";
import DuplicateProjectDialog from "@/components/admin/production/DuplicateProjectDialog";
import OverviewTab from "./tabs/OverviewTab";
import CrewTab from "./tabs/CrewTab";
import type { CrewMemberOption } from "./tabs/CrewTab";
import CallSheetsTab from "./tabs/CallSheetsTab";
import ShotListsTab from "./tabs/ShotListsTab";
import ScheduleTab from "./tabs/ScheduleTab";
import TasksTab from "./tabs/TasksTab";
import CreativeTab from "./tabs/CreativeTab";
import SafetyTab from "./tabs/SafetyTab";
import MediaTab from "./tabs/MediaTab";
import CastTab from "./tabs/CastTab";
import TravelTab from "./tabs/TravelTab";
import FilesTab from "./tabs/FilesTab";
import BudgetTab from "./tabs/BudgetTab";
import EquipmentTab from "./tabs/EquipmentTab";
import LocationsTab from "./tabs/LocationsTab";
import DocumentsTab from "./tabs/DocumentsTab";
import type { EquipmentItem } from "@/components/admin/production/EquipmentSelector";
import {
  ALL_COMMAND_TABS,
  getVisibleTabs,
  type CommandTab,
} from "@/lib/project-phase-tabs";
import { DELIVERABLE_ENTRY_TAB } from "@/lib/deliverable-entry";
interface ContactOption {
  id: string;
  name: string;
  company: string | null;
}

interface ProjectDetailClientProps {
  /** The workspace's own name and logo, for the Overview's logo strip. */
  workspaceBrand?: { companyName: string; logoUrl: string | null };
  project: ProjectDetail;
  workspaceTimeZone: string;
  crewMembers: CrewMemberOption[];
  contacts: ContactOption[];
  locations: LocationOption[];
  inventory: EquipmentItem[];
  inventoryCategories: string[];
  /**
   * Rendered on the server and passed down, so the whole audit payload does
   * not cross the RSC boundary to a client component that only draws it.
   */
  truthStrip: ReactNode;
  initialTabParam?: string | null;
  initialEditParam?: string | null;
}

type Tab = CommandTab;
// activeMode is preserved as state for openPlanTab/useEffect bookkeeping but is
// no longer read by JSX (the legacy mode bar is gone, the ProjectShell's search
// dropdown is the canonical navigation). Kept as a string union so the helpers
// that toggle it (modeForTab, openPlanTab) keep typing intact.
type DetailMode = "intelligence" | "work" | "creative" | "plan" | "tools";

const SHOW_ALL_TABS_STORAGE_KEY = "pe_command_show_all_tabs";
const WORKSPACE_TABS = ALL_COMMAND_TABS.filter((tab) => tab !== "command");

type PlanModule = {
  tab: Tab;
  label: string;
  category?: ReadinessCategoryKey;
  creativeCue?: string;
  priority?: "primary" | "secondary";
};

const PHASE_PLAN_MODULES: Record<ProjectDetail["phase"], PlanModule[]> = {
  brief: [
    {
      tab: "creative",
      label: "Creative",
      category: "creative",
      priority: "primary",
    },
    { tab: "overview", label: "Scope", priority: "primary" },
    {
      tab: "media",
      label: "Deliverables",
      category: "deliverables",
      priority: "primary",
    },
    {
      tab: "budget",
      label: "Estimates",
      category: "budget",
      priority: "primary",
    },
    { tab: "files", label: "Files", priority: "primary" },
    { tab: "command", label: "Status", priority: "primary" },
  ],
  scope_bid: [
    {
      tab: "creative",
      label: "Creative",
      category: "creative",
      priority: "primary",
    },
    { tab: "overview", label: "Scope", priority: "primary" },
    {
      tab: "media",
      label: "Deliverables",
      category: "deliverables",
      priority: "primary",
    },
    {
      tab: "budget",
      label: "Estimates",
      category: "budget",
      priority: "primary",
    },
    { tab: "files", label: "Files", priority: "primary" },
    { tab: "command", label: "Status", priority: "primary" },
  ],
  awarded: [
    {
      tab: "schedule",
      label: "Schedule",
      category: "schedule",
      priority: "primary",
    },
    { tab: "crew", label: "Crew", category: "crew", priority: "primary" },
    { tab: "travel", label: "Travel", priority: "primary" },
    {
      tab: "locations",
      label: "Locations",
      category: "locations",
      priority: "primary",
    },
    {
      tab: "equipment",
      label: "Equipment",
      category: "equipment",
      priority: "primary",
    },
    { tab: "safety", label: "Safety", category: "safety", priority: "primary" },
    {
      tab: "safety",
      label: "Permits",
      category: "permits",
      priority: "primary",
    },
    {
      tab: "safety",
      label: "Insurance",
      category: "insurance",
      priority: "primary",
    },
    {
      tab: "callsheets",
      label: "Call Sheets",
      category: "callSheets",
      priority: "primary",
    },
    { tab: "budget", label: "Budget", category: "budget", priority: "primary" },
  ],
  pre_pro: [
    {
      tab: "schedule",
      label: "Schedule",
      category: "schedule",
      priority: "primary",
    },
    { tab: "crew", label: "Crew", category: "crew", priority: "primary" },
    { tab: "travel", label: "Travel", priority: "primary" },
    {
      tab: "locations",
      label: "Locations",
      category: "locations",
      priority: "primary",
    },
    {
      tab: "equipment",
      label: "Equipment",
      category: "equipment",
      priority: "primary",
    },
    { tab: "safety", label: "Safety", category: "safety", priority: "primary" },
    {
      tab: "safety",
      label: "Permits",
      category: "permits",
      priority: "primary",
    },
    {
      tab: "safety",
      label: "Insurance",
      category: "insurance",
      priority: "primary",
    },
    {
      tab: "callsheets",
      label: "Call Sheets",
      category: "callSheets",
      priority: "primary",
    },
    { tab: "budget", label: "Budget", category: "budget", priority: "primary" },
  ],
  shoot: [
    { tab: "command", label: "Today", priority: "primary" },
    {
      tab: "callsheets",
      label: "Call Sheet",
      category: "callSheets",
      priority: "primary",
    },
    {
      tab: "schedule",
      label: "Schedule",
      category: "schedule",
      priority: "primary",
    },
    { tab: "crew", label: "Crew", category: "crew", priority: "primary" },
    { tab: "travel", label: "Travel", priority: "primary" },
    {
      tab: "locations",
      label: "Locations",
      category: "locations",
      priority: "primary",
    },
    {
      tab: "equipment",
      label: "Equipment",
      category: "equipment",
      priority: "primary",
    },
    { tab: "safety", label: "Safety", category: "safety", priority: "primary" },
    { tab: "tasks", label: "Notes", priority: "primary" },
    { tab: "files", label: "Files", priority: "primary" },
  ],
  post: [
    {
      tab: "media",
      label: "Post",
      category: "postWrap",
      priority: "primary",
    },
    {
      tab: "media",
      label: "Edit / Cuts",
      category: "deliverables",
      priority: "primary",
    },
    {
      tab: "media",
      label: "Revisions",
      category: "clientApprovals",
      priority: "primary",
    },
    {
      tab: "portal",
      label: "Client Review",
      category: "clientApprovals",
      priority: "primary",
    },
    {
      tab: "media",
      label: "Deliverables",
      category: "deliverables",
      priority: "primary",
    },
    { tab: "files", label: "Files / Media", priority: "primary" },
    { tab: "documents", label: "Documents", priority: "primary" },
    { tab: "budget", label: "Budget", category: "budget", priority: "primary" },
    {
      tab: "budget",
      label: "Wrap / Billing",
      category: "postWrap",
      priority: "primary",
    },
    { tab: "crew", label: "Crew", category: "crew", priority: "secondary" },
    { tab: "cast", label: "Cast", priority: "secondary" },
    {
      tab: "equipment",
      label: "Equipment",
      category: "equipment",
      priority: "secondary",
    },
    {
      tab: "locations",
      label: "Locations",
      category: "locations",
      priority: "secondary",
    },
    {
      tab: "safety",
      label: "Safety",
      category: "safety",
      priority: "secondary",
    },
    {
      tab: "safety",
      label: "Permits",
      category: "permits",
      priority: "secondary",
    },
    {
      tab: "safety",
      label: "Insurance",
      category: "insurance",
      priority: "secondary",
    },
    {
      tab: "callsheets",
      label: "Call Sheets",
      category: "callSheets",
      priority: "secondary",
    },
  ],
  wrap: [
    {
      tab: "media",
      label: "Final Deliverables",
      category: "deliverables",
      priority: "primary",
    },
    {
      tab: "portal",
      label: "Client Approval",
      category: "clientApprovals",
      priority: "primary",
    },
    {
      tab: "crew",
      label: "Crew Payments",
      category: "crew",
      priority: "primary",
    },
    { tab: "documents", label: "Documents", priority: "primary" },
    {
      tab: "budget",
      label: "Ready to Bill",
      category: "postWrap",
      priority: "primary",
    },
    {
      tab: "budget",
      label: "Actuals",
      category: "budget",
      priority: "primary",
    },
    {
      tab: "tasks",
      label: "Closeout",
      category: "postWrap",
      priority: "primary",
    },
    { tab: "files", label: "Archive", priority: "primary" },
  ],
  closed: [
    {
      tab: "media",
      label: "Final Deliverables",
      category: "deliverables",
      priority: "primary",
    },
    {
      tab: "portal",
      label: "Client Approval",
      category: "clientApprovals",
      priority: "primary",
    },
    { tab: "files", label: "Archive", priority: "primary" },
  ],
};

function defaultPlanTabForPhase(phase: ProjectDetail["phase"]): Tab {
  return (
    PHASE_PLAN_MODULES[phase].find((module) => module.tab !== "command")?.tab ??
    "overview"
  );
}

function modeForTab(tab: Tab): DetailMode {
  if (tab === "command") return "intelligence";
  return "tools";
}

export default function ProjectDetailClient({
  project: initialProject,
  workspaceTimeZone,
  workspaceBrand,
  crewMembers,
  contacts,
  locations,
  inventory,
  inventoryCategories,
  truthStrip,
  initialTabParam,
  initialEditParam,
}: ProjectDetailClientProps) {
  const router = useRouter();
  const { ConfirmDialogEl } = useConfirmDialog();
  const [project, setProject] = useState(initialProject);
  const defaultInitialTab: Tab = "overview";
  // Read the initial tab from ?tab= so deep-links (e.g. the Estimate lock
  // banner's "Open Budget" link) land on the right tab instead of Overview.
  const initialTabFromUrl = (() => {
    const t = initialTabParam;
    if (!t) return null;
    if (t === "command") return null;
    return (WORKSPACE_TABS as string[]).includes(t) ? (t as Tab) : null;
  })();
  const [activeMode, setActiveMode] = useState<DetailMode>("tools");
  const [activeTab, setActiveTab] = useState<Tab>(
    initialTabFromUrl ?? defaultInitialTab,
  );
  const [editing, setEditing] = useState(initialEditParam === "scope");
  // Set when the producer takes the Overview deliverables control, so the
  // structured form is already open when the Media tab mounts.
  const [openDeliverableForm, setOpenDeliverableForm] = useState(false);
  const [saving, setSaving] = useState(false);
  // If the deep-link targets a tab that's not in the current phase's default
  // set (e.g. Budget before pre_pro), force "show all tabs" on so the tab
  // button is visible and the producer can navigate back.
  const [showAllTabs, setShowAllTabs] = useState(
    initialTabFromUrl
      ? !getVisibleTabs(initialProject.phase, false).has(initialTabFromUrl)
      : false,
  );
  const [showDuplicate, setShowDuplicate] = useState(false);

  useEffect(() => {
    setProject(initialProject);
  }, [
    initialProject,
    initialProject.id,
    initialProject.phase,
    initialProject.status,
    initialProject.updatedAt,
  ]);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(SHOW_ALL_TABS_STORAGE_KEY);
      if (stored === "true") setShowAllTabs(true);
    } catch {
      // localStorage unavailable; keep default
    }
  }, []);

  useEffect(() => {
    const t = initialTabParam;
    if (!t || !(ALL_COMMAND_TABS as string[]).includes(t)) return;
    const nextTab =
      t === "command" ? defaultPlanTabForPhase(project.phase) : (t as Tab);
    setActiveTab(nextTab);
    setActiveMode(modeForTab(nextTab));
    if (!getVisibleTabs(project.phase, showAllTabs).has(nextTab)) {
      setShowAllTabs(true);
    }
  }, [initialTabParam, project.phase, showAllTabs]);

  useEffect(() => {
    if (initialEditParam !== "scope") return;
    setActiveTab("overview");
    setActiveMode("tools");
    setEditing(true);
    const frame = window.requestAnimationFrame(() => {
      document.getElementById("project-scope-fields")?.scrollIntoView({
        block: "start",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialEditParam]);

  // When phase changes or the filter toggles, make sure activeTab is still
  // visible. If it isn't, drop back to the first current-phase working module.
  useEffect(() => {
    const visible =
      activeMode === "tools"
        ? new Set(WORKSPACE_TABS)
        : getVisibleTabs(project.phase, showAllTabs);
    setActiveTab((current) =>
      current !== "command" && visible.has(current)
        ? current
        : defaultPlanTabForPhase(project.phase),
    );
  }, [activeMode, project.phase, showAllTabs]);

  const [error, setError] = useState("");

  // Editable fields
  const [editTitle, setEditTitle] = useState(project.title);
  const [editClientName, setEditClientName] = useState(
    project.clientName ?? "",
  );
  const [editProjectType, setEditProjectType] = useState(
    project.projectType ?? "",
  );
  const [editDescription, setEditDescription] = useState(
    project.description ?? "",
  );
  const [editNotes, setEditNotes] = useState(project.notes ?? "");
  const [editStartDate, setEditStartDate] = useState(
    project.startDate ? project.startDate.split("T")[0] : "",
  );
  const [editEndDate, setEditEndDate] = useState(
    project.endDate ? project.endDate.split("T")[0] : "",
  );
  const [editBudgetLow, setEditBudgetLow] = useState(
    project.budgetLow?.toString() ?? "",
  );
  const [editBudgetHigh, setEditBudgetHigh] = useState(
    project.budgetHigh?.toString() ?? "",
  );
  const [editContactId, setEditContactId] = useState(project.contactId ?? "");
  const [editDirector, setEditDirector] = useState(project.director ?? "");
  const [editProducer, setEditProducer] = useState(project.producer ?? "");
  const [editPoNumber, setEditPoNumber] = useState(project.poNumber ?? "");
  const [editDeliverables, setEditDeliverables] = useState(
    project.deliverableNotes ?? "",
  );
  const [editShootLocation, setEditShootLocation] = useState(
    project.shootLocation ?? "",
  );
  const [editAgency, setEditAgency] = useState(project.agency ?? "");
  const [editColor, setEditColor] = useState<string | null>(
    project.color ?? null,
  );

  const handleSaveOverview = useCallback(async () => {
    setSaving(true);
    setError("");
    try {
      const updated = await adminJson<ProjectDetail>(
        `/api/production/projects/${project.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            title: editTitle.trim(),
            clientName: editClientName.trim() || null,
            contactId: editContactId || null,
            projectType: editProjectType || null,
            description: editDescription.trim() || null,
            notes: editNotes.trim() || null,
            startDate: editStartDate || null,
            endDate: editEndDate || null,
            budgetLow: parseMoney(editBudgetLow),
            budgetHigh: parseMoney(editBudgetHigh),
            director: editDirector.trim() || null,
            producer: editProducer.trim() || null,
            poNumber: editPoNumber.trim() || null,
            deliverableNotes: editDeliverables.trim() || null,
            shootLocation: editShootLocation.trim() || null,
            agency: editAgency.trim() || null,
            color: editColor,
          }),
        },
      );
      // Resolve the linked contact from the contacts list
      const linkedContact = editContactId
        ? (contacts.find((c) => c.id === editContactId) ?? null)
        : null;
      setProject((prev) => ({
        ...prev,
        title: updated.title,
        clientName: updated.clientName,
        contactId: updated.contactId,
        contact: linkedContact
          ? {
              id: linkedContact.id,
              name: linkedContact.name,
              company: linkedContact.company,
            }
          : null,
        projectType: updated.projectType,
        description: updated.description,
        notes: updated.notes,
        startDate: updated.startDate,
        endDate: updated.endDate,
        budgetLow: updated.budgetLow,
        budgetHigh: updated.budgetHigh,
        director: updated.director,
        producer: updated.producer,
        poNumber: updated.poNumber,
        deliverableNotes: updated.deliverableNotes,
        shootLocation: updated.shootLocation,
        agency: updated.agency,
        color: updated.color,
      }));
      setEditing(false);
    } catch (error) {
      setError(
        adminErrorMessage(
          error,
          "The project changes could not be saved. Try again.",
        ),
      );
    } finally {
      setSaving(false);
    }
  }, [
    project.id,
    editTitle,
    editClientName,
    editContactId,
    editProjectType,
    editDescription,
    editNotes,
    editStartDate,
    editEndDate,
    editBudgetLow,
    editBudgetHigh,
    editDirector,
    editProducer,
    editPoNumber,
    editDeliverables,
    editShootLocation,
    editAgency,
    editColor,
    contacts,
  ]);

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const labelClasses =
    "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";
  const selectClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer";

  function renderPlanDetail() {
    if (activeTab === "command") return null;

    if (activeTab === "overview") {
      return (
        <OverviewTab
          project={project}
          workspaceTimeZone={workspaceTimeZone}
          workspaceBrand={workspaceBrand}
          onViewBudget={() => {
            setActiveTab("budget");
            router.push(`/app/production/projects/${project.id}?tab=budget`);
          }}
          onTrackDeliverables={() => {
            setOpenDeliverableForm(true);
            setActiveMode(modeForTab(DELIVERABLE_ENTRY_TAB));
            setActiveTab(DELIVERABLE_ENTRY_TAB);
            router.push(
              `/app/production/projects/${project.id}?tab=${DELIVERABLE_ENTRY_TAB}`,
            );
          }}
          editing={editing}
          saving={saving}
          onEdit={() => setEditing(true)}
          onCancel={() => {
            setEditing(false);
            setEditTitle(project.title);
            setEditClientName(project.clientName ?? "");
            setEditContactId(project.contactId ?? "");
            setEditProjectType(project.projectType ?? "");
            setEditDescription(project.description ?? "");
            setEditNotes(project.notes ?? "");
            setEditStartDate(
              project.startDate ? project.startDate.split("T")[0] : "",
            );
            setEditEndDate(
              project.endDate ? project.endDate.split("T")[0] : "",
            );
            setEditBudgetLow(project.budgetLow?.toString() ?? "");
            setEditBudgetHigh(project.budgetHigh?.toString() ?? "");
            setEditDirector(project.director ?? "");
            setEditProducer(project.producer ?? "");
            setEditPoNumber(project.poNumber ?? "");
            setEditDeliverables(project.deliverableNotes ?? "");
            setEditShootLocation(project.shootLocation ?? "");
            setEditAgency(project.agency ?? "");
          }}
          onSave={handleSaveOverview}
          onLogoUpdated={(url) =>
            setProject((prev) => ({ ...prev, clientLogoUrl: url }))
          }
          onContactUpdated={(contact) => {
            setEditContactId(contact?.id ?? "");
            setProject((prev) => ({
              ...prev,
              contactId: contact?.id ?? null,
              contact: contact
                ? {
                    id: contact.id,
                    name: contact.name,
                    company: contact.company,
                  }
                : null,
            }));
          }}
          editFields={{
            title: editTitle,
            setTitle: setEditTitle,
            clientName: editClientName,
            setClientName: setEditClientName,
            contactId: editContactId,
            setContactId: setEditContactId,
            projectType: editProjectType,
            setProjectType: setEditProjectType,
            description: editDescription,
            setDescription: setEditDescription,
            notes: editNotes,
            setNotes: setEditNotes,
            startDate: editStartDate,
            setStartDate: setEditStartDate,
            endDate: editEndDate,
            setEndDate: setEditEndDate,
            budgetLow: editBudgetLow,
            setBudgetLow: setEditBudgetLow,
            budgetHigh: editBudgetHigh,
            setBudgetHigh: setEditBudgetHigh,
            director: editDirector,
            setDirector: setEditDirector,
            producer: editProducer,
            setProducer: setEditProducer,
            poNumber: editPoNumber,
            setPoNumber: setEditPoNumber,
            deliverableNotes: editDeliverables,
            setDeliverableNotes: setEditDeliverables,
            shootLocation: editShootLocation,
            setShootLocation: setEditShootLocation,
            agency: editAgency,
            setAgency: setEditAgency,
            color: editColor,
            setColor: setEditColor,
          }}
          contacts={contacts}
          inputClasses={inputClasses}
          labelClasses={labelClasses}
          selectClasses={selectClasses}
        />
      );
    }

    if (activeTab === "creative") {
      return (
        <CreativeTab
          projectId={project.id}
          project={project}
          onNorthStarSaved={(description) =>
            setProject((prev) => ({ ...prev, description }))
          }
        />
      );
    }
    if (activeTab === "safety") return <SafetyTab projectId={project.id} />;
    if (activeTab === "crew") {
      return (
        <CrewTab
          projectId={project.id}
          project={project}
          crew={project.projectCrew}
          crewMembers={crewMembers}
          onUpdate={() => router.refresh()}
        />
      );
    }
    if (activeTab === "cast") return <CastTab projectId={project.id} />;
    if (activeTab === "travel") return <TravelTab projectId={project.id} />;
    if (activeTab === "callsheets")
      return (
        <CallSheetsTab
          projectId={project.id}
          callSheets={project.callSheets}
          scheduleDays={project.scheduleDays}
        />
      );
    if (activeTab === "shotlists") {
      return (
        <ShotListsTab
          projectId={project.id}
          shotLists={project.shotLists}
          scheduleDays={project.scheduleDays}
        />
      );
    }
    if (activeTab === "schedule") {
      return (
        <ScheduleTab
          projectId={project.id}
          scheduleDays={project.scheduleDays}
          locations={locations}
          callSheets={project.callSheets}
        />
      );
    }
    if (activeTab === "tasks") return <TasksTab projectId={project.id} />;
    if (activeTab === DELIVERABLE_ENTRY_TAB)
      return (
        <div className="space-y-4">
          <ConnectPrompt provider="frameio" />
          <MediaTab
            projectId={project.id}
            initialShowDeliverableForm={openDeliverableForm}
            deliverableNotes={project.deliverableNotes}
          />
        </div>
      );
    if (activeTab === "files")
      return (
        <div className="space-y-4">
          <ConnectPrompt provider="google_drive" />
          <FilesTab projectId={project.id} />
        </div>
      );
    if (activeTab === "budget") return <BudgetTab projectId={project.id} />;
    if (activeTab === "equipment")
      return (
        <EquipmentTab
          projectId={project.id}
          equipment={project.projectEquipment}
          inventory={inventory}
          inventoryCategories={inventoryCategories}
          onUpdate={() => router.refresh()}
        />
      );
    if (activeTab === "locations")
      return <LocationsTab projectId={project.id} />;
    if (activeTab === "documents")
      return <DocumentsTab projectId={project.id} />;
    if (activeTab === "portal") return <PortalTab projectId={project.id} />;

    return null;
  }

  // Renders the active tab content. The chrome that used to wrap this
  // (legacy project header, mode bar, tab button strip) is gone, replaced by
  // the new ProjectShell wrapping this whole component upstream. The Project
  // Tools "Direct project records" tab button strip is removed because the
  // ProjectShell's search dropdown is the canonical way to navigate to a tab.
  function renderProjectTools() {
    return <div className="space-y-4">{renderPlanDetail()}</div>;
  }

  // Render contract for the Phase 1 redesign:
  // - The new ProjectShell (in page.tsx) renders the only chrome:
  //   sticky header (back + identity + Production Book HOME anchor) and the
  //   universal search dropdown. The legacy in-component project header,
  //   mode bar, plan grid, command view, and tab button strip are gone.
  // - This component now renders only the active tab content. State, edit
  //   mode, and tab switching (driven by ?tab= query) are preserved.
  return (
    <AdminPaperPage width="wide" className="space-y-6">
      {truthStrip}

      {error ? (
        <p className="text-red-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
          {error}
        </p>
      ) : null}

      {renderProjectTools()}

      {ConfirmDialogEl}
      <DuplicateProjectDialog
        projectId={project.id}
        projectTitle={project.title}
        open={showDuplicate}
        onClose={() => setShowDuplicate(false)}
      />
    </AdminPaperPage>
  );
}

function PortalTab({ projectId }: { projectId: string }) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [config, setConfig] = useState<{
    stage: string;
    description: string | null;
    milestones: { label: string; date: string; completed: boolean }[];
  } | null>(null);
  const [clients, setClients] = useState<
    {
      id: string;
      email: string;
      name: string;
      company: string | null;
      role: string;
      lastLoginAt: string | null;
    }[]
  >([]);
  const [codes, setCodes] = useState<
    {
      id: string;
      code: string;
      label: string | null;
      expiresAt: string | null;
      maxUses: number | null;
      useCount: number;
    }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [portalError, setPortalError] = useState<string | null>(null);

  // Invite form
  const [showInvite, setShowInvite] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteCompany, setInviteCompany] = useState("");
  const [setupLink, setSetupLink] = useState("");

  // Code form
  const [showCodeForm, setShowCodeForm] = useState(false);
  const [codeLabel, setCodeLabel] = useState("");

  // Milestone form
  const [newMilestoneLabel, setNewMilestoneLabel] = useState("");
  const [newMilestoneDate, setNewMilestoneDate] = useState("");

  // Tasks
  const [tasks, setTasks] = useState<{
    clientRequests: {
      id: string;
      title: string;
      description: string | null;
      status: string;
      priority: string;
      createdByName: string;
      dueDate: string | null;
      createdAt: string;
    }[];
    assignedToClient: {
      id: string;
      title: string;
      description: string | null;
      status: string;
      priority: string;
      dueDate: string | null;
      createdAt: string;
    }[];
  }>({ clientRequests: [], assignedToClient: [] });
  const [showAssignTask, setShowAssignTask] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDesc, setTaskDesc] = useState("");
  const [taskPriority, setTaskPriority] = useState("normal");
  const [taskDueDate, setTaskDueDate] = useState("");

  // Assets
  const [assets, setAssets] = useState<
    Record<
      string,
      {
        id: string;
        fileName: string;
        fileSize: number;
        fileType: string;
        blobUrl: string;
        uploadedBy: string;
        uploadedByName: string;
        createdAt: string;
      }[]
    >
  >({});
  const [expandedAssetStage, setExpandedAssetStage] = useState<string | null>(
    null,
  );
  const [uploadingStage, setUploadingStage] = useState<string | null>(null);
  const [assetUploadError, setAssetUploadError] = useState<string | null>(null);
  const [assetUploadPending, setAssetUploadPending] = useState<string | null>(
    null,
  );

  // Screening Room
  const [screeningDeliverables, setScreeningDeliverables] = useState<
    {
      id: string;
      title: string;
      status: string;
      format: string | null;
      blobUrl: string | null;
      externalUrl: string | null;
      clientVisible: boolean;
      downloadableFiles: {
        id: string;
        formatLabel: string;
        fileName: string;
      }[];
    }[]
  >([]);
  const [expandedDeliverable, setExpandedDeliverable] = useState<string | null>(
    null,
  );
  const [uploadingDeliverable, setUploadingDeliverable] = useState<
    string | null
  >(null);
  const [deliverableUploadError, setDeliverableUploadError] = useState<
    string | null
  >(null);

  async function loadAll() {
    setPortalError(null);
    try {
      const [
        nextConfig,
        nextClients,
        nextCodes,
        nextTasks,
        nextAssets,
        nextDeliverables,
      ] = await Promise.all([
        // A project has no portal config row until the first save, and the
        // config route answers that with 404. Treating it as an error here
        // rejected the whole Promise.all, so a fresh project's tab showed
        // "Portal config not found" and never loaded its clients, codes,
        // tasks or assets: an access code created on this tab did not
        // appear in the list under it.
        adminJson<typeof config>(`/api/admin/portal/${projectId}/config`).catch(
          (error: unknown) => {
            if (error instanceof AdminFetchError && error.status === 404) return null;
            throw error;
          },
        ),
        adminJson<typeof clients>(`/api/admin/portal/${projectId}/clients`),
        adminJson<typeof codes>(`/api/admin/portal/${projectId}/codes`),
        adminJson<typeof tasks>(`/api/admin/portal/${projectId}/tasks`),
        adminJson<typeof assets>(`/api/admin/portal/${projectId}/assets`),
        adminJson<typeof screeningDeliverables>(
          `/api/admin/portal/${projectId}/deliverables`,
        ),
      ]);
      setConfig(nextConfig);
      setClients(nextClients);
      setCodes(nextCodes);
      setTasks(nextTasks);
      setAssets(nextAssets);
      setScreeningDeliverables(nextDeliverables);
    } catch (error) {
      setPortalError(
        adminErrorMessage(
          error,
          "Portal settings could not be loaded. Try again.",
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    loadAll();
  }, [projectId]);

  async function saveConfig(data: Record<string, unknown>) {
    setSaving(true);
    setPortalError(null);
    try {
      const nextConfig = await adminJson<typeof config>(
        `/api/admin/portal/${projectId}/config`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
      );
      setConfig(nextConfig);
    } catch (error) {
      setPortalError(
        adminErrorMessage(
          error,
          "Portal settings could not be saved. Try again.",
        ),
      );
    } finally {
      setSaving(false);
    }
  }

  async function inviteClient() {
    if (!inviteEmail.trim() || !inviteName.trim()) return;
    setPortalError(null);
    try {
      const data = await adminJson<{ setupLink?: string }>(
        `/api/admin/portal/${projectId}/clients`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: inviteEmail,
            name: inviteName,
            company: inviteCompany,
          }),
        },
      );
      if (data.setupLink) setSetupLink(data.setupLink);
      setInviteEmail("");
      setInviteName("");
      setInviteCompany("");
      loadAll();
    } catch (error) {
      setPortalError(
        adminErrorMessage(
          error,
          "The client invite could not be sent. Try again.",
        ),
      );
    }
  }

  async function revokeClient(clientId: string) {
    if (
      !(await confirm({
        message: "Revoke this client's access?",
        destructive: true,
      }))
    )
      return;
    setPortalError(null);
    try {
      await adminOk(`/api/admin/portal/${projectId}/clients/${clientId}`, {
        method: "DELETE",
      });
      loadAll();
    } catch (error) {
      setPortalError(
        adminErrorMessage(
          error,
          "Client access could not be revoked. Try again.",
        ),
      );
    }
  }

  async function createCode() {
    setPortalError(null);
    try {
      await adminOk(`/api/admin/portal/${projectId}/codes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: codeLabel }),
      });
      setCodeLabel("");
      setShowCodeForm(false);
      loadAll();
    } catch (error) {
      setPortalError(
        adminErrorMessage(
          error,
          "The access code could not be created. Try again.",
        ),
      );
    }
  }

  async function revokeCode(codeId: string) {
    setPortalError(null);
    try {
      await adminOk(`/api/admin/portal/${projectId}/codes/${codeId}`, {
        method: "DELETE",
      });
      loadAll();
    } catch (error) {
      setPortalError(
        adminErrorMessage(
          error,
          "The access code could not be revoked. Try again.",
        ),
      );
    }
  }

  function addMilestone() {
    if (!newMilestoneLabel.trim() || !newMilestoneDate) return;
    const milestones = [
      ...(config?.milestones || []),
      {
        label: newMilestoneLabel.trim(),
        date: newMilestoneDate,
        completed: false,
      },
    ];
    saveConfig({ milestones });
    setNewMilestoneLabel("");
    setNewMilestoneDate("");
  }

  function toggleMilestone(index: number) {
    const milestones = [...(config?.milestones || [])];
    milestones[index] = {
      ...milestones[index],
      completed: !milestones[index].completed,
    };
    saveConfig({ milestones });
  }

  function removeMilestone(index: number) {
    const milestones = (config?.milestones || []).filter((_, i) => i !== index);
    saveConfig({ milestones });
  }

  async function assignTask() {
    if (!taskTitle.trim()) return;
    setPortalError(null);
    try {
      await adminOk(`/api/admin/portal/${projectId}/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: taskTitle.trim(),
          description: taskDesc.trim() || null,
          priority: taskPriority,
          dueDate: taskDueDate || null,
        }),
      });
      setTaskTitle("");
      setTaskDesc("");
      setTaskPriority("normal");
      setTaskDueDate("");
      setShowAssignTask(false);
      loadAll();
    } catch (error) {
      setPortalError(
        adminErrorMessage(
          error,
          "The client task could not be assigned. Try again.",
        ),
      );
    }
  }

  async function updateTaskStatus(taskId: string, status: string) {
    setPortalError(null);
    try {
      await adminOk(`/api/admin/portal/${projectId}/tasks/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      loadAll();
    } catch (error) {
      setPortalError(
        adminErrorMessage(
          error,
          "The task status could not be updated. Try again.",
        ),
      );
    }
  }

  async function deleteTask(taskId: string) {
    if (!(await confirm({ message: "Delete this task?", destructive: true })))
      return;
    setPortalError(null);
    try {
      await adminOk(`/api/admin/portal/${projectId}/tasks/${taskId}`, {
        method: "DELETE",
      });
      loadAll();
    } catch (error) {
      setPortalError(
        adminErrorMessage(error, "The task could not be deleted. Try again."),
      );
    }
  }

  async function handleAdminUpload(stage: string, files: FileList) {
    setUploadingStage(stage);
    setAssetUploadError(null);
    setAssetUploadPending(null);
    const fileList = Array.from(files);
    const fetchStageAssets = () =>
      adminJson<typeof assets>(`/api/admin/portal/${projectId}/assets`);
    try {
      const baseline = await fetchStageAssets().catch(() => {
        // failure-honesty: silent because the count falls back to the list
        // already on screen, and the poll after the upload reports its own outcome
        return null;
      });
      const baselineCount = stageAssetCount(baseline ?? assets, stage);
      const { uploadLinkedFile } = await import("@/lib/private-blob-upload-client");
      for (const file of fileList) {
        await uploadLinkedFile(file, file.name, {
          handleUploadUrl: `/api/admin/portal/${projectId}/assets/upload`,
          clientPayload: JSON.stringify({ stage, fileSize: file.size }),
        });
      }
      const arrived = await waitForStageAssets({
        fetchAssets: fetchStageAssets,
        stage,
        baselineCount,
        added: fileList.length,
      });
      loadAll();
      if (arrived == null) {
        setAssetUploadPending(assetWaitPendingMessage(fileList.length));
      }
    } catch (error) {
      setAssetUploadError(
        adminErrorMessage(error, "The upload failed. Try again."),
      );
    } finally {
      setUploadingStage(null);
    }
  }

  async function deleteAsset(assetId: string) {
    if (!(await confirm({ message: "Delete this file?", destructive: true })))
      return;
    setAssetUploadError(null);
    try {
      await adminOk(`/api/admin/portal/${projectId}/assets/${assetId}`, {
        method: "DELETE",
      });
      loadAll();
    } catch (error) {
      setAssetUploadError(
        adminErrorMessage(error, "The file could not be deleted. Try again."),
      );
    }
  }

  // Screening Room functions
  async function toggleClientVisible(deliverableId: string, current: boolean) {
    setDeliverableUploadError(null);
    try {
      await adminOk(
        `/api/admin/portal/${projectId}/deliverables/${deliverableId}/media`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientVisible: !current }),
        },
      );
      loadAll();
    } catch (error) {
      setDeliverableUploadError(
        adminErrorMessage(
          error,
          "Client visibility could not be updated. Try again.",
        ),
      );
    }
  }

  async function updateExternalUrl(deliverableId: string, url: string) {
    setDeliverableUploadError(null);
    try {
      await adminOk(
        `/api/admin/portal/${projectId}/deliverables/${deliverableId}/media`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ externalUrl: url }),
        },
      );
    } catch (error) {
      setDeliverableUploadError(
        adminErrorMessage(
          error,
          "The external URL could not be saved. Try again.",
        ),
      );
    }
  }

  async function handleDeliverableFileUpload(
    deliverableId: string,
    files: FileList,
  ) {
    setUploadingDeliverable(deliverableId);
    setDeliverableUploadError(null);
    try {
      const { uploadLinkedFile } = await import("@/lib/private-blob-upload-client");
      for (const file of Array.from(files)) {
        const blob = await uploadLinkedFile(file, file.name, {
          handleUploadUrl: `/api/uploads`,
        });
        await adminOk(
          `/api/admin/portal/${projectId}/deliverables/${deliverableId}/files`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              fileName: file.name,
              fileSize: file.size,
              fileType: file.type,
              blobUrl: blob.url,
              formatLabel: file.name.split(".").pop()?.toUpperCase() || "FILE",
            }),
          },
        );
      }
      loadAll();
    } catch (error) {
      setDeliverableUploadError(
        adminErrorMessage(error, "The upload failed. Try again."),
      );
    } finally {
      setUploadingDeliverable(null);
    }
  }

  async function deleteDownloadableFile(deliverableId: string, fileId: string) {
    if (
      !(await confirm({
        message: "Delete this downloadable file?",
        destructive: true,
      }))
    )
      return;
    setDeliverableUploadError(null);
    try {
      await adminOk(
        `/api/admin/portal/${projectId}/deliverables/${deliverableId}/files?fileId=${fileId}`,
        {
          method: "DELETE",
        },
      );
      loadAll();
    } catch (error) {
      setDeliverableUploadError(
        adminErrorMessage(error, "The file could not be deleted. Try again."),
      );
    }
  }

  function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  const portalLabelClasses =
    "text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";
  const portalInputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors";
  const portalSelectClasses =
    "bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors";

  const stages = [
    { key: "discovery", label: "Discovery" },
    { key: "creative_development", label: "Creative Development" },
    { key: "pre_production", label: "Pre-Production" },
    { key: "shoot", label: "Shoot" },
    { key: "edit", label: "Edit" },
    { key: "color_sound", label: "Color & Sound" },
    { key: "delivery", label: "Delivery" },
    { key: "complete", label: "Complete" },
  ];

  if (loading)
    return (
      <div className="p-6 text-muted text-sm">Loading portal settings...</div>
    );

  return (
    <div className="space-y-6">
      {portalError && (
        <div className="border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          {portalError}
        </div>
      )}
      {/* Stage + Description */}
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h3 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Portal Settings
          </h3>
        </div>
        <div className="dashboard-card-body space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="project-detail-client-client-stage"
                className={portalLabelClasses}
              >
                Client Stage
              </label>
              <select
                id="project-detail-client-client-stage"
                value={config?.stage || "discovery"}
                onChange={(e) => saveConfig({ stage: e.target.value })}
                className={portalSelectClasses + " w-full mt-1"}
                disabled={saving}
              >
                {stages.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="project-detail-client-project-description-shown-to-client"
                className={portalLabelClasses}
              >
                Project Description (shown to client)
              </label>
              <input
                id="project-detail-client-project-description-shown-to-client"
                type="text"
                defaultValue={config?.description || ""}
                onBlur={(e) => saveConfig({ description: e.target.value })}
                className={portalInputClasses + " mt-1"}
                placeholder="Brief description for client view"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Milestones */}
      <div className="dashboard-card">
        <div className="dashboard-card-header flex items-center justify-between">
          <h3 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Timeline Milestones
          </h3>
        </div>
        <div className="dashboard-card-body">
          {(config?.milestones || []).length === 0 ? (
            <p className="text-muted text-sm mb-4">
              No milestones yet. Add events to show the client a project
              timeline.
            </p>
          ) : (
            <div className="space-y-2 mb-4">
              {(config?.milestones ?? []).map((m, i) => (
                <div key={i} className="flex items-center gap-3 text-sm">
                  <button
                    onClick={() => toggleMilestone(i)}
                    className={`text-xs ${m.completed ? "text-green-400" : "text-muted"}`}
                  >
                    {m.completed ? "\u2611" : "\u2610"}
                  </button>
                  <span
                    className={
                      m.completed ? "text-muted line-through" : "text-white"
                    }
                  >
                    {m.label}
                  </span>
                  <span className="text-muted text-xs">{m.date}</span>
                  <button
                    onClick={() => removeMilestone(i)}
                    className="text-muted hover:text-red-400 text-xs ml-auto"
                  >
                    {"\u2715"}
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              aria-label="Milestone label"
              type="text"
              value={newMilestoneLabel}
              onChange={(e) => setNewMilestoneLabel(e.target.value)}
              placeholder="Milestone label"
              className={portalInputClasses + " flex-1"}
            />
            <AdminDateInput
              aria-label="Milestone date"
              value={newMilestoneDate}
              onChange={(e) => setNewMilestoneDate(e.target.value)}
              className={portalSelectClasses}
            />
            <button
              onClick={addMilestone}
              disabled={!newMilestoneLabel.trim() || !newMilestoneDate}
              className="text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-2 rounded hover:bg-white transition-colors disabled:opacity-50"
            >
              Add
            </button>
          </div>
        </div>
      </div>

      {/* Portal Tasks */}
      <div className="dashboard-card">
        <div className="dashboard-card-header flex items-center justify-between">
          <h3 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Portal Tasks
          </h3>
          <button
            onClick={() => setShowAssignTask(true)}
            className="text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-1.5 rounded hover:bg-white transition-colors"
          >
            Assign Task
          </button>
        </div>
        <div className="dashboard-card-body space-y-4">
          {showAssignTask && (
            <div className="p-4 border border-card-border rounded space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="project-detail-client-title"
                    className={portalLabelClasses}
                  >
                    Title *
                  </label>
                  <input
                    id="project-detail-client-title"
                    type="text"
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    className={portalInputClasses + " mt-1"}
                    placeholder="Task for client"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="project-detail-client-priority"
                      className={portalLabelClasses}
                    >
                      Priority
                    </label>
                    <select
                      id="project-detail-client-priority"
                      value={taskPriority}
                      onChange={(e) => setTaskPriority(e.target.value)}
                      className={portalSelectClasses + " w-full mt-1"}
                    >
                      <option value="normal">Normal</option>
                      <option value="urgent">Urgent</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="project-detail-client-due-date"
                      className={portalLabelClasses}
                    >
                      Due Date
                    </label>
                    <AdminDateInput
                      id="project-detail-client-due-date"
                      value={taskDueDate}
                      onChange={(e) => setTaskDueDate(e.target.value)}
                      className={portalSelectClasses + " w-full mt-1"}
                    />
                  </div>
                </div>
              </div>
              <div>
                <label
                  htmlFor="project-detail-client-description"
                  className={portalLabelClasses}
                >
                  Description
                </label>
                <input
                  id="project-detail-client-description"
                  type="text"
                  value={taskDesc}
                  onChange={(e) => setTaskDesc(e.target.value)}
                  className={portalInputClasses + " mt-1"}
                  placeholder="Optional details"
                />
              </div>
              <div className="flex gap-2">
                <button
                  onClick={assignTask}
                  disabled={!taskTitle.trim()}
                  className="text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-1.5 rounded hover:bg-white transition-colors disabled:opacity-50"
                >
                  Assign
                </button>
                <button
                  onClick={() => setShowAssignTask(false)}
                  className="text-[10px] uppercase tracking-widest text-muted hover:text-white px-3 py-1.5 transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Client Requests */}
          <div>
            <div className={portalLabelClasses + " mb-2"}>Client Requests</div>
            {tasks.clientRequests.length === 0 ? (
              <EmptyState
                title="No client requests."
                detail="This list is written by the client, not by you. When someone with portal access asks for a change or a new cut from their side, it arrives here and you set its status from To Do through Done. There is nothing to add until they ask."
              />
            ) : (
              <div className="space-y-1">
                {tasks.clientRequests.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center gap-3 p-2 bg-black/30 rounded text-sm"
                  >
                    <div
                      className={`w-2 h-2 rounded-full ${t.status === "done" ? "bg-green-400" : t.priority === "urgent" ? "bg-red-400" : "bg-amber-400"}`}
                    />
                    <span
                      className={`flex-1 ${t.status === "done" ? "text-muted line-through" : "text-white"}`}
                    >
                      {t.title}
                    </span>
                    <span className="text-[10px] text-muted">
                      {t.createdByName}
                    </span>
                    {t.status !== "done" && (
                      <select
                        value={t.status}
                        onChange={(e) => updateTaskStatus(t.id, e.target.value)}
                        className="bg-transparent border border-card-border text-xs text-muted px-1 py-0.5 rounded"
                      >
                        <option value="todo">To Do</option>
                        <option value="in_progress">In Progress</option>
                        <option value="done">Done</option>
                      </select>
                    )}
                    <button
                      onClick={() => deleteTask(t.id)}
                      className="text-muted hover:text-red-400 text-xs"
                    >
                      {"\u2715"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Assigned to Client */}
          <div>
            <div className={portalLabelClasses + " mb-2"}>
              Assigned to Client
            </div>
            {tasks.assignedToClient.length === 0 ? (
              <EmptyState
                title="Nothing assigned to the client yet."
                detail="This is the other direction: the things you need from them, such as approving a cut, sending brand assets, or confirming a location. Assign Task at the top of this card writes one, with a due date and a priority, and it shows on their portal until it is done."
              />
            ) : (
              <div className="space-y-1">
                {tasks.assignedToClient.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center gap-3 p-2 bg-black/30 rounded text-sm"
                  >
                    <div
                      className={`w-2 h-2 rounded-full ${t.status === "done" ? "bg-green-400" : "bg-blue-400"}`}
                    />
                    <span
                      className={`flex-1 ${t.status === "done" ? "text-muted line-through" : "text-white"}`}
                    >
                      {t.title}
                    </span>
                    {t.dueDate && (
                      <span className="text-[10px] text-muted">
                        {formatAdminDate(t.dueDate)}
                      </span>
                    )}
                    {t.priority === "urgent" && (
                      <span className="text-[8px] uppercase tracking-widest text-red-400">
                        Urgent
                      </span>
                    )}
                    <span
                      className={`text-[8px] uppercase tracking-widest ${t.status === "done" ? "text-green-400" : "text-muted"}`}
                    >
                      {t.status.replace("_", " ")}
                    </span>
                    <button
                      onClick={() => deleteTask(t.id)}
                      className="text-muted hover:text-red-400 text-xs"
                    >
                      {"\u2715"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Portal Assets */}
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h3 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Portal Assets
          </h3>
        </div>
        <div className="dashboard-card-body">
          {assetUploadError && (
            <div className="mb-3 border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
              {assetUploadError}
            </div>
          )}
          {assetUploadPending && (
            <div className="mb-3 border border-card-border/50 bg-card-border/10 px-4 py-3 text-sm text-muted">
              {assetUploadPending}
            </div>
          )}
          {stages.map((stage) => {
            const stageAssets = assets[stage.key] || [];
            const isExpanded = expandedAssetStage === stage.key;
            return (
              <div
                key={stage.key}
                className="border-b border-card-border/50 last:border-0"
              >
                <button
                  onClick={() =>
                    setExpandedAssetStage(isExpanded ? null : stage.key)
                  }
                  className="w-full flex items-center justify-between px-2 py-2 hover:bg-white/5 transition-colors text-left"
                >
                  <span className="text-xs text-white">{stage.label}</span>
                  <span className="text-[10px] text-muted">
                    {stageAssets.length} file
                    {stageAssets.length !== 1 ? "s" : ""}
                  </span>
                </button>
                {isExpanded && (
                  <div className="px-2 pb-3">
                    <label className="block mb-2 p-2 border border-dashed border-card-border rounded text-center cursor-pointer hover:border-steel/40 transition-colors">
                      <input
                        type="file"
                        multiple
                        accept={FILE_UPLOAD_ACCEPT}
                        className="hidden"
                        onChange={(e) =>
                          e.target.files &&
                          handleAdminUpload(stage.key, e.target.files)
                        }
                      />
                      <span className="text-[10px] text-muted">
                        {uploadingStage === stage.key
                          ? "Uploading..."
                          : "Upload files"}
                      </span>
                    </label>
                    {stageAssets.length > 0 && (
                      <div className="space-y-1">
                        {stageAssets.map((a) => (
                          <div
                            key={a.id}
                            className="flex items-center gap-2 text-xs p-1"
                          >
                            <a
                              href={a.blobUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex-1 text-white hover:text-steel truncate"
                            >
                              {a.fileName}
                            </a>
                            <span className="text-muted text-[10px]">
                              {formatFileSize(a.fileSize)}
                            </span>
                            <span className="text-[10px] text-muted">
                              {a.uploadedBy === "client"
                                ? a.uploadedByName
                                : "Production"}
                            </span>
                            <button
                              onClick={() => deleteAsset(a.id)}
                              className="text-muted hover:text-red-400 text-[10px]"
                            >
                              {"\u2715"}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Screening Room */}
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h3 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Screening Room
          </h3>
        </div>
        <div className="dashboard-card-body">
          {deliverableUploadError && (
            <div className="mb-3 border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
              {deliverableUploadError}
            </div>
          )}
          {screeningDeliverables.length === 0 ? (
            <p className="text-muted text-sm">
              No deliverables on this project yet. Add deliverables in the
              Budget tab to manage them here.
            </p>
          ) : (
            <div className="space-y-3">
              {screeningDeliverables.map((d) => {
                const isExpanded = expandedDeliverable === d.id;
                return (
                  <div
                    key={d.id}
                    className="p-3 border border-card-border rounded space-y-2"
                  >
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() =>
                          setExpandedDeliverable(isExpanded ? null : d.id)
                        }
                        className="text-xs text-muted hover:text-white transition-colors"
                      >
                        {isExpanded ? "\u25BC" : "\u25B6"}
                      </button>
                      <span className="text-sm text-white flex-1">
                        {d.title}
                      </span>
                      {d.format && (
                        <span className="text-[9px] text-muted uppercase tracking-widest">
                          {d.format}
                        </span>
                      )}
                      <span
                        className={`text-[8px] uppercase tracking-widest px-1.5 py-0.5 rounded ${
                          d.status === "APPROVED" || d.status === "DELIVERED"
                            ? "bg-green-900/30 text-green-400"
                            : d.status === "IN_REVIEW"
                              ? "bg-blue-900/30 text-blue-400"
                              : d.status === "REVISION"
                                ? "bg-amber-900/30 text-amber-400"
                                : "bg-black/30 text-muted"
                        }`}
                      >
                        {d.status.replace("_", " ")}
                      </span>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={d.clientVisible}
                          onChange={() =>
                            toggleClientVisible(d.id, d.clientVisible)
                          }
                          className="accent-green-500"
                        />
                        <span className="text-[9px] text-muted">Visible</span>
                      </label>
                    </div>
                    {isExpanded && (
                      <div className="space-y-3 pl-6">
                        {/* External URL */}
                        <div>
                          <label
                            htmlFor="project-detail-client-review-link-vimeo-youtube-frame-io"
                            className={portalLabelClasses}
                          >
                            Review Link (Vimeo, YouTube, Frame.io)
                          </label>
                          <input
                            id="project-detail-client-review-link-vimeo-youtube-frame-io"
                            type="url"
                            defaultValue={d.externalUrl || ""}
                            onBlur={(e) =>
                              updateExternalUrl(d.id, e.target.value)
                            }
                            className={portalInputClasses + " mt-1"}
                            placeholder="https://vimeo.com/..."
                          />
                        </div>

                        {/* Downloadable Files */}
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <span className={portalLabelClasses}>
                              Downloadable Files
                            </span>
                            <label className="text-[10px] uppercase tracking-widest text-steel hover:text-white cursor-pointer transition-colors">
                              <input
                                type="file"
                                multiple
                                accept={FILE_UPLOAD_ACCEPT}
                                className="hidden"
                                onChange={(e) =>
                                  e.target.files &&
                                  handleDeliverableFileUpload(
                                    d.id,
                                    e.target.files,
                                  )
                                }
                              />
                              {uploadingDeliverable === d.id
                                ? "Uploading..."
                                : "+ Add File"}
                            </label>
                          </div>
                          {d.downloadableFiles.length === 0 ? (
                            <p className="text-muted text-xs">
                              No downloadable files yet.
                            </p>
                          ) : (
                            <div className="space-y-1">
                              {d.downloadableFiles.map((f) => (
                                <div
                                  key={f.id}
                                  className="flex items-center gap-2 text-xs p-1 bg-black/30 rounded"
                                >
                                  <span className="text-[9px] text-muted uppercase tracking-widest bg-card-border/30 px-1.5 py-0.5 rounded">
                                    {f.formatLabel}
                                  </span>
                                  <span className="flex-1 text-white truncate">
                                    {f.fileName}
                                  </span>
                                  <button
                                    onClick={() =>
                                      deleteDownloadableFile(d.id, f.id)
                                    }
                                    className="text-muted hover:text-red-400 text-[10px]"
                                  >
                                    {"\u2715"}
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Client Access */}
      <div className="dashboard-card">
        <div className="dashboard-card-header flex items-center justify-between">
          <h3 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Client Access
          </h3>
          <button
            onClick={() => setShowInvite(true)}
            className="text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-1.5 rounded hover:bg-white transition-colors"
          >
            Invite Client
          </button>
        </div>
        <div className="dashboard-card-body">
          {setupLink && (
            <div className="mb-4 p-3 bg-green-900/20 border border-green-800/30 rounded">
              <p className="text-green-400 text-xs mb-1">
                Setup link generated. Send this to the client:
              </p>
              <code className="text-[10px] text-green-300 break-all">
                {setupLink}
              </code>
              <button
                onClick={() => {
                  void copyText(setupLink);
                }}
                className="ml-2 text-[10px] text-green-400 hover:text-green-300"
              >
                Copy
              </button>
            </div>
          )}
          {showInvite && (
            <div className="mb-4 p-4 border border-card-border rounded space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="project-detail-client-email"
                    className={portalLabelClasses}
                  >
                    Email *
                  </label>
                  <input
                    id="project-detail-client-email"
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    className={portalInputClasses + " mt-1"}
                    placeholder="client@company.com"
                  />
                </div>
                <div>
                  <label
                    htmlFor="project-detail-client-name"
                    className={portalLabelClasses}
                  >
                    Name *
                  </label>
                  <input
                    id="project-detail-client-name"
                    type="text"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    className={portalInputClasses + " mt-1"}
                    placeholder="Full name"
                  />
                </div>
                <div>
                  <label
                    htmlFor="project-detail-client-company"
                    className={portalLabelClasses}
                  >
                    Company
                  </label>
                  <input
                    id="project-detail-client-company"
                    type="text"
                    value={inviteCompany}
                    onChange={(e) => setInviteCompany(e.target.value)}
                    className={portalInputClasses + " mt-1"}
                    placeholder="Company name"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={inviteClient}
                  disabled={!inviteEmail.trim() || !inviteName.trim()}
                  className="text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-1.5 rounded hover:bg-white transition-colors disabled:opacity-50"
                >
                  Send Invite
                </button>
                <button
                  onClick={() => setShowInvite(false)}
                  className="text-[10px] uppercase tracking-widest text-muted hover:text-white px-3 py-1.5 transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
          {clients.length === 0 ? (
            <EmptyState
              title="No clients have access yet."
              detail="Nobody outside your company can open this project's portal. Invite Client at the top of this card emails one person a login for this project only, and their last sign-in shows here so you know whether they have actually looked."
            />
          ) : (
            <div className="overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0">
              <table className="w-full text-sm min-w-[480px]">
                <thead>
                  <tr className="border-b border-card-border text-left">
                    <th
                      scope="col"
                      className="px-2 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal"
                    >
                      Name
                    </th>
                    <th
                      scope="col"
                      className="px-2 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal"
                    >
                      Email
                    </th>
                    <th
                      scope="col"
                      className="px-2 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal"
                    >
                      Company
                    </th>
                    <th
                      scope="col"
                      className="px-2 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal"
                    >
                      Last Login
                    </th>
                    <th scope="col" className="px-2 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {clients.map((c) => (
                    <tr key={c.id} className="border-b border-card-border/50">
                      <td className="px-2 py-2 text-white">{c.name}</td>
                      <td className="px-2 py-2 text-muted">{c.email}</td>
                      <td className="px-2 py-2 text-muted">
                        {c.company || "-"}
                      </td>
                      <td className="px-2 py-2 text-muted text-xs">
                        {c.lastLoginAt
                          ? formatAdminDate(c.lastLoginAt)
                          : "Never"}
                      </td>
                      <td className="px-2 py-2">
                        <button
                          onClick={() => revokeClient(c.id)}
                          className="text-muted hover:text-red-400 text-xs"
                        >
                          Revoke
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Access Codes */}
      <div className="dashboard-card">
        <div className="dashboard-card-header flex items-center justify-between">
          <h3 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Access Codes
          </h3>
          <button
            onClick={() => setShowCodeForm(true)}
            className="text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-1.5 rounded hover:bg-white transition-colors"
          >
            Create Code
          </button>
        </div>
        <div className="dashboard-card-body">
          {showCodeForm && (
            <div className="mb-4 flex flex-col sm:flex-row gap-2 sm:items-end">
              <div className="flex-1">
                <label
                  htmlFor="project-detail-client-label-optional"
                  className={portalLabelClasses}
                >
                  Label (optional)
                </label>
                <input
                  id="project-detail-client-label-optional"
                  type="text"
                  value={codeLabel}
                  onChange={(e) => setCodeLabel(e.target.value)}
                  className={portalInputClasses + " mt-1"}
                  placeholder="e.g., For CEO review"
                />
              </div>
              <button
                onClick={createCode}
                className="text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-2 rounded hover:bg-white transition-colors"
              >
                Generate
              </button>
              <button
                onClick={() => setShowCodeForm(false)}
                className="text-[10px] uppercase tracking-widest text-muted hover:text-white px-2 py-2 transition-colors"
              >
                Cancel
              </button>
            </div>
          )}
          {codes.length === 0 ? (
            <EmptyState
              title="No access codes created yet."
              detail="An access code is the lighter way in: a short code you hand to someone who needs to see this project once, with no invite and no account. Create Code at the top of this card makes one, and the uses column tells you how often it has been redeemed."
            />
          ) : (
            <div className="overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0">
              <table className="w-full text-sm min-w-[480px]">
                <thead>
                  <tr className="border-b border-card-border text-left">
                    <th
                      scope="col"
                      className="px-2 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal"
                    >
                      Code
                    </th>
                    <th
                      scope="col"
                      className="px-2 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal"
                    >
                      Label
                    </th>
                    <th
                      scope="col"
                      className="px-2 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal"
                    >
                      Uses
                    </th>
                    <th
                      scope="col"
                      className="px-2 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal"
                    >
                      Expires
                    </th>
                    <th scope="col" className="px-2 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {codes.map((c) => (
                    <tr key={c.id} className="border-b border-card-border/50">
                      <td className="px-2 py-2 font-mono text-white tracking-widest">
                        {c.code}
                      </td>
                      <td className="px-2 py-2 text-muted">{c.label || "-"}</td>
                      <td className="px-2 py-2 text-muted">
                        {c.useCount}
                        {c.maxUses ? ` / ${c.maxUses}` : ""}
                      </td>
                      <td className="px-2 py-2 text-muted text-xs">
                        {c.expiresAt ? formatAdminDate(c.expiresAt) : "Never"}
                      </td>
                      <td className="px-2 py-2">
                        <button
                          onClick={() => revokeCode(c.id)}
                          className="text-muted hover:text-red-400 text-xs"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      {ConfirmDialogEl}
    </div>
  );
}
