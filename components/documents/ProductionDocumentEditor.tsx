"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import type { ProductionDocumentTemplate, ProductionDocumentValues } from "@/lib/production-document-library-types";
import { normalizeProductionDocumentData, validateProductionDocumentData } from "@/lib/production-document-data";
import { buildProductionDocumentHtml } from "@/lib/production-document-export";
import ProductionDocumentFields from "./ProductionDocumentFields";

type Project = { id: string; name?: string; title?: string };
type SavedDocument = { id: string; status: "DRAFT" | "COMPLETED"; formData?: ProductionDocumentValues; project?: Project | null; template?: { id?: string; slug?: string; name?: string } | null };

function today() { return new Date().toLocaleDateString("en-CA"); }
function defaultValues(template: ProductionDocumentTemplate) { return normalizeProductionDocumentData(template, { documentTitle: template.name, documentDate: today(), preparedBy: "" }); }
function projectLabel(project: Project) { return project.name || project.title || "Untitled project"; }

export default function ProductionDocumentEditor({ template, documentId, projectId }: { template: ProductionDocumentTemplate; documentId?: string; projectId?: string }) {
  const router = useRouter();
  const errorSummary = useRef<HTMLDivElement>(null);
  const [values, setValues] = useState<ProductionDocumentValues>(() => defaultValues(template));
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState(projectId || "");
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [record, setRecord] = useState<SavedDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [projectNotice, setProjectNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [editing, setEditing] = useState(!documentId);

  const load = useCallback(async () => {
    setLoading(true); setLoadError(null);
    try {
      const [templatesResponse, projectsResponse, documentResponse] = await Promise.all([
        documentId ? Promise.resolve(null) : fetch("/api/documents/templates"),
        documentId ? Promise.resolve(null) : fetch("/api/production/projects"),
        documentId ? fetch(`/api/documents/${documentId}`) : Promise.resolve(null),
      ]);
      if (documentId) {
        if (!documentResponse || !documentResponse.ok) throw new Error("This document could not be loaded.");
        const document = await documentResponse.json() as SavedDocument;
        setRecord(document); setValues(normalizeProductionDocumentData(template, document.formData || defaultValues(template)));
        setSelectedProjectId(document.project?.id || ""); setEditing(document.status !== "COMPLETED"); setDirty(false);
      } else {
        if (!templatesResponse?.ok) throw new Error("The starter templates could not be loaded. Please retry.");
        const templates = await templatesResponse.json() as Array<{ id: string; slug?: string }>;
        const resolved = templates.find((candidate) => candidate.slug === template.slug);
        if (!resolved?.id) throw new Error("This starter template is not available in this workspace. Please retry after templates finish loading.");
        setTemplateId(resolved.id);
        if (projectsResponse?.status === 403) {
          setProjects([]);
          setSelectedProjectId("");
          setProjectNotice("Projects are unavailable for this account. You can still create a standalone working document.");
        } else if (!projectsResponse?.ok) {
          throw new Error("Projects could not be loaded. Please retry.");
        } else {
          const availableProjects = await projectsResponse.json() as Project[];
          setProjects(Array.isArray(availableProjects) ? availableProjects : []);
          setProjectNotice(null);
        }
      }
    } catch (error) { setLoadError(error instanceof Error ? error.message : "The document form could not be loaded."); }
    finally { setLoading(false); }
  }, [documentId, template]);

  // Loading is an external route synchronization. `load` owns the resulting state.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => { if (Object.keys(errors).length) errorSummary.current?.focus(); }, [errors]);

  const updateValues = (next: ProductionDocumentValues) => { setValues(next); setDirty(true); setSaveError(null); };
  const readApiError = async (response: Response) => {
    const body = await response.json().catch(() => null) as { error?: string; errors?: Record<string, string> } | null;
    if (body?.errors && typeof body.errors === "object") setErrors(body.errors);
    return body?.error || "The document was not saved. Your changes are still here.";
  };
  const save = async (complete: boolean) => {
    const nextErrors = validateProductionDocumentData(template, values, complete);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true); setSaveError(null);
    try {
      let saved: SavedDocument;
      const existingId = documentId || record?.id;
      if (existingId) {
        const response = await fetch(`/api/documents/${existingId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ formData: values, status: complete ? "COMPLETED" : "DRAFT" }) });
        if (!response.ok) throw new Error(await readApiError(response));
        saved = await response.json() as SavedDocument;
      } else {
        const response = await fetch("/api/documents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ templateId, projectId: selectedProjectId || null, formData: values, status: "DRAFT" }) });
        if (!response.ok) throw new Error(await readApiError(response));
        saved = await response.json() as SavedDocument;
        setRecord(saved);
        setDirty(false);
        if (complete) {
          const completeResponse = await fetch(`/api/documents/${saved.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ formData: values, status: "COMPLETED" }) });
          if (!completeResponse.ok) throw new Error(`${await readApiError(completeResponse)} The draft was created and can be completed by retrying.`);
          saved = await completeResponse.json() as SavedDocument;
        }
      }
      setRecord((current) => ({ ...current, ...saved, project: saved.project ?? current?.project ?? null })); setDirty(false);
      if (!documentId) { router.replace(`/app/documents/${saved.id}`); return; }
      if (complete) setEditing(false);
    } catch (error) { setSaveError(error instanceof Error ? error.message : "The document was not saved. Your changes are still here."); }
    finally { setSaving(false); }
  };
  const exportDocument = (print: boolean) => {
    const html = buildProductionDocumentHtml(template, values, { status: dirty ? "DRAFT" : record?.status || "DRAFT", projectName: record?.project ? projectLabel(record.project) : undefined });
    if (!print) { const url = URL.createObjectURL(new Blob([html], { type: "text/html" })); const link = document.createElement("a"); link.href = url; link.download = `${template.slug}.html`; link.click(); URL.revokeObjectURL(url); return; }
    const frame = document.createElement("iframe"); frame.title = "Print production document"; frame.style.cssText = "position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0;opacity:0"; frame.srcdoc = html; frame.onload = () => { frame.contentWindow?.focus(); frame.contentWindow?.print(); setTimeout(() => frame.remove(), 1000); }; document.body.appendChild(frame);
  };

  if (loading) return <AdminPaperPage><p className="text-steel">Loading document...</p></AdminPaperPage>;
  if (loadError) return <AdminPaperPage><AdminPaperHeader title={template.name} summary="Production document" /><div role="alert" className="rounded border border-red-300 bg-red-50 p-4 text-red-800">{loadError}<button type="button" onClick={() => void load()} className="ml-3 font-medium underline">Retry</button></div></AdminPaperPage>;
  const readOnly = Boolean(record?.status === "COMPLETED" && !editing);
  const goBack = () => { if (!dirty || window.confirm("You have unsaved changes. Leave this document?")) router.back(); };
  return <AdminPaperPage width="wide"><AdminPaperHeader title={template.name} meta={dirty ? "Unsaved draft" : record?.status || "New draft"} summary={template.description} action={<div className="flex flex-wrap gap-2"><button type="button" onClick={goBack} className="rounded border border-card-border px-3 py-2 text-sm font-medium text-steel">Back</button>{readOnly ? <button type="button" onClick={() => { setEditing(true); setDirty(false); }} className="rounded border border-card-border px-3 py-2 text-sm font-medium text-steel">Edit draft</button> : null}<button type="button" onClick={() => exportDocument(false)} className="rounded border border-card-border px-3 py-2 text-sm font-medium text-steel">Download HTML</button><button type="button" onClick={() => exportDocument(true)} className="rounded border border-card-border px-3 py-2 text-sm font-medium text-steel">Print or Save PDF</button></div>} />
    {!documentId && !record?.id && !readOnly ? <div className="rounded border border-card-border bg-card p-4"><label htmlFor="production-document-project" className="block text-sm font-medium text-steel">Project</label><select disabled={saving} id="production-document-project" value={selectedProjectId} onChange={(event) => { setSelectedProjectId(event.target.value); setDirty(true); }} className="mt-1 w-full rounded border border-card-border bg-card px-3 py-2 text-sm text-steel sm:max-w-md"><option value="">Standalone document</option>{projects.map((project) => <option key={project.id} value={project.id}>{projectLabel(project)}</option>)}</select><p className="mt-1 text-xs text-chrome">Project binding is set when this document is created.</p>{projectNotice ? <p role="status" className="mt-2 text-sm text-chrome">{projectNotice}</p> : null}</div> : record?.project ? <p className="text-sm text-chrome">Project: {projectLabel(record.project)}</p> : null}
    {Object.keys(errors).length ? <div ref={errorSummary} tabIndex={-1} role="alert" className="rounded border border-red-300 bg-red-50 p-4 text-red-800"><p className="font-semibold">Please correct the highlighted fields before saving this document.</p><ul className="mt-2 list-disc space-y-1 pl-5">{Object.entries(errors).map(([name, message]) => <li key={name}>{message}</li>)}</ul></div> : null}
    {saveError ? <div role="alert" className="rounded border border-red-300 bg-red-50 p-4 text-red-800">{saveError}</div> : null}
    <fieldset disabled={saving} className="min-w-0"><ProductionDocumentFields template={template} values={values} onChange={updateValues} errors={errors} readOnly={readOnly} /></fieldset>
    {!readOnly ? <div className="sticky bottom-0 flex flex-wrap gap-3 border-t border-card-border bg-card py-4"><button type="button" disabled={saving || (!documentId && !templateId)} onClick={() => void save(false)} className="rounded bg-steel px-4 py-2 text-sm font-semibold text-black hover:bg-white disabled:opacity-50">{saving ? "Saving..." : "Save draft"}</button><button type="button" disabled={saving || (!documentId && !templateId)} onClick={() => void save(true)} className="rounded border border-steel px-4 py-2 text-sm font-semibold text-steel disabled:opacity-50">Complete document</button>{dirty ? <span className="self-center text-sm text-chrome" aria-live="polite">Unsaved changes</span> : null}</div> : null}
  </AdminPaperPage>;
}
