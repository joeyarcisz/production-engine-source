"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ProductionEngineLogo } from "@/components/icons";
import { WorkspaceBrandImport } from "@/components/system/WorkspaceBrandImport";
import { WorkspaceLogoUpload } from "@/components/system/WorkspaceLogoUpload";
import {
  WORKSPACE_EDITABLE_FIELDS,
  WORKSPACE_FIELD_IMPACTS,
  WORKSPACE_FIELD_LABELS,
  diffWorkspaceSettings,
  validateWorkspaceSettings,
  workspaceSettingsValuesSchema,
  type WorkspaceFieldErrors,
  type WorkspaceLastChange,
  type WorkspaceSettingsDTO,
  type WorkspaceSettingsField,
  type WorkspaceSettingsValues,
} from "@/lib/workspace-settings";

function valuesFromConfig(config: WorkspaceSettingsDTO): WorkspaceSettingsValues {
  return Object.fromEntries(
    WORKSPACE_EDITABLE_FIELDS.map((field) => [field, config[field]]),
  ) as WorkspaceSettingsValues;
}

function SectionHeading({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="workspace-section-heading">
      <h2>{title}</h2>
      <p>{description}</p>
    </div>
  );
}

function Field({
  field,
  hint,
  error,
  children,
}: {
  field: WorkspaceSettingsField;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="workspace-field">
      <label className="workspace-field-label" htmlFor={`workspace-${field}`}>
        {WORKSPACE_FIELD_LABELS[field]}
      </label>
      {children}
      {hint ? (
        <span className="workspace-field-hint" id={`workspace-${field}-hint`}>
          {hint}
        </span>
      ) : null}
      <span
        className="workspace-field-impact"
        id={`workspace-${field}-impact`}
      >
        <strong>Controls</strong> {WORKSPACE_FIELD_IMPACTS[field]}
      </span>
      {error ? (
        <span
          className="workspace-field-error"
          id={`workspace-${field}-error`}
          role="alert"
        >
          {error}
        </span>
      ) : null}
    </div>
  );
}

function formatLastChanged(change: WorkspaceLastChange, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(new Date(change.changedAt));
}

