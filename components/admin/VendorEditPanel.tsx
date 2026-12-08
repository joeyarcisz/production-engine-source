"use client";

import { useCallback, useEffect, useState } from "react";
import type { TaxClassification } from "@prisma/client";
import { TAX_CLASSIFICATION_OPTIONS } from "@/lib/tax-classification";
import { useRouter } from "next/navigation";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { ApiMessageError, readApiError } from "@/lib/safe-error";
import { isExampleRecordId } from "@/lib/example-project";

type Category = { id: string; name: string; slug: string };

export type VendorEditFields = {
  id: string;
  name: string;
  category: string | null;
  categoryId: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  address: string | null;
  city: string | null;
  hours: string | null;
  preferred: boolean;
  notes: string | null;
  w9OnFile: boolean;
  taxClassification: TaxClassification | null;
};

/**
 * Correcting a vendor after it exists.
 *
 * /app/vendors/new writes a vendor and /app/vendors/[id] displays it, and there
 * the record stopped. PATCH and DELETE on /api/vendors/[id] were complete and
 * had no caller anywhere in the product, so a name typed wrong, an email that
 * bounced, or a vendor who changed hands stayed that way for the life of the
 * workspace. The only recorded fix was to create a second vendor beside the
 * first, which is how a directory turns into two of everything.
 *
 * Two details worth keeping:
 *
 *   CATEGORY IS TWO FIELDS. `categoryId` points at a VendorCategory row;
 *   `category` is a free-text fallback for a workspace that has not made that
 *   category yet. lib/preferred-rate.ts coalesces them in that order, so both
 *   are sent together and picking from the list clears the fallback.
 *
 *   WEBSITE HAS A COLUMN, AND A LEGACY FALLBACK. /app/vendors/new still folds
 *   the url into notes as a first line reading `Website: <url>`, and the
 *   detail page reads `vendor.website ?? that line`. The input here writes the
 *   real column, so correcting it here wins over the old note without
 *   rewriting the rest of the note.
 *
 * Every field the route's updateSchema accepts is offered here on purpose. One
 * it accepts and this panel does not send is a field that stays wrong forever,
 * which is the whole defect this panel exists to close.
 */
