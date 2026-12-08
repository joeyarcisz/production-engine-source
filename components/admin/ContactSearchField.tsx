"use client";

import { useMemo, useState } from "react";
import { useJevSearch } from "@/lib/search/use-jev-search";

export interface ContactSearchOption {
  id: string;
  name: string;
  company?: string | null;
}

interface ContactSearchFieldProps {
  id: string;
  label: string;
  contacts: ContactSearchOption[];
  value: string;
  onChange: (contactId: string) => void;
  inputClassName: string;
  labelClassName: string;
  placeholder?: string;
}

/**
 * Searchable picker over an existing contact list that stores the chosen
 * contact id.
 *
 * Unlike ProjectPersonSearchField (which fills a free-text name), this binds to
 * a REAL contact record: you can only select an existing contact, the same
 * contract as the plain <select> it replaces, just searchable. Used for the
 * opportunity Relationship Record, where the link must stay a real contactId.
 * Filtering is client side over the contacts already loaded by the parent.
 */
export default function ContactSearchField({
  id,
  label,
  contacts,
  value,
  onChange,
  inputClassName,
  labelClassName,
  placeholder = "Search contacts...",
}: ContactSearchFieldProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const selected = useMemo(
    () => contacts.find((c) => c.id === value) ?? null,
    [contacts, value],
  );

  const searchResults = useJevSearch(
    query,
    contacts.map((contact) => ({
      id: contact.id,
      title: contact.name,
      description: contact.company ?? undefined,
    })),
  );
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return searchResults
      .filter(
        contacts,
        (contact) => contact.id,
        (contact) =>
          !q ||
          contact.name.toLowerCase().includes(q) ||
          (contact.company ?? "").toLowerCase().includes(q),
      )
      .slice(0, 50);
  }, [contacts, query, searchResults]);

  return (
    <div className="relative">
      <label htmlFor={id} className={labelClassName}>
        {label}
      </label>
      {selected ? (
        <div
          className={`${inputClassName} flex items-center justify-between gap-2`}
        >
          <span className="truncate">
            {selected.name}
            {selected.company ? ` (${selected.company})` : ""}
          </span>
          <button
            type="button"
            onClick={() => {
              onChange("");
              setQuery("");
              setOpen(true);
            }}
            className="shrink-0 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white"
          >
            Change
          </button>
        </div>
      ) : (
        <input
          id={id}
          type="text"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          placeholder={placeholder}
          autoComplete="off"
          className={inputClassName}
        />
      )}
      {open && !selected ? (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto border border-card-border bg-black shadow-[0_12px_30px_rgba(0,0,0,0.45)]">
          {matches.length === 0 ? (
            <div className="px-3 py-2 text-[11px] text-muted">
              No matching contacts.
            </div>
          ) : (
            <ul className="divide-y divide-card-border">
              {matches.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onChange(c.id);
                      setQuery("");
                      setOpen(false);
                    }}
                    className="w-full px-3 py-2 text-left text-sm text-white transition-colors hover:bg-white/[0.04]"
                  >
                    {c.name}
                    {c.company ? (
                      <span className="ml-1 text-muted">({c.company})</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