export function WorkspaceSettingsForm({
  config,
  writable,
  lastChange,
}: {
  config: WorkspaceSettingsDTO;
  writable: boolean;
  lastChange: WorkspaceLastChange | null;
}) {
  const router = useRouter();
  const initialConfig = { ...config, lastChange };
  const [saved, setSaved] = useState<WorkspaceSettingsDTO>(initialConfig);
  const [values, setValues] = useState<WorkspaceSettingsValues>(() =>
    valuesFromConfig(initialConfig),
  );
  const [touched, setTouched] = useState<Set<WorkspaceSettingsField>>(
    () => new Set(),
  );
  const [serverFieldErrors, setServerFieldErrors] =
    useState<WorkspaceFieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<
    "success" | "error" | "info"
  >("info");

  const changedFields = useMemo(
    () => diffWorkspaceSettings(valuesFromConfig(saved), values),
    [saved, values],
  );
  const dirty = changedFields.length > 0;
  const validation = useMemo(
    () => validateWorkspaceSettings(values),
    [values],
  );

  useEffect(() => {
    if (!dirty) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const warnBeforeNavigation = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest<HTMLAnchorElement>("a[href]");
      if (
        !link ||
        link.target === "_blank" ||
        link.hasAttribute("download") ||
        link.href === window.location.href
      ) {
        return;
      }
      if (!window.confirm("Discard unsaved workspace changes?")) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    document.addEventListener("click", warnBeforeNavigation, true);
    return () => {
      window.removeEventListener("beforeunload", warnBeforeUnload);
      document.removeEventListener("click", warnBeforeNavigation, true);
    };
  }, [dirty]);

  function updateField<Field extends WorkspaceSettingsField>(
    field: Field,
    value: WorkspaceSettingsValues[Field],
  ) {
    setValues((current) => ({ ...current, [field]: value }));
    setTouched((current) => new Set(current).add(field));
    setServerFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    setConflict(false);
    setMessage("");
  }

  function errorFor(field: WorkspaceSettingsField) {
    if (serverFieldErrors[field]) return serverFieldErrors[field];
    if (!touched.has(field) || validation.success) return undefined;
    return validation.fieldErrors[field];
  }

  function inputA11y(field: WorkspaceSettingsField, hasHint = false) {
    const error = errorFor(field);
    return {
      "aria-invalid": error ? (true as const) : undefined,
      "aria-describedby": [
        hasHint ? `workspace-${field}-hint` : null,
        `workspace-${field}-impact`,
        error ? `workspace-${field}-error` : null,
      ]
        .filter(Boolean)
        .join(" "),
    };
  }

  function applyServerConfig(result: unknown) {
    if (!result || typeof result !== "object") {
      throw new Error("The server returned an invalid workspace response.");
    }
    const response = result as Partial<WorkspaceSettingsDTO>;
    const parsedValues = workspaceSettingsValuesSchema.safeParse(
      Object.fromEntries(
        WORKSPACE_EDITABLE_FIELDS.map((field) => [field, response[field]]),
      ),
    );
    if (
      !parsedValues.success ||
      typeof response.version !== "string" ||
      typeof response.writable !== "boolean"
    ) {
      throw new Error("The server returned an invalid workspace response.");
    }
    const next: WorkspaceSettingsDTO = {
      ...parsedValues.data,
      version: response.version,
      writable: response.writable,
      readOnlyReason:
        typeof response.readOnlyReason === "string"
          ? response.readOnlyReason
          : null,
      lastChange:
        response.lastChange && typeof response.lastChange === "object"
          ? (response.lastChange as WorkspaceLastChange)
          : null,
    };
    setSaved(next);
    setValues(valuesFromConfig(next));
    setTouched(new Set());
    setServerFieldErrors({});
    setConflict(false);
    return next;
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(new Set(WORKSPACE_EDITABLE_FIELDS));
    setServerFieldErrors({});
    setMessage("");
    if (!writable) {
      setMessageTone("error");
      setMessage("This workspace is read-only.");
      return;
    }
    if (!validation.success) {
      setMessageTone("error");
      setMessage("Review the highlighted fields before saving.");
      return;
    }
    if (!dirty || saving || uploading) return;

    setSaving(true);
    try {
      const response = await fetch("/api/system/workspace", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...validation.data, version: saved.version }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const responseErrors =
          result.fieldErrors && typeof result.fieldErrors === "object"
            ? (result.fieldErrors as WorkspaceFieldErrors)
            : {};
        setServerFieldErrors(responseErrors);
        if (response.status === 409) setConflict(true);
        const recovery =
          typeof result.recovery === "string" ? ` ${result.recovery}` : "";
        throw new Error(
          `${result.error ?? "Company settings could not be saved."}${recovery}`,
        );
      }

      applyServerConfig(result);
      setMessageTone("success");
      setMessage("Company settings saved.");
      router.refresh();
    } catch (error) {
      setMessageTone("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "Company settings could not be saved. Your edits are still here.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function reloadLatest() {
    setReloading(true);
    setMessage("");
    try {
      const response = await fetch("/api/system/workspace", {
        method: "GET",
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          result.error ?? "The latest workspace settings could not be loaded.",
        );
      }
      applyServerConfig(result);
      setMessageTone("info");
      setMessage("Latest workspace settings loaded. Local edits were discarded.");
    } catch (error) {
      setMessageTone("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "The latest workspace settings could not be loaded.",
      );
    } finally {
      setReloading(false);
    }
  }

  const validPrimaryColor = /^#[0-9a-fA-F]{6}$/.test(
    values.primaryColor ?? "",
  )
    ? values.primaryColor!
    : "#2f2922";
  const currentLastChange = saved.lastChange;
  const lastChangedFields = currentLastChange?.changedFields
    .map((field) => WORKSPACE_FIELD_LABELS[field])
    .join(", ");
  const invalid = !validation.success;
  const stagedLogo = values.logoUrl !== saved.logoUrl;

  return (
    <form onSubmit={save} className="workspace-settings-form" noValidate>
      <div
        className="workspace-operational-strip"
        data-writable={writable ? "true" : "false"}
      >
        <div>
          <strong>
            {writable
              ? "Workspace configuration is writable"
              : "This workspace is read-only"}
          </strong>
          <span>
            {currentLastChange
              ? `Last changed by ${currentLastChange.actorName} on ${formatLastChanged(
                  currentLastChange,
                  saved.ianaTimezone,
                )}${lastChangedFields ? ` · ${lastChangedFields}` : ""}`
              : "No company settings change has been recorded yet."}
          </span>
        </div>
        <b>{writable ? "Operational" : "Read only"}</b>
      </div>

      {!writable ? (
        <div className="workspace-read-only-notice" role="status">
          <strong>This workspace is read-only.</strong>
          <span>
            {saved.readOnlyReason ??
              "Existing work remains available. Resolve billing to restore editing."}
          </span>
        </div>
      ) : null}

      <fieldset className="workspace-settings-fieldset" disabled={!writable}>
        <section className="workspace-settings-section workspace-brand-section">
          <details className="workspace-settings-disclosure">
          <summary>
          <SectionHeading
            title="Brand identity"
            description="One saved identity for the app shell and supported print-document headers."
          />
          </summary>

          <WorkspaceBrandImport
            disabled={!writable}
            onBusyChange={setUploading}
            onImport={(brand) => {
              if (brand.companyName) updateField("companyName", brand.companyName);
              if (brand.logoUrl) updateField("logoUrl", brand.logoUrl);
              if (brand.primaryColor) updateField("primaryColor", brand.primaryColor);
            }}
          />

          <div className="workspace-brand-layout">
            <div className="workspace-logo-column">
              <span className="workspace-field-label">Company logo</span>
              <div
                className="workspace-logo-preview"
                style={
                  {
                    "--workspace-preview-accent": validPrimaryColor,
                  } as React.CSSProperties
                }
              >
                {values.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={values.logoUrl}
                    alt={`${values.companyName || "Company"} logo`}
                  />
                ) : (
                  <div className="workspace-logo-placeholder">
                    <ProductionEngineLogo aria-hidden="true" />
                    <span>{values.companyName || "Your company"}</span>
                  </div>
                )}
              </div>
              <div className="workspace-logo-actions">
                <WorkspaceLogoUpload
                  hasLogo={Boolean(values.logoUrl)}
                  disabled={!writable}
                  onUploadingChange={setUploading}
                  onUpload={(url) => updateField("logoUrl", url)}
                />
                {values.logoUrl ? (
                  <button
                    type="button"
                    className="workspace-logo-remove"
                    onClick={() => updateField("logoUrl", null)}
                    disabled={!writable}
                  >
                    Remove
                  </button>
                ) : null}
              </div>
              <p className="workspace-logo-help" id="workspace-logo-upload-help">
                PNG, JPEG, or WebP · up to 4 MB. Transparent artwork works best.
              </p>
              <p className="workspace-field-impact">
                <strong>Controls</strong> {WORKSPACE_FIELD_IMPACTS.logoUrl}
              </p>
              {stagedLogo ? (
                <p className="workspace-logo-staged" role="status">
                  Logo change is staged. Save workspace to publish it.
                </p>
              ) : null}
            </div>

            <div className="workspace-brand-fields">
              <Field field="companyName" error={errorFor("companyName")}>
                <input
                  id="workspace-companyName"
                  value={values.companyName}
                  onChange={(event) =>
                    updateField("companyName", event.target.value)
                  }
                  maxLength={160}
                  autoComplete="organization"
                  {...inputA11y("companyName")}
                />
              </Field>
              <Field field="legalName" error={errorFor("legalName")}>
                <input
                  id="workspace-legalName"
                  value={values.legalName ?? ""}
                  onChange={(event) =>
                    updateField("legalName", event.target.value)
                  }
                  maxLength={200}
                  autoComplete="organization"
                  placeholder="Optional legal entity"
                  {...inputA11y("legalName")}
                />
              </Field>
              <Field
                field="primaryColor"
                hint="Enter a six-digit hex color such as #334455."
                error={errorFor("primaryColor")}
              >
                <div className="workspace-color-control">
                  <input
                    type="color"
                    value={validPrimaryColor}
                    aria-label="Choose primary color"
                    disabled={!writable}
                    onChange={(event) =>
                      updateField("primaryColor", event.target.value)
                    }
                  />
                  <input
                    id="workspace-primaryColor"
                    value={values.primaryColor ?? ""}
                    onChange={(event) =>
                      updateField("primaryColor", event.target.value)
                    }
                    placeholder="#334455"
                    maxLength={7}
                    spellCheck={false}
                    {...inputA11y("primaryColor", true)}
                  />
                </div>
              </Field>
            </div>
          </div>
          </details>
        </section>

        <section className="workspace-settings-section">
          <details className="workspace-settings-disclosure">
          <summary>
          <SectionHeading
            title="Regional defaults"
            description="Defaults used by estimating, scheduling, weather, locations, and billing."
          />
          </summary>
          <div className="workspace-field-grid workspace-field-grid-three">
            <Field field="homeMarket" error={errorFor("homeMarket")}>
              <input
                id="workspace-homeMarket"
                value={values.homeMarket}
                onChange={(event) =>
                  updateField("homeMarket", event.target.value)
                }
                maxLength={120}
                {...inputA11y("homeMarket")}
              />
            </Field>
            <Field
              field="ianaTimezone"
              hint="Use a valid IANA region/city timezone."
              error={errorFor("ianaTimezone")}
            >
              <input
                id="workspace-ianaTimezone"
                value={values.ianaTimezone}
                onChange={(event) =>
                  updateField("ianaTimezone", event.target.value)
                }
                maxLength={100}
                spellCheck={false}
                {...inputA11y("ianaTimezone", true)}
              />
            </Field>
            <Field
              field="currency"
              hint="Use a three-letter ISO code such as USD."
              error={errorFor("currency")}
            >
              <input
                id="workspace-currency"
                value={values.currency}
                onChange={(event) =>
                  updateField("currency", event.target.value)
                }
                minLength={3}
                maxLength={3}
                spellCheck={false}
                {...inputA11y("currency", true)}
              />
            </Field>
          </div>
          </details>
        </section>

        <section className="workspace-settings-section">
          <details className="workspace-settings-disclosure">
          <summary>
          <SectionHeading
            title="Document delivery"
            description="Numbering and reply routing for outbound production documents."
          />
          </summary>
          <div className="workspace-field-grid workspace-field-grid-two">
            <Field
              field="documentNumberPrefix"
              hint="Example: PE-DEMO"
              error={errorFor("documentNumberPrefix")}
            >
              <input
                id="workspace-documentNumberPrefix"
                value={values.documentNumberPrefix}
                onChange={(event) =>
                  updateField("documentNumberPrefix", event.target.value)
                }
                maxLength={20}
                spellCheck={false}
                {...inputA11y("documentNumberPrefix", true)}
              />
            </Field>
            <Field field="replyToEmail" error={errorFor("replyToEmail")}>
              <input
                id="workspace-replyToEmail"
                type="email"
                value={values.replyToEmail ?? ""}
                onChange={(event) =>
                  updateField("replyToEmail", event.target.value)
                }
                autoComplete="email"
                {...inputA11y("replyToEmail")}
              />
            </Field>
            <Field field="bccEmail" error={errorFor("bccEmail")}>
              <input
                id="workspace-bccEmail"
                type="email"
                value={values.bccEmail ?? ""}
                onChange={(event) =>
                  updateField("bccEmail", event.target.value)
                }
                autoComplete="email"
                placeholder="Optional blind-copy recipient"
                {...inputA11y("bccEmail")}
              />
            </Field>
            <Field field="mailingAddress" error={errorFor("mailingAddress")}>
              <textarea
                id="workspace-mailingAddress"
                rows={3}
                value={values.mailingAddress ?? ""}
                onChange={(event) =>
                  updateField("mailingAddress", event.target.value)
                }
                autoComplete="street-address"
                maxLength={300}
                placeholder="Street, suite, city, region, postal code"
                {...inputA11y("mailingAddress")}
              />
            </Field>
          </div>
          </details>
        </section>

        <section className="workspace-settings-section">
          <details className="workspace-settings-disclosure">
          <summary>
          <SectionHeading
            title="Public document attribution"
            description="Choose whether supported shared documents identify Production Engine."
          />
          </summary>
          <label className="workspace-sharing-option">
            <input
              type="checkbox"
              checked={values.showPoweredByOnPublicPages}
              onChange={(event) =>
                updateField(
                  "showPoweredByOnPublicPages",
                  event.target.checked,
                )
              }
            />
            <span>
              <strong>Show “Sent with Production Engine”</strong>
              <small>
                Adds a small platform credit to supported public call sheets,
                schedules, and shot lists.
              </small>
              <small className="workspace-field-impact">
                <b>Controls</b>{" "}
                {WORKSPACE_FIELD_IMPACTS.showPoweredByOnPublicPages}
              </small>
            </span>
          </label>
          </details>
        </section>
      </fieldset>

      <footer className="workspace-save-footer">
        <div className="workspace-change-summary">
          <strong>
            {!writable
              ? "No changes can be saved while read-only."
              : dirty
                ? `${changedFields.length} unsaved ${
                    changedFields.length === 1 ? "change" : "changes"
                  }`
                : "All changes saved."}
          </strong>
          <span>
            {dirty
              ? changedFields
                  .map((field) => WORKSPACE_FIELD_LABELS[field])
                  .join(" · ")
              : "The saved workspace version is current."}
          </span>
          {invalid && dirty ? (
            <span data-tone="error">Fix the highlighted fields to save.</span>
          ) : null}
          {message ? <span data-tone={messageTone}>{message}</span> : null}
          {conflict ? (
            <button
              type="button"
              className="workspace-reload-action"
              onClick={() => void reloadLatest()}
              disabled={reloading}
            >
              {reloading
                ? "Loading latest…"
                : "Reload latest and discard my edits"}
            </button>
          ) : null}
        </div>
        <div className="workspace-save-actions">
          <button
            type="button"
            className="workspace-secondary-action"
            disabled={!writable || !dirty || saving || uploading}
            onClick={() => {
              setValues(valuesFromConfig(saved));
              setTouched(new Set());
              setServerFieldErrors({});
              setConflict(false);
              setMessageTone("info");
              setMessage("Unsaved changes reset to the saved workspace version.");
            }}
          >
            Reset changes
          </button>
          <button
            type="submit"
            className="workspace-primary-action"
            disabled={
              !writable || saving || uploading || !dirty || invalid || conflict
            }
          >
            {saving ? "Saving…" : uploading ? "Uploading…" : "Save workspace"}
          </button>
        </div>
      </footer>
    </form>
  );
}