export default function VendorEditPanel({
  vendor,
}: {
  vendor: VendorEditFields;
}) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [open, setOpen] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);
  const [reloadingCategories, setReloadingCategories] = useState(false);

  const [name, setName] = useState(vendor.name);
  const [categoryId, setCategoryId] = useState(vendor.categoryId ?? "");
  const [categoryFallback, setCategoryFallback] = useState(
    vendor.categoryId ? "" : (vendor.category ?? ""),
  );
  const [contactName, setContactName] = useState(vendor.contactName ?? "");
  const [email, setEmail] = useState(vendor.email ?? "");
  const [phone, setPhone] = useState(vendor.phone ?? "");
  const [website, setWebsite] = useState(vendor.website ?? "");
  const [address, setAddress] = useState(vendor.address ?? "");
  const [city, setCity] = useState(vendor.city ?? "");
  const [hours, setHours] = useState(vendor.hours ?? "");
  const [preferred, setPreferred] = useState(vendor.preferred);
  const [notes, setNotes] = useState(vendor.notes ?? "");
  const [w9OnFile, setW9OnFile] = useState(vendor.w9OnFile);
  const [taxClassification, setTaxClassification] = useState<TaxClassification | "">(
    vendor.taxClassification ?? "",
  );

  const [status, setStatus] = useState<"idle" | "saving" | "deleting">("idle");
  const [error, setError] = useState<string | null>(null);

  const loadCategories = useCallback(async () => {
    setReloadingCategories(true);
    setCategoriesError(null);
    try {
      // Only an example vendor may pick from the example categories.
      const res = await fetch(
        isExampleRecordId(vendor.id)
          ? "/api/vendor-categories?includeExamples=true"
          : "/api/vendor-categories",
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Vendor categories could not be loaded."),
        );
      }
      const rows = await res.json();
      setCategories(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setCategoriesError(loadFailureMessage(err, "vendor categories"));
    } finally {
      setReloadingCategories(false);
    }
  }, [vendor.id]);

  useEffect(() => {
    // Only once the panel is opened: the list is a second request, and a
    // producer reading the vendor page has not asked for it yet.
    if (!open) return;
    // The loader owns its own in-flight and error state, so a retry re-runs it.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    void loadCategories();
  }, [open, loadCategories]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setStatus("saving");
    setError(null);
    const chosen = categories.find((c) => c.id === categoryId);
    const res = await fetch(`/api/vendors/${vendor.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        // Both halves, always: clearing the select has to clear the id, or the
        // vendor keeps a category the producer just removed.
        categoryId: categoryId || null,
        category: chosen?.name ?? categoryFallback.trim() ?? null,
        contactName: contactName.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        website: website.trim() || null,
        address: address.trim() || null,
        city: city.trim() || null,
        hours: hours.trim() || null,
        preferred,
        notes: notes.trim() || null,
        w9OnFile,
        taxClassification: taxClassification || null,
      }),
    });
    if (!res.ok) {
      setError(await readApiError(res, "The vendor could not be saved."));
      setStatus("idle");
      return;
    }
    setStatus("idle");
    setOpen(false);
    router.refresh();
  }

  async function remove() {
    const ok = await confirm({
      message: `Delete ${vendor.name}? A vendor with quotes, commitments, invoices, holds or bookings against it will not be deleted, and you will be told which.`,
      destructive: true,
    });
    if (!ok) return;
    setStatus("deleting");
    setError(null);
    const res = await fetch(`/api/vendors/${vendor.id}`, { method: "DELETE" });
    if (!res.ok) {
      // 409 here is the useful case: the route names what is holding the
      // record, and that sentence is more use than "could not delete".
      setError(await readApiError(res, "The vendor could not be deleted."));
      setStatus("idle");
      return;
    }
    router.push("/app/vendors");
    router.refresh();
  }

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="min-h-[44px] font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel hover:underline"
        >
          Edit vendor
        </button>
        <p className="text-xs text-muted">
          Name, category, contact, address, hours and notes. Everything else
          on this page is read back from the quotes, commitments and invoices
          below.
        </p>
        {error && <p className="w-full text-xs text-red-400">{error}</p>}
      </div>
    );
  }

  return (
    <form onSubmit={save} className="max-w-2xl space-y-4">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Name</span>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Category</span>
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
        >
          <option value="">Uncategorized (specify below)</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {categoriesError && (
          <LoadFailureNotice
            compact
            what="vendor categories"
            detail={categoriesError}
            retrying={reloadingCategories}
            onRetry={() => void loadCategories()}
            className="mt-2"
          />
        )}
      </label>

      {!categoryId && (
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Category fallback
          </span>
          <input
            aria-label="camera, grip, post, music, insurance, etc."
            type="text"
            value={categoryFallback}
            onChange={(e) => setCategoryFallback(e.target.value)}
            placeholder="camera, grip, post, music, insurance, etc."
            className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
          />
        </label>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Contact name
          </span>
          <input
            type="text"
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
          />
        </label>
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">Email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">Phone</span>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
          />
        </label>
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">Website</span>
          <input
            type="url"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            placeholder="https://"
            className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">Address</span>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
          />
        </label>
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">City</span>
          <input
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
          />
        </label>
      </div>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Hours</span>
        <input
          type="text"
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          placeholder="Mon-Fri 8-6, weekend pickup by arrangement"
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
        />
      </label>

      <label className="flex items-center gap-3">
        <input
          type="checkbox"
          checked={preferred}
          onChange={(e) => setPreferred(e.target.checked)}
          className="h-4 w-4 rounded border-card-border bg-transparent"
        />
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Preferred vendor
        </span>
      </label>

      {/* Both from the vendor's W-9. 1099 prep sets a corporation aside and
          flags anyone over the line without a W-9. */}
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          checked={w9OnFile}
          onChange={(e) => setW9OnFile(e.target.checked)}
          className="h-4 w-4 rounded border-card-border bg-transparent"
        />
        <span className="text-[10px] uppercase tracking-widest text-muted">W-9 on file</span>
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Tax classification (W-9 line 3a)
        </span>
        <select
          value={taxClassification}
          onChange={(e) => setTaxClassification(e.target.value as TaxClassification | "")}
          className="mt-1 min-h-11 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
        >
          <option value="">Not recorded</option>
          {TAX_CLASSIFICATION_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Notes</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={4}
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-sm text-steel"
        />
        <span className="mt-1 block text-xs text-muted">
          A line reading <code className="text-chrome">Website: https://…</code>{" "}
          becomes the Website link in Contact & Source above. The rest
          is yours.
        </span>
      </label>

      <div className="flex flex-wrap items-center gap-4 pt-2">
        <button
          type="submit"
          disabled={status !== "idle"}
          className="min-h-[44px] rounded bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-black disabled:opacity-50"
        >
          {status === "saving" ? "Saving..." : "Save vendor"}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          className="min-h-[44px] font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted hover:text-steel"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void remove()}
          disabled={status !== "idle"}
          className="ml-auto min-h-[44px] font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-red-400 hover:underline disabled:opacity-50"
        >
          {status === "deleting" ? "Deleting..." : "Delete vendor"}
        </button>
      </div>

      {error && <p className="text-xs text-red-400">{error}</p>}
      {ConfirmDialogEl}
    </form>
  );
}
