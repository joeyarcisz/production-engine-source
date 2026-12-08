"use client";
/* eslint-disable react-hooks/set-state-in-effect, react-hooks/immutability, react-hooks/preserve-manual-memoization */

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { copyText } from "@/lib/clipboard";
import { documentShareResultMessage } from "@/lib/document-share";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import FormRenderer from "./FormRenderer";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { useJevSearch } from "@/lib/search/use-jev-search";
import {
  calculateCrewInvoiceBreakdown,
  hydrateFromContext,
  resolveCrewPrefillContext,
  withCrewInvoiceTotal,
  type CrewMember,
  type ProjectCrewEntry,
  type ProjectFull,
  type Template,
} from "@/lib/document-creator-prefill";

interface Project {
  id: string;
  title: string;
}

interface BrainDocumentRecommendation {
  documentName: string;
  intent: string | null;
  category: string | null;
  canonical: boolean | null;
  relationship:
    | "admin_renderer_match"
    | "source_form_candidate"
    | "source_guidance"
    | "reference_support";
  matchScore: number;
  sections: string[];
  excerpt: string;
  gapFlags: string[];
}

interface BrainRecommendationResponse {
  recommendations: BrainDocumentRecommendation[];
  count: number;
  queryMode: "kb_matches" | "no_kb_matches";
  writeMode: "read_only";
}

interface ExistingCrewInvoice {
  crewInvoiceId: string;
  documentId: string;
  status: "SENT" | "RETURNED" | "PAID";
  paidAt: string | null;
  createdAt: string;
  totalPayment: number | null;
  position: string | null;
  datesWorked: { from: string | null; to: string | null };
}

const CATEGORY_COLORS: Record<string, string> = {
  LEGAL: "bg-purple-900/30 text-purple-300 border-purple-800/50",
  CREW: "bg-blue-900/30 text-blue-300 border-blue-800/50",
  PRODUCTION: "bg-yellow-900/30 text-yellow-300 border-yellow-800/50",
  FINANCIAL: "bg-green-900/30 text-green-300 border-green-800/50",
};

const CATEGORIES = ["All", "LEGAL", "CREW", "PRODUCTION", "FINANCIAL"] as const;

type CreatedDocumentState = {
  id: string;
  token: string;
  url: string;
  recipientEmail: string | null;
  sent: boolean;
};

