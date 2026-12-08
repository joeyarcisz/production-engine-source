"use client";

import { useEffect, useRef, useState } from "react";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

export interface ProjectContactOption {
  key: string;
  personId: string | null;
  contactId: string | null;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
}

export interface ManualProjectContact {
  name: string;
  company: string;
  email: string;
  phone: string;
}

interface ProjectContactSearchFieldProps {
  selected: ProjectContactOption | null;
  manualContact: ManualProjectContact;
  onSelectedChange: (contact: ProjectContactOption | null) => void;
  onManualContactChange: (contact: ManualProjectContact) => void;
  inputClassName: string;
  labelClassName: string;
  disabled?: boolean;
}

/**
 * Linked Contact for the New Project form.
 *
 * Two modes on one field. Search hits the server, so it reaches people who are
 * in the directory without a Contact row (the case the old client-side filter
 * over a preloaded contact list could never find). Manual entry is the way out
 * when the person is not in the system at all, offered right where the search
 * comes up empty instead of sending the producer off to People and back.
 */
export default function ProjectContactSearchField({
  selected,
  manualContact,
  onSelectedChange,
  onManualContactChange,
  inputClassName,
  labelClassName,
  disabled = false,
}: ProjectContactSearchFieldProps) {
  const [mode, setMode] = useState<"search" | "manual">(
    manualContact.name ? "manual" : "search",
  );
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<ProjectContactOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    if (mode !== "search" || !open || selected || !query.trim()) return;
    const trimmed = query.trim();
    const requestId = ++requestRef.current;

    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      setLoading(true);
      setError(null);

      fetch(
        `/api/production/project-contact-options?q=${encodeURIComponent(trimmed)}`,
        { credentials: "include", signal: controller.signal },
      )
        .then(async (response) => {
          if (!response.ok) {
            throw new ApiMessageError(
              await readApiError(
                response,
                "The contact search did not complete. Try again.",
              ),
            );
          }
          return (await response.json()) as { results: ProjectContactOption[] };
        })
        .then((body) => {
          if (requestId !== requestRef.current) return;
          setResults(body.results);
        })
        .catch((searchError) => {
          if (requestId !== requestRef.current || controller.signal.aborted) return;
          setError(
            displayErrorMessage(
              searchError,
              "The contact search did not complete. Try again.",
            ),
          );
        })
        .finally(() => {
          if (requestId === requestRef.current) setLoading(false);
        });
    }, 150);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [mode, open, query, selected]);

  function switchToManualContact(name = "") {
    setMode("manual");
    setOpen(false);
    setQuery("");
    onSelectedChange(null);
    onManualContactChange({ name: name.trim(), company: "", email: "", phone: "" });
  }

  function searchExistingContacts() {
    setMode("search");
    setOpen(false);
    setQuery("");
    onManualContactChange({ name: "", company: "", email: "", phone: "" });
  }

  function setManualField(field: keyof ManualProjectContact, value: string) {
    onManualContactChange({ ...manualContact, [field]: value });
  }

  function selectContact(contact: ProjectContactOption) {
    onSelectedChange(contact);
    onManualContactChange({ name: "", company: "", email: "", phone: "" });
    setQuery("");
    setOpen(false);
  }

  if (mode === "manual") {
    return (
      <div>
        <div className="mb-2 flex items-center justify-between gap-3">
          <label htmlFor="manualContactName" className={`${labelClassName} mb-0`}>
            New Contact
          </label>
          <button
            type="button"
            onClick={searchExistingContacts}
            disabled={disabled}
            className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white disabled:opacity-50"
          >
            Search existing
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            id="manualContactName"
            type="text"
            value={manualContact.name}
            onChange={(event) => setManualField("name", event.target.value)}
            disabled={disabled}
            placeholder="Name"
            autoComplete="off"
            className={inputClassName}
          />
          <input
            type="text"
            value={manualContact.company}
            onChange={(event) => setManualField("company", event.target.value)}
            disabled={disabled}
            placeholder="Company (optional)"
            autoComplete="organization"
            className={inputClassName}
            aria-label="Contact company"
          />
          <input
            type="email"
            value={manualContact.email}
            onChange={(event) => setManualField("email", event.target.value)}
            disabled={disabled}
            placeholder="Email (optional)"
            autoComplete="email"
            className={inputClassName}
            aria-label="Contact email"
          />
          <input
            type="tel"
            value={manualContact.phone}
            onChange={(event) => setManualField("phone", event.target.value)}
            disabled={disabled}
            placeholder="Phone (optional)"
            autoComplete="tel"
            className={inputClassName}
            aria-label="Contact phone"
          />
        </div>
        <p className="mt-2 text-[11px] text-muted">
          This contact is added to People and linked to the new project.
        </p>
      </div>
    );
  }

  return (
    <div className="relative">
      <label htmlFor="projectContactSearch" className={labelClassName}>
        Linked Contact
      </label>
      {selected ? (
        <div className="flex items-center justify-between gap-3 border border-steel/60 bg-black/60 px-4 py-3">
          <div className="min-w-0">
            <div className="truncate text-sm text-white">
              {selected.name}
              {selected.company ? ` (${selected.company})` : ""}
            </div>
            {selected.email || selected.phone ? (
              <div className="mt-0.5 truncate text-[11px] text-muted">
                {[selected.email, selected.phone].filter(Boolean).join(" | ")}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => {
              onSelectedChange(null);
              setQuery(selected.name);
              setOpen(true);
            }}
            disabled={disabled}
            className="shrink-0 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white disabled:opacity-50"
          >
            Change
          </button>
        </div>
      ) : (
        <input
          id="projectContactSearch"
          type="text"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setResults([]);
            setLoading(false);
            setError(null);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            const firstResult = results[0];
            if (event.key !== "Enter" || loading || !firstResult) return;
            event.preventDefault();
            selectContact(firstResult);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          disabled={disabled}
          placeholder="Search by name, company, email, or phone..."
          autoComplete="off"
          className={inputClassName}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls="project-contact-results"
        />
      )}

      {open && !selected && !disabled ? (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto border border-card-border bg-black shadow-[0_12px_30px_rgba(0,0,0,0.45)]">
          {!query.trim() ? (
            <div className="px-3 py-2 text-[11px] text-muted">
              Start typing to search People and contacts.
            </div>
          ) : loading ? (
            <div className="px-3 py-2 text-[11px] text-muted">Searching...</div>
          ) : error ? (
            <div className="px-3 py-2 text-[11px] text-red-300">{error}</div>
          ) : results.length === 0 ? (
            <div className="px-3 py-2">
              <p className="text-[11px] text-muted">No matching contacts.</p>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => switchToManualContact(query)}
                className="mt-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel transition-colors hover:text-white"
              >
                Add &ldquo;{query.trim()}&rdquo; as a new contact
              </button>
            </div>
          ) : (
            <ul
              id="project-contact-results"
              role="listbox"
              className="divide-y divide-card-border"
            >
              {results.map((contact) => (
                <li key={contact.key} role="none">
                  <button
                    type="button"
                    role="option"
                    aria-selected="false"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectContact(contact)}
                    className="w-full px-3 py-2 text-left transition-colors hover:bg-white/[0.04]"
                  >
                    <div className="truncate text-sm text-white">
                      {contact.name}
                      {contact.company ? (
                        <span className="ml-1 text-muted">({contact.company})</span>
                      ) : null}
                    </div>
                    {contact.email || contact.phone ? (
                      <div className="mt-0.5 truncate text-[11px] text-muted">
                        {[contact.email, contact.phone].filter(Boolean).join(" | ")}
                      </div>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {!selected ? (
        <button
          type="button"
          onClick={() => switchToManualContact(query)}
          disabled={disabled}
          className="mt-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel disabled:opacity-50"
        >
          + Enter a new contact
        </button>
      ) : null}
    </div>
  );
}