export default function DocumentCreator() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectedTemplate = searchParams.get("template");
  const preselectedProjectId = searchParams.get("projectId") ?? "";
  const preselectedPersonId = searchParams.get("personId") ?? "";
  const preselectedRecipientName = searchParams.get("recipientName") ?? "";
  const preselectedRecipientEmail = searchParams.get("recipientEmail") ?? "";
  const preselectedCrewMemberId = searchParams.get("crewMemberId") ?? "";
  const preselectedProjectCrewId = searchParams.get("projectCrewId") ?? "";

  const [step, setStep] = useState<"pick" | "fill">("pick");
  const [templates, setTemplates] = useState<Template[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(
    null
  );
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [formData, setFormData] = useState<Record<string, unknown>>({});
  const [recipientName, setRecipientName] = useState(preselectedRecipientName);
  const [recipientEmail, setRecipientEmail] = useState(preselectedRecipientEmail);
  const [projectId, setProjectId] = useState(preselectedProjectId);
  const [personId] = useState(preselectedPersonId);
  const [selectedProject, setSelectedProject] = useState<ProjectFull | null>(
    null
  );
  const [crewMemberId, setCrewMemberId] = useState(preselectedCrewMemberId);
  const [projectCrewId, setProjectCrewId] = useState(preselectedProjectCrewId);
  const [crewList, setCrewList] = useState<CrewMember[]>([]);
  const [crewListError, setCrewListError] = useState<string | null>(null);
  const [projectDetailError, setProjectDetailError] = useState<string | null>(
    null,
  );
  const [duplicateCheckError, setDuplicateCheckError] = useState<string | null>(
    null,
  );
  const [creatingAction, setCreatingAction] = useState<
    "create" | "create-send" | null
  >(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [successLink, setSuccessLink] = useState<string | null>(null);
  const [createdDocument, setCreatedDocument] =
    useState<CreatedDocumentState | null>(null);
  const [sharingCreated, setSharingCreated] = useState(false);
  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [brainData, setBrainData] =
    useState<BrainRecommendationResponse | null>(null);
  const [brainLoading, setBrainLoading] = useState(false);
  const [brainError, setBrainError] = useState<string | null>(null);
  const [duplicateInvoices, setDuplicateInvoices] = useState<
    ExistingCrewInvoice[]
  >([]);
  const [duplicatesAcknowledged, setDuplicatesAcknowledged] = useState(false);

  const isCrewInvoice = selectedTemplate?.slug === "crew-invoice";
  const isCrewDocument =
    selectedTemplate?.slug === "crew-invoice" ||
    selectedTemplate?.slug === "crew-deal-memo";
  const creating = creatingAction !== null;
  const isCrewInvoiceRoute = preselectedTemplate === "crew-invoice";

  useEffect(() => {
    const templateUrl = isCrewInvoiceRoute
      ? "/api/documents/templates?slug=crew-invoice"
      : "/api/documents/templates";

    fetch(templateUrl)
      .then((r) => r.json())
      .then((data) => {
        const tpls = Array.isArray(data) ? data.filter((template: Template) => !template.slug.startsWith("starter-")) : [];
        setTemplates(tpls);

        // Auto-select if template slug passed in URL
        if (preselectedTemplate) {
          const match = tpls.find(
            (t: Template) => t.slug === preselectedTemplate
          );
          if (match) {
            selectTemplate(match);
          }
        }
      });

    fetch("/api/production/projects")
      .then((r) => r.json())
      .then((data) => setProjects(Array.isArray(data) ? data : []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCrewInvoiceRoute, preselectedTemplate]);

  // Fetch full crew list when a crew-facing template is active. An empty crew
  // picker reads as "you have no crew", which is true for a brand-new tenant
  // and false for everyone whose request just failed.
  const loadCrewList = useCallback(async () => {
    setCrewListError(null);
    try {
      const res = await fetch("/api/people/crew");
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The crew list could not be loaded."),
        );
      }
      const data = await res.json();
      setCrewList(Array.isArray(data) ? data : []);
    } catch (error) {
      setCrewList([]);
      setCrewListError(loadFailureMessage(error, "the crew list"));
    }
  }, []);

  useEffect(() => {
    if (!isCrewDocument || crewList.length > 0) return;
    void loadCrewList();
  }, [isCrewDocument, crewList.length, loadCrewList]);

  // Fetch full project data whenever the selected project changes. This is what
  // prefills rates, kit fees, and billing contact, so a silent failure produces
  // a blank invoice that looks authored rather than one that failed to fill.
  const loadSelectedProject = useCallback(async (targetProjectId: string) => {
    setProjectDetailError(null);
    try {
      const res = await fetch(`/api/production/projects/${targetProjectId}`);
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "This project could not be loaded."),
        );
      }
      setSelectedProject((await res.json()) as ProjectFull);
    } catch (error) {
      setSelectedProject(null);
      setProjectDetailError(loadFailureMessage(error, "this project"));
    }
  }, []);

  useEffect(() => {
    if (!projectId) {
      setSelectedProject(null);
      setProjectDetailError(null);
      return;
    }
    void loadSelectedProject(projectId);
  }, [projectId, loadSelectedProject]);

  useEffect(() => {
    if (!selectedProject || !projectCrewId || crewMemberId) return;
    const projectCrew = selectedProject.projectCrew.find(
      (pc) => pc.id === projectCrewId,
    );
    if (projectCrew?.crewMemberId) {
      setCrewMemberId(projectCrew.crewMemberId);
    }
  }, [selectedProject, projectCrewId, crewMemberId]);

  // Re-hydrate the form whenever the project, crew member, or template changes.
  useEffect(() => {
    if (!selectedTemplate) return;
    const { crewMember, projectCrewOverride } = resolveCrewPrefillContext(
      selectedProject,
      crewList,
      projectCrewId,
      crewMemberId,
    );
    setFormData((prev) =>
      withCrewInvoiceTotal(
        selectedTemplate,
        hydrateFromContext(
          selectedTemplate,
          selectedProject,
          crewMember,
          projectCrewOverride,
          prev
        ),
      )
    );

    // Hydrate the top-level Recipient fields (not part of formData).
    if (isCrewDocument && (crewMember || projectCrewOverride)) {
      setRecipientName((prev) => prev || crewMember?.name || projectCrewOverride?.name || "");
      setRecipientEmail((prev) => prev || crewMember?.email || projectCrewOverride?.crewMember?.email || "");
    } else if (
      selectedTemplate.slug === "client-invoice" &&
      selectedProject?.contact
    ) {
      const c = selectedProject.contact;
      setRecipientName((prev) => prev || c.name);
      setRecipientEmail((prev) => prev || c.email || "");
    }
  }, [selectedTemplate, selectedProject, crewMemberId, projectCrewId, crewList, isCrewDocument]);

  // Look up existing crew invoices for this (project, crew) pair so the
  // form can warn before creating a duplicate. Triggered by both the
  // project-tab "Invoice" entry and the Documents page "New" entry, so
  // either path surfaces the dupe before the bill mirrors to QB.
  // A silent failure here is the expensive one: no warning renders, so the
  // producer creates a second invoice for the same crew member on the same
  // project and mirrors a duplicate bill into QuickBooks. Not best-effort;
  // they would act differently knowing the check did not run.
  const runDuplicateCheck = useCallback(
    async (signal?: AbortSignal) => {
      if (!projectId || !crewMemberId) return;
      setDuplicateCheckError(null);
      const params = new URLSearchParams({ projectId, crewMemberId });
      try {
        const response = await fetch(
          `/api/documents/crew-invoice-duplicates?${params.toString()}`,
          { signal, credentials: "include" },
        );
        if (!response.ok) {
          throw new ApiMessageError(
            await readApiError(
              response,
              "The duplicate-invoice check could not run.",
            ),
          );
        }
        const data = (await response.json()) as {
          existing: ExistingCrewInvoice[];
        };
        setDuplicateInvoices(Array.isArray(data.existing) ? data.existing : []);
        setDuplicatesAcknowledged(false);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setDuplicateInvoices([]);
        setDuplicateCheckError(
          loadFailureMessage(error, "the duplicate-invoice check"),
        );
      }
    },
    [projectId, crewMemberId],
  );

  useEffect(() => {
    if (!isCrewInvoice || !projectId || !crewMemberId) {
      setDuplicateInvoices([]);
      setDuplicatesAcknowledged(false);
      setDuplicateCheckError(null);
      return;
    }
    const controller = new AbortController();
    void runDuplicateCheck(controller.signal);
    return () => controller.abort();
  }, [isCrewInvoice, projectId, crewMemberId, runDuplicateCheck]);

  useEffect(() => {
    if (
      !selectedTemplate ||
      selectedTemplate.slug === "crew-invoice" ||
      selectedTemplate.slug === "client-invoice"
    ) {
      setBrainData(null);
      setBrainError(null);
      setBrainLoading(false);
      return;
    }

    const controller = new AbortController();
    const params = new URLSearchParams({ templateId: selectedTemplate.id });
    if (projectId) params.set("projectId", projectId);

    setBrainLoading(true);
    setBrainError(null);
    fetch(`/api/documents/brain-recommendations?${params.toString()}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new ApiMessageError(
            await readApiError(
              response,
              "Similar past jobs could not be loaded. Try again.",
            ),
          );
        }
        const data = await response.json();
        setBrainData(data);
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setBrainData(null);
        setBrainError(
          displayErrorMessage(
            error,
            "Similar past jobs could not be loaded. Try again.",
          ),
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setBrainLoading(false);
      });

    return () => controller.abort();
  }, [selectedTemplate, projectId]);

  const selectTemplate = useCallback((template: Template) => {
    setSelectedTemplate(template);
    setFormData(template.defaultValues || {});
    setErrors({});
    setStep("fill");
  }, []);

  function goBack() {
    setStep("pick");
    setSelectedTemplate(null);
    setFormData({});
    setErrors({});
    setSuccessLink(null);
    setCreatedDocument(null);
    setShareMessage(null);
    setShareError(null);
    setCrewMemberId("");
    setProjectCrewId("");
    setBrainData(null);
    setBrainError(null);
  }

  function handleFormDataChange(next: Record<string, unknown>) {
    setFormData(withCrewInvoiceTotal(selectedTemplate, next));
  }

  async function shareCreatedDocument(documentId: string, fallbackUrl?: string) {
    setSharingCreated(true);
    setShareMessage(null);
    setShareError(null);

    try {
      const res = await fetch(`/api/documents/${documentId}/share`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The invoice could not be shared. Try again."),
        );
      }
      const data = await res.json().catch(() => ({}));

      const sharedUrl =
        typeof data.url === "string"
          ? data.url
          : fallbackUrl ?? createdDocument?.url ?? null;
      if (sharedUrl) setSuccessLink(sharedUrl);
      setShareMessage(documentShareResultMessage(data, recipientEmail));
      setCreatedDocument((prev) =>
        prev && prev.id === documentId
          ? { ...prev, url: sharedUrl ?? prev.url, sent: true }
          : prev,
      );
      return true;
    } catch (err) {
      setShareError(
        displayErrorMessage(err, "The invoice could not be shared. Try again."),
      );
      return false;
    } finally {
      setSharingCreated(false);
    }
  }

  async function handleCreate(options: { sendAfterCreate?: boolean } = {}) {
    if (!selectedTemplate) return;

    // Basic validation for required admin fields
    const newErrors: Record<string, string> = {};
    for (const section of selectedTemplate.fieldSchema.sections) {
      for (const field of section.fields) {
        if (field.required && field.prefilledByAdmin) {
          const val = formData[field.name];
          if (val === undefined || val === null || val === "") {
            newErrors[field.name] = "This field is required";
          }
        }
      }
    }

    if (isCrewInvoice) {
      if (!projectId) newErrors.projectId = "Select the project for this invoice";
      if (!crewMemberId) {
        newErrors.crewMemberId = "Select the crew member being paid";
      }
      if (!recipientName.trim()) {
        newErrors.recipientName = "Crew invoice needs a recipient name";
      }
      if (options.sendAfterCreate && !recipientEmail.trim()) {
        newErrors.recipientEmail = "Add an email before sending this invoice";
      }
      if (duplicateInvoices.length > 0 && !duplicatesAcknowledged) {
        newErrors._form = `This crew member already has ${duplicateInvoices.length} invoice${duplicateInvoices.length === 1 ? "" : "s"} on this project. Confirm above to create another.`;
      }
    }

    if (Object.keys(newErrors).length > 0) {
      // Surface one visible summary so Create Document never looks dead. The
      // per-field "required" errors can sit scrolled off-screen on a phone,
      // which is exactly why clicking the button felt like nothing happened.
      if (!newErrors._form) {
        const missing = selectedTemplate.fieldSchema.sections
          .flatMap((s) => s.fields)
          .filter((f) => newErrors[f.name])
          .map((f) => f.label);
        if (missing.length > 0) {
          newErrors._form = `Add the following before creating: ${missing.join(", ")}.`;
        }
      }
      setErrors(newErrors);
      if (typeof document !== "undefined") {
        requestAnimationFrame(() =>
          document
            .getElementById("doc-create-error")
            ?.scrollIntoView({ behavior: "smooth", block: "center" }),
        );
      }
      return;
    }

    setCreatingAction(options.sendAfterCreate ? "create-send" : "create");
    setShareMessage(null);
    setShareError(null);

    try {
      // Create document
      const createRes = await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateId: selectedTemplate.id,
          projectId: projectId || null,
          personId: personId || null,
          formData,
          recipientName: recipientName || null,
          recipientEmail: recipientEmail || null,
          crewMemberId: isCrewInvoice ? crewMemberId || null : null,
          projectCrewId: isCrewDocument ? projectCrewId || null : null,
        }),
      });

      if (!createRes.ok) {
        throw new ApiMessageError(
          await readApiError(
            createRes,
            "The document could not be created. Try again.",
          ),
        );
      }

      const doc = (await createRes.json()) as {
        id: string;
        token: string;
        recipientEmail: string | null;
      };

      if (selectedTemplate.isExternal && isCrewInvoice) {
        const url = `${window.location.origin}/d/${doc.token}`;
        setCreatedDocument({
          id: doc.id,
          token: doc.token,
          url,
          recipientEmail: doc.recipientEmail ?? (recipientEmail || null),
          sent: false,
        });
        if (options.sendAfterCreate) {
          await shareCreatedDocument(doc.id, url);
        }
      } else {
        router.push(`/app/documents/${doc.id}`);
      }
    } catch (err) {
      setErrors({
        _form: displayErrorMessage(
          err,
          "The document could not be created. Try again.",
        ),
      });
    } finally {
      setCreatingAction(null);
    }
  }

  const filteredTemplates =
    categoryFilter === "All"
      ? templates
      : templates.filter((t) => t.category === categoryFilter);
  const selectedProjectCrewEntry =
    selectedProject?.projectCrew.find((pc) => pc.id === projectCrewId) || null;
  const selectedProjectCrewMember = selectedProjectCrewEntry?.crewMember
    ? {
        id: selectedProjectCrewEntry.crewMember.id,
        name: selectedProjectCrewEntry.crewMember.name,
        email: selectedProjectCrewEntry.crewMember.email,
        phone: selectedProjectCrewEntry.crewMember.phone,
        role: selectedProjectCrewEntry.crewMember.role,
        dayRate: selectedProjectCrewEntry.dayRate,
        kitFee: selectedProjectCrewEntry.kitFee,
      }
    : null;
  const selectedCrewMember =
    crewList.find((c) => c.id === crewMemberId) || selectedProjectCrewMember;
  const crewInvoicePrefillLoading =
    selectedTemplate?.slug === "crew-invoice" &&
    ((projectId && !selectedProject) ||
      (projectCrewId && !selectedProjectCrewEntry) ||
      (crewMemberId && !selectedCrewMember));

  // Success screen
  if (createdDocument) {
    const isCrewInvoiceSuccess = selectedTemplate?.slug === "crew-invoice";
    const publicLink = createdDocument.sent ? successLink : null;
    return (
      <div className="max-w-2xl py-8">
        <h2 className="font-heading text-xl font-bold text-steel uppercase tracking-wider mb-2">
          {createdDocument.sent
            ? isCrewInvoiceSuccess
              ? "Crew Invoice Sent"
              : "Document Sent"
            : isCrewInvoiceSuccess
              ? "Crew Invoice Created"
              : "Document Created"}
        </h2>
        <p className="text-chrome text-sm mb-5">
          {createdDocument.sent
            ? "The public link is active for the recipient."
            : "Send the document before copying or opening its public link."}
        </p>
        <div className="border border-card-border rounded p-4 mb-4">
          {publicLink && (
            <input
              type="text"
              readOnly
              value={publicLink}
              className="w-full bg-black border border-card-border rounded px-3 py-2 text-steel text-sm mb-3"
            />
          )}
          <div className="flex flex-wrap gap-2">
            {isCrewInvoiceSuccess && createdDocument && !createdDocument.sent && (
              <button
                onClick={() => shareCreatedDocument(createdDocument.id, createdDocument.url)}
                disabled={sharingCreated || !createdDocument.recipientEmail}
                className="px-4 py-2 bg-steel text-black rounded text-sm font-bold uppercase tracking-wider hover:bg-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {sharingCreated ? "Marking sent..." : "Mark Invoice Sent"}
              </button>
            )}
            {publicLink && (
              <>
                <button
                  onClick={() => {
                    void copyText(publicLink);
                  }}
                  className="px-4 py-2 border border-card-border rounded text-sm font-bold uppercase tracking-wider text-steel hover:border-steel transition-colors"
                >
                  Copy Link
                </button>
                <a
                  href={publicLink}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2 border border-card-border rounded text-sm font-bold uppercase tracking-wider text-steel hover:border-steel transition-colors"
                >
                  Preview
                </a>
              </>
            )}
            <Link
              href={`/app/documents/${createdDocument.id}`}
              className="px-4 py-2 border border-card-border rounded text-sm font-bold uppercase tracking-wider text-steel hover:border-steel transition-colors"
            >
              Open Record
            </Link>
          </div>
        </div>
        {shareMessage && (
          <p className="text-green-300 text-sm mb-3">{shareMessage}</p>
        )}
        {shareError && (
          <p className="text-red-300 text-sm mb-3">{shareError}</p>
        )}
        <button
          onClick={() =>
            isCrewInvoiceSuccess && projectId
              ? router.push(`/app/production/projects/${projectId}`)
              : personId
                ? router.push(`/app/people/${personId}/documents`)
                : router.push("/app/documents")
          }
          className="text-chrome text-sm hover:text-steel"
        >
          {isCrewInvoiceSuccess ? "Back to Project" : "Back to Documents"}
        </button>
      </div>
    );
  }

  if (preselectedTemplate === "crew-invoice" && !selectedTemplate) {
    return <div className="text-chrome text-sm py-4">Loading invoice form...</div>;
  }

  if (crewInvoicePrefillLoading) {
    return <div className="text-chrome text-sm py-4">Loading invoice form...</div>;
  }

  if (selectedTemplate?.slug === "crew-invoice") {
    return (
      <CrewInvoiceCreatorForm
        projects={projects}
        projectId={projectId}
        selectedProject={selectedProject}
        onProjectChange={(nextProjectId) => {
          setProjectId(nextProjectId);
          setProjectCrewId("");
          setCrewMemberId("");
        }}
        crewList={crewList}
        crewListError={crewListError}
        onRetryCrewList={() => void loadCrewList()}
        projectDetailError={projectDetailError}
        onRetryProjectDetail={() => {
          if (projectId) void loadSelectedProject(projectId);
        }}
        duplicateCheckError={duplicateCheckError}
        onRetryDuplicateCheck={() => void runDuplicateCheck()}
        crewMemberId={crewMemberId}
        selectedProjectCrewEntry={selectedProjectCrewEntry}
        selectedCrewMember={selectedCrewMember}
        onCrewChange={(nextCrewMemberId) => {
          setCrewMemberId(nextCrewMemberId);
          setProjectCrewId("");
        }}
        recipientName={recipientName}
        recipientEmail={recipientEmail}
        onRecipientNameChange={setRecipientName}
        onRecipientEmailChange={setRecipientEmail}
        formData={formData}
        onFormDataChange={handleFormDataChange}
        errors={errors}
        creatingAction={creatingAction}
        duplicateInvoices={duplicateInvoices}
        duplicatesAcknowledged={duplicatesAcknowledged}
        onAcknowledgeDuplicates={setDuplicatesAcknowledged}
        onBack={() => router.back()}
        onCreate={() => handleCreate()}
        onCreateAndSend={() => handleCreate({ sendAfterCreate: true })}
      />
    );
  }

  // Step 1: Pick template
  if (step === "pick") {
    return (
      <div>
        {/* Category Filters */}
        <div className="flex flex-wrap gap-2 mb-6">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 rounded text-xs font-bold uppercase tracking-wider transition-colors ${
                categoryFilter === cat
                  ? "bg-steel text-black"
                  : "bg-card border border-card-border text-chrome hover:text-steel"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Template Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredTemplates.map((template) => (
            <button
              key={template.id}
              onClick={() => selectTemplate(template)}
              className="text-left bg-card border border-card-border rounded-lg p-4 hover:border-steel/50 transition-colors"
            >
              <div className="flex items-center gap-2 mb-2">
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${CATEGORY_COLORS[template.category] || "bg-zinc-700 text-zinc-300"}`}
                >
                  {template.category}
                </span>
                {template.isExternal && (
                  <span className="text-[10px] text-blue-300 bg-blue-900/20 px-1.5 py-0.5 rounded">
                    External
                  </span>
                )}
                {template.requiresSignature && (
                  <span className="text-[10px] text-yellow-300 bg-yellow-900/20 px-1.5 py-0.5 rounded">
                    Signature
                  </span>
                )}
              </div>
              <h3 className="text-steel font-medium mb-1">{template.name} <ExampleRecordTag recordId={template.id} /></h3>
              <p className="text-chrome text-xs line-clamp-2">
                {template.description}
              </p>
            </button>
          ))}
        </div>

        {filteredTemplates.length === 0 && (
          <div className="text-center py-12">
            <p className="text-chrome text-sm">
              No templates found in this category.
            </p>
          </div>
        )}
      </div>
    );
  }

  // Step 2: Fill form
  return (
    <div>
      {/* Back button + template info */}
      <button
        onClick={goBack}
        className="flex items-center gap-1 text-chrome text-sm hover:text-steel mb-4"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <polyline points="15 18 9 12 15 6" />
        </svg>
        Back to templates
      </button>

      {selectedTemplate && (
        <>
          <div className="mb-6">
            <div className="flex items-center gap-2 mb-1">
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${CATEGORY_COLORS[selectedTemplate.category] || "bg-zinc-700 text-zinc-300"}`}
              >
                {selectedTemplate.category}
              </span>
              <h2 className="font-heading text-xl font-bold text-steel">
                {selectedTemplate.name}
              </h2>
            </div>
            <p className="text-chrome text-sm">
              {selectedTemplate.description}
            </p>
            {personId && (
              <p className="mt-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Attaching to contact{preselectedRecipientName ? ` · ${preselectedRecipientName}` : ""}
              </p>
            )}
          </div>

          {selectedTemplate.slug !== "client-invoice" && (
            <DocumentBrainPanel
              data={brainData}
              loading={brainLoading}
              error={brainError}
            />
          )}

          {/* Document Settings */}
          <div className="bg-card border border-card-border rounded-lg p-4 sm:p-6 mb-6">
            <h3 className="font-heading text-lg font-bold text-steel uppercase tracking-wider mb-4">
              Document Settings
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="document-creator-recipient-name" className="text-sm text-steel font-medium mb-1.5 block">
                  Recipient Name
                </label>
                <input id="document-creator-recipient-name"
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Full name"
                  className="w-full bg-black border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                />
              </div>
              <div>
                <label htmlFor="document-creator-recipient-email" className="text-sm text-steel font-medium mb-1.5 block">
                  Recipient Email
                </label>
                <input id="document-creator-recipient-email"
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="email@example.com"
                  className="w-full bg-black border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors"
                />
              </div>
              <div>
                <label htmlFor="document-creator-project" className="text-sm text-steel font-medium mb-1.5 block">
                  Project
                </label>
                <select id="document-creator-project"
                  value={projectId}
                  onChange={(e) => {
                    setProjectId(e.target.value);
                    setProjectCrewId("");
                  }}
                  className="w-full bg-black border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                >
                  <option value="">No project (standalone)</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
                {selectedProject && (selectedTemplate?.slug === "client-invoice" ||
                  selectedTemplate?.slug === "crew-invoice") && (
                  <p className="text-muted text-[10px] uppercase tracking-widest mt-1.5 font-[family-name:var(--font-heading)]">
                    Prefilled from {selectedProject.title}
                    {selectedTemplate?.slug === "client-invoice" &&
                      selectedProject.estimates[0] &&
                      ` · Estimate ${selectedProject.estimates[0].estimateNumber}`}
                  </p>
                )}
                {projectDetailError && (
                  <LoadFailureNotice
                    compact
                    what="this project"
                    detail={projectDetailError}
                    onRetry={() => {
                      if (projectId) void loadSelectedProject(projectId);
                    }}
                    className="mt-1.5"
                  />
                )}
              </div>
              {isCrewDocument && (
                <div>
                  <label className="text-sm text-steel font-medium mb-1.5 block">
                    Crew Member
                  </label>
                  <CrewCombobox
                    crewList={crewList}
                    selectedProject={selectedProject}
                    value={crewMemberId}
                    fallbackLabel={selectedProjectCrewEntry?.name}
                    onChange={(nextCrewMemberId) => {
                      setCrewMemberId(nextCrewMemberId);
                      setProjectCrewId("");
                    }}
                  />
                  {(crewMemberId || projectCrewId) && (
                    <p className="text-muted text-[10px] uppercase tracking-widest mt-1.5 font-[family-name:var(--font-heading)]">
                      {isCrewInvoice
                        ? "Used to prefill and link this invoice for payment tracking"
                        : "Used to prefill the crew memo"}
                    </p>
                  )}
                  {crewListError && (
                    <LoadFailureNotice
                      compact
                      what="the crew list"
                      detail={crewListError}
                      onRetry={() => void loadCrewList()}
                      className="mt-1.5"
                    />
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Admin Form Fields */}
          <FormRenderer
            fieldSchema={selectedTemplate.fieldSchema}
            formData={formData}
            onChange={handleFormDataChange}
            isAdmin={true}
            errors={errors}
          />

          {/* Error message */}
          {errors._form && (
            <div id="doc-create-error" className="bg-red-900/20 border border-red-800 rounded-lg p-3 mb-4">
              <p className="text-red-300 text-sm">{errors._form}</p>
            </div>
          )}

          {/* Create button */}
          <div className="flex justify-end mt-6">
            <button
              onClick={() => handleCreate()}
              disabled={creating}
              className="px-6 py-2.5 bg-steel text-black rounded text-sm font-bold uppercase tracking-wider hover:bg-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {creating ? "Creating..." : "Create Document"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function displayMoney(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(value);
}

function inputString(value: unknown): string {
  if (value === undefined || value === null) return "";
  return String(value);
}

function dateRangeParts(value: unknown): [string, string] {
  const [start = "", end = ""] = inputString(value).split("|");
  return [start, end];
}

function CrewInvoiceCreatorForm({
  projects,
  projectId,
  selectedProject,
  onProjectChange,
  crewList,
  crewListError,
  onRetryCrewList,
  projectDetailError,
  onRetryProjectDetail,
  duplicateCheckError,
  onRetryDuplicateCheck,
  crewMemberId,
  selectedProjectCrewEntry,
  selectedCrewMember,
  onCrewChange,
  recipientEmail,
  onRecipientNameChange,
  onRecipientEmailChange,
  formData,
  onFormDataChange,
  errors,
  creatingAction,
  duplicateInvoices,
  duplicatesAcknowledged,
  onAcknowledgeDuplicates,
  onBack,
  onCreate,
  onCreateAndSend,
}: {
  projects: Project[];
  projectId: string;
  selectedProject: ProjectFull | null;
  onProjectChange: (id: string) => void;
  crewList: CrewMember[];
  crewListError: string | null;
  onRetryCrewList: () => void;
  projectDetailError: string | null;
  onRetryProjectDetail: () => void;
  duplicateCheckError: string | null;
  onRetryDuplicateCheck: () => void;
  crewMemberId: string;
  selectedProjectCrewEntry: ProjectCrewEntry | null;
  selectedCrewMember: CrewMember | null;
  onCrewChange: (id: string) => void;
  recipientName: string;
  recipientEmail: string;
  onRecipientNameChange: (name: string) => void;
  onRecipientEmailChange: (email: string) => void;
  formData: Record<string, unknown>;
  onFormDataChange: (data: Record<string, unknown>) => void;
  errors: Record<string, string>;
  creatingAction: "create" | "create-send" | null;
  duplicateInvoices: ExistingCrewInvoice[];
  duplicatesAcknowledged: boolean;
  onAcknowledgeDuplicates: (next: boolean) => void;
  onBack: () => void;
  onCreate: () => void;
  onCreateAndSend: () => void;
}) {
  const breakdown = calculateCrewInvoiceBreakdown(formData);
  const [workStart, workEnd] = dateRangeParts(formData.workDates);
  const selectedCrewLabel =
    selectedCrewMember?.name || selectedProjectCrewEntry?.name || "";

  function setField(name: string, value: string | number) {
    onFormDataChange({ ...formData, [name]: value });
  }

  function setWorkDate(which: "start" | "end", value: string) {
    const nextStart = which === "start" ? value : workStart;
    const nextEnd = which === "end" ? value : workEnd;
    setField("workDates", `${nextStart}|${nextEnd}`);
  }

  function setCrewName(value: string) {
    onRecipientNameChange(value);
    onFormDataChange({
      ...formData,
      crewMemberName: value,
      crewName: value,
    });
  }

  return (
    <form
      className="max-w-5xl space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        onCreate();
      }}
    >
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onBack}
          className="self-start text-sm text-chrome hover:text-steel"
        >
          Back
        </button>
      </div>

      {duplicateCheckError && (
        <LoadFailureNotice
          what="the duplicate-invoice check"
          detail={duplicateCheckError}
          onRetry={onRetryDuplicateCheck}
        />
      )}

      {duplicateInvoices.length > 0 && (
        <div className="border border-amber-700/60 bg-amber-950/30 rounded-lg p-4">
          <p className="text-amber-200 text-sm font-medium mb-2">
            {selectedCrewMember?.name || selectedProjectCrewEntry?.name || "This crew member"}
            {" already has "}
            {duplicateInvoices.length} invoice
            {duplicateInvoices.length === 1 ? "" : "s"}
            {" on "}
            {selectedProject?.title || "this project"}
            .
          </p>
          <ul className="text-amber-100/90 text-sm space-y-1 mb-3 list-disc list-inside">
            {duplicateInvoices.map((inv) => (
              <li key={inv.crewInvoiceId}>
                <a
                  href={`/app/documents/${inv.documentId}`}
                  className="underline hover:text-white"
                >
                  {inv.position || "Crew invoice"}
                </a>
                {inv.datesWorked.from || inv.datesWorked.to ? (
                  <> · {inv.datesWorked.from || "?"} to {inv.datesWorked.to || "?"}</>
                ) : null}
                {typeof inv.totalPayment === "number" ? (
                  <> · {displayMoney(inv.totalPayment)}</>
                ) : null}
                {" · "}
                <span className="uppercase tracking-wider text-xs">{inv.status}</span>
              </li>
            ))}
          </ul>
          <label className="flex items-center gap-2 text-sm text-amber-100 cursor-pointer">
            <input
              type="checkbox"
              checked={duplicatesAcknowledged}
              onChange={(event) => onAcknowledgeDuplicates(event.target.checked)}
            />
            Create another invoice for this crew member on this project anyway.
          </label>
        </div>
      )}

      <section className="border-b border-card-border pb-5">
        <h3 className="font-heading text-sm font-bold uppercase tracking-wider text-steel mb-3">
          Project + Crew
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormLine label="Project" required error={errors.projectId}>
            <select
              value={projectId}
              onChange={(event) => onProjectChange(event.target.value)}
              className="w-full bg-black border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
            >
              <option value="">Select project</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.title}
                </option>
              ))}
            </select>
          </FormLine>

          <FormLine label="Crew Member" required error={errors.crewMemberId}>
            <CrewCombobox
              crewList={crewList}
              selectedProject={selectedProject}
              value={crewMemberId}
              fallbackLabel={selectedCrewLabel}
              onChange={onCrewChange}
            />
          </FormLine>

          {(projectDetailError || crewListError) && (
            <div className="md:col-span-2 space-y-1.5">
              {projectDetailError && (
                <LoadFailureNotice
                  compact
                  what="this project"
                  detail={projectDetailError}
                  onRetry={onRetryProjectDetail}
                />
              )}
              {crewListError && (
                <LoadFailureNotice
                  compact
                  what="the crew list"
                  detail={crewListError}
                  onRetry={onRetryCrewList}
                />
              )}
            </div>
          )}

          <FormLine label="Crew Member Name" required error={errors.crewMemberName || errors.recipientName}>
            <input
              type="text"
              value={inputString(formData.crewMemberName)}
              onChange={(event) => setCrewName(event.target.value)}
              className="w-full bg-black border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
            />
          </FormLine>

          <FormLine label="Recipient Email" error={errors.recipientEmail}>
            <input aria-label="crew@example.com"
              type="email"
              value={recipientEmail}
              onChange={(event) => onRecipientEmailChange(event.target.value)}
              placeholder="crew@example.com"
              className="w-full bg-black border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
            />
          </FormLine>

          <FormLine label="Position / Role" required error={errors.role}>
            <input
              type="text"
              value={inputString(formData.role)}
              onChange={(event) => setField("role", event.target.value)}
              className="w-full bg-black border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
            />
          </FormLine>

          <FormLine label="Dates Worked" required error={errors.workDates}>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={workStart}
                onChange={(event) => setWorkDate("start", event.target.value)}
                className="w-full bg-black border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
              />
              <input
                type="date"
                value={workEnd}
                onChange={(event) => setWorkDate("end", event.target.value)}
                className="w-full bg-black border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
              />
            </div>
          </FormLine>
        </div>
      </section>

      <section className="border-b border-card-border pb-5">
        <h3 className="font-heading text-sm font-bold uppercase tracking-wider text-steel mb-3">
          Payment
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <NumberLine
            label="Days"
            required
            value={formData.daysWorked}
            error={errors.daysWorked}
            onChange={(value) => setField("daysWorked", value)}
          />
          <MoneyLine
            label="Rate"
            required
            value={formData.dayRate}
            error={errors.dayRate}
            onChange={(value) => setField("dayRate", value)}
          />
          <MoneyLine
            label="Kit / Day"
            value={formData.kitFee}
            error={errors.kitFee}
            onChange={(value) => setField("kitFee", value)}
          />
          <NumberLine
            label="OT Hours"
            value={formData.overtimeHours}
            error={errors.overtimeHours}
            onChange={(value) => setField("overtimeHours", value)}
          />
          <MoneyLine
            label="OT Amount"
            value={formData.overtimeAmount}
            error={errors.overtimeAmount}
            onChange={(value) => setField("overtimeAmount", value)}
          />
          <MoneyLine
            label="Per Diem"
            value={formData.perDiemTotal}
            error={errors.perDiemTotal}
            onChange={(value) => setField("perDiemTotal", value)}
          />
          <MoneyLine
            label="Mileage"
            value={formData.mileageReimbursement}
            error={errors.mileageReimbursement}
            onChange={(value) => setField("mileageReimbursement", value)}
          />
          <MoneyLine
            label="Reimbursements"
            value={formData.reimbursements}
            error={errors.reimbursements}
            onChange={(value) => setField("reimbursements", value)}
          />
        </div>

        <div className="mt-5 border border-card-border rounded p-4">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-2 text-sm">
            <AmountLine label="Rate x days" value={breakdown.laborTotal} />
            <AmountLine label="Kit x days" value={breakdown.kitTotal} />
            <AmountLine label="OT" value={breakdown.overtimeAmount} />
            <AmountLine label="Per diem" value={breakdown.perDiemTotal} />
            <AmountLine label="Mileage" value={breakdown.mileageReimbursement} />
            <AmountLine label="Reimbursements" value={breakdown.reimbursements} />
          </div>
          <div className="mt-4 border-t border-card-border pt-3 flex items-center justify-between gap-4">
            <span className="font-heading text-sm uppercase tracking-wider text-steel">
              Total Payment
            </span>
            <span className="font-heading text-2xl text-white tabular-nums">
              {displayMoney(breakdown.total)}
            </span>
          </div>
        </div>
      </section>

      <section className="border-b border-card-border pb-5">
        <FormLine label="Notes" error={errors.notes}>
          <textarea
            value={inputString(formData.notes)}
            onChange={(event) => setField("notes", event.target.value)}
            rows={3}
            className="w-full bg-black border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
          />
        </FormLine>
      </section>

      {errors._form && (
        <p className="text-red-300 text-sm">{errors._form}</p>
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
        <button
          type="button"
          onClick={onCreateAndSend}
          disabled={creatingAction !== null || (duplicateInvoices.length > 0 && !duplicatesAcknowledged)}
          className="px-4 py-2 border border-card-border rounded text-sm font-bold uppercase tracking-wider text-steel hover:border-steel transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {creatingAction === "create-send" ? "Creating + Sending..." : "Create + Send"}
        </button>
        <button
          type="submit"
          disabled={creatingAction !== null || (duplicateInvoices.length > 0 && !duplicatesAcknowledged)}
          className="px-6 py-2.5 bg-steel text-black rounded text-sm font-bold uppercase tracking-wider hover:bg-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {creatingAction === "create" ? "Creating..." : "Create Invoice"}
        </button>
      </div>
    </form>
  );
}

function FormLine({
  label,
  required,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-sm text-steel font-medium mb-1.5 block">
        {label}
        {required && <span className="text-red-400 ml-1">*</span>}
      </span>
      {children}
      {error && <span className="text-red-300 text-xs mt-1 block">{error}</span>}
    </label>
  );
}

function MoneyLine({
  label,
  required,
  value,
  error,
  onChange,
}: {
  label: string;
  required?: boolean;
  value: unknown;
  error?: string;
  onChange: (value: number | "") => void;
}) {
  return (
    <FormLine label={label} required={required} error={error}>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-chrome text-sm">
          $
        </span>
        <input
          type="number"
          step="0.01"
          value={value === undefined || value === null ? "" : inputString(value)}
          onChange={(event) =>
            onChange(event.target.value === "" ? "" : Number(event.target.value))
          }
          className="w-full bg-black border border-card-border rounded pl-7 pr-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
        />
      </div>
    </FormLine>
  );
}

function NumberLine({
  label,
  required,
  value,
  error,
  onChange,
}: {
  label: string;
  required?: boolean;
  value: unknown;
  error?: string;
  onChange: (value: number | "") => void;
}) {
  return (
    <FormLine label={label} required={required} error={error}>
      <input
        /* not-money-input: NumberLine: quarter-hour counts, not money */
        type="number"
        step="0.25"
        value={value === undefined || value === null ? "" : inputString(value)}
        onChange={(event) =>
          onChange(event.target.value === "" ? "" : Number(event.target.value))
        }
        className="w-full bg-black border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
      />
    </FormLine>
  );
}

function AmountLine({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-chrome">{label}</span>
      <span className="text-steel tabular-nums">{displayMoney(value)}</span>
    </div>
  );
}

function relationshipLabel(value: BrainDocumentRecommendation["relationship"]) {
  switch (value) {
    case "admin_renderer_match":
      return "Admin renderer match";
    case "source_form_candidate":
      return "Source form";
    case "source_guidance":
      return "Source guidance";
    case "reference_support":
      return "Reference";
  }
}

function DocumentBrainPanel({
  data,
  loading,
  error,
}: {
  data: BrainRecommendationResponse | null;
  loading: boolean;
  error: string | null;
}) {
  return (
    <div className="bg-card border border-card-border rounded-lg p-4 sm:p-5 mb-6">
      <div className="flex items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="font-heading text-sm font-bold text-steel uppercase tracking-wider">
            Similar Past Jobs
          </h3>
          <p className="text-muted text-xs mt-1">
            Pulled from your past jobs for reference.
          </p>
        </div>
        <span className="text-[10px] uppercase tracking-widest text-muted border border-card-border rounded px-2 py-1">
          {loading ? "Loading" : data?.writeMode.replace("_", " ") ?? "Read only"}
        </span>
      </div>

      {error && (
        <div className="border border-red-800 bg-red-950/20 rounded p-3">
          <p className="text-red-300 text-sm">{error}</p>
        </div>
      )}

      {!error && loading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-24 rounded border border-card-border bg-black/40 animate-pulse"
            />
          ))}
        </div>
      )}

      {!error && !loading && data && data.recommendations.length === 0 && (
        <p className="text-muted text-sm">No production-document matches found.</p>
      )}

      {!error && !loading && data && data.recommendations.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {data.recommendations.map((rec) => (
            <div
              key={`${rec.documentName}-${rec.relationship}`}
              className="border border-card-border rounded p-3 bg-black/35"
            >
              <div className="flex items-start justify-between gap-3 mb-2">
                <div>
                  <div className="text-steel text-sm font-medium leading-snug">
                    {rec.documentName}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    <span className="text-[10px] uppercase tracking-widest border border-card-border rounded px-1.5 py-0.5 text-chrome">
                      {relationshipLabel(rec.relationship)}
                    </span>
                    {rec.intent && (
                      <span className="text-[10px] uppercase tracking-widest border border-card-border rounded px-1.5 py-0.5 text-chrome">
                        {rec.intent}
                      </span>
                    )}
                    {rec.category && (
                      <span className="text-[10px] uppercase tracking-widest border border-card-border rounded px-1.5 py-0.5 text-chrome">
                        {rec.category}
                      </span>
                    )}
                  </div>
                </div>
                <span className="text-[10px] text-muted tabular-nums">
                  {rec.matchScore}
                </span>
              </div>

              {rec.sections.length > 0 && (
                <p className="text-[11px] text-muted mb-2">
                  {rec.sections.join(" / ")}
                </p>
              )}

              <p className="text-chrome text-xs leading-relaxed">
                {rec.excerpt}
              </p>

              {rec.gapFlags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {rec.gapFlags.slice(0, 4).map((flag) => (
                    <span
                      key={flag}
                      className="text-[10px] uppercase tracking-widest text-yellow-300 bg-yellow-950/25 border border-yellow-900/50 rounded px-1.5 py-0.5"
                    >
                      {flag.replaceAll("_", " ")}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Crew combobox ──
// Native <select> only typeahead-matches a single character. This gives
// "type Al to find Alex" behavior without a dep. On-project crew float
// to the top so the common case is one click.

function CrewCombobox({
  crewList,
  selectedProject,
  value,
  fallbackLabel,
  onChange,
}: {
  crewList: CrewMember[];
  selectedProject: ProjectFull | null;
  value: string;
  fallbackLabel?: string;
  onChange: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const selected = crewList.find((c) => c.id === value) || null;

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
        setSearch("");
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const onProjectIds = new Set(
    (selectedProject?.projectCrew
      .map((pc) => pc.crewMemberId)
      .filter(Boolean) as string[]) ?? []
  );

  const q = search.trim().toLowerCase();
  const searchResults = useJevSearch(
    search,
    crewList.map((crew) => ({ id: crew.id, title: crew.name, description: crew.role })),
  );
  const filtered = searchResults.filter(
    crewList,
    (crew) => crew.id,
    (crew) =>
      !q ||
      crew.name.toLowerCase().includes(q) ||
      crew.role.toLowerCase().includes(q) ||
      (crew.email || "").toLowerCase().includes(q),
  );
  const sorted = [...filtered].sort((a, b) => {
    const aOn = onProjectIds.has(a.id) ? 0 : 1;
    const bOn = onProjectIds.has(b.id) ? 0 : 1;
    if (aOn !== bOn) return aOn - bOn;
    return a.name.localeCompare(b.name);
  });

  const displayValue = open ? search : selected?.name ?? fallbackLabel ?? "";

  return (
    <div ref={wrapperRef} className="relative">
      <input
        type="text"
        value={displayValue}
        placeholder={selected || fallbackLabel ? displayValue : "Search crew by name or role..."}
        onFocus={() => {
          setOpen(true);
          setSearch("");
        }}
        onChange={(e) => {
          setSearch(e.target.value);
          setOpen(true);
        }}
        className="w-full bg-black border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
      />
      {(selected || fallbackLabel) && !open && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            onChange("");
            setSearch("");
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted text-xs hover:text-steel px-1"
          aria-label="Clear"
        >
          ×
        </button>
      )}
      {open && (
        <div className="absolute z-20 mt-1 w-full max-h-72 overflow-y-auto bg-black border border-card-border rounded shadow-lg">
          {sorted.length === 0 ? (
            <div className="px-3 py-2 text-muted text-sm">No crew matches</div>
          ) : (
            sorted.map((c) => (
              <button
                key={c.id}
                type="button"
                onMouseDown={(e) => {
                  // onMouseDown fires before input blur, preventing the
                  // outside-click handler from closing the menu first.
                  e.preventDefault();
                  onChange(c.id);
                  setOpen(false);
                  setSearch("");
                }}
                className="w-full text-left px-3 py-2 text-steel text-sm hover:bg-card-border/30 flex items-center justify-between"
              >
                <span>
                  {c.name}
                  <span className="text-muted text-xs ml-2">({c.role})</span>
                </span>
                {onProjectIds.has(c.id) && (
                  <span className="text-blue-300 text-[10px] uppercase tracking-widest">
                    on project
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
