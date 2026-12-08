"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import DialogShell from "@/components/admin/DialogShell";
import AddWithImportSheet from "@/components/admin/AddWithImportSheet";
import {
  SourceRow,
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { centsToDollars, gearMoney } from "@/lib/gear-inventory";
import { MONEY_INPUT_PROPS } from "@/lib/money-input";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";
import { useJevSearch } from "@/lib/search/use-jev-search";

export type GearInventoryItem = {
  id: string;
  name: string;
  category: string | null;
  sku: string | null;
  dailyRateCents: number | null;
  quantity: number;
  description: string | null;
  ownerNotes: string | null;
  replacementValueCents: number | null;
  active: boolean;
};

type SortKey = "name" | "dailyRate" | "quantity";
type SortDirection = "asc" | "desc";
type ActiveFilter = "all" | "active" | "inactive";

type FormState = {
  name: string;
  category: string;
  sku: string;
  dailyRate: string;
  quantity: string;
  replacementValue: string;
  description: string;
  ownerNotes: string;
  active: boolean;
};

const EMPTY_FORM: FormState = {
  name: "",
  category: "",
  sku: "",
  dailyRate: "",
  quantity: "1",
  replacementValue: "",
  description: "",
  ownerNotes: "",
  active: true,
};

function formForItem(item: GearInventoryItem): FormState {
  return {
    name: item.name,
    category: item.category ?? "",
    sku: item.sku ?? "",
    dailyRate: centsToDollars(item.dailyRateCents),
    quantity: String(item.quantity),
    replacementValue: centsToDollars(item.replacementValueCents),
    description: item.description ?? "",
    ownerNotes: item.ownerNotes ?? "",
    active: item.active,
  };
}

export default function GearInventoryAdmin({
  items,
  canImport,
}: {
  items: GearInventoryItem[];
  /** Workspace admins only, the same gate as the import route. */
  canImport: boolean;
}) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();

  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");

  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<GearInventoryItem | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const activeItems = useMemo(
    () => items.filter(
      (item) => activeFilter === "all" || (activeFilter === "active" ? item.active : !item.active),
    ),
    [activeFilter, items],
  );
  const searchResults = useJevSearch(
    search,
    activeItems.map((item) => ({
      id: item.id,
      title: item.name,
      description: item.description ?? item.category ?? undefined,
    })),
  );
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return searchResults
      .filter(
        activeItems,
        (item) => item.id,
        (item) =>
          !query ||
            item.name.toLowerCase().includes(query) ||
            (item.sku ?? "").toLowerCase().includes(query) ||
            (item.category ?? "").toLowerCase().includes(query),
      )
      .toSorted((a, b) => {
        let comparison = 0;
        if (sortKey === "name") comparison = a.name.localeCompare(b.name);
        if (sortKey === "dailyRate") {
          comparison = (a.dailyRateCents ?? 0) - (b.dailyRateCents ?? 0);
        }
        if (sortKey === "quantity") comparison = a.quantity - b.quantity;
        return sortDirection === "asc" ? comparison : -comparison;
      });
  }, [activeItems, search, searchResults, sortDirection, sortKey]);

  function sortBy(key: SortKey) {
    if (key === sortKey) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDirection("asc");
    }
  }

  function sortIcon(key: SortKey) {
    if (key !== sortKey) return " ↕";
    return sortDirection === "asc" ? " ↑" : " ↓";
  }

  function openAdd() {
    setEditingItem(null);
    setForm(EMPTY_FORM);
    setFormError("");
    setDialogOpen(true);
  }

  function openEdit(item: GearInventoryItem) {
    setEditingItem(item);
    setForm(formForItem(item));
    setFormError("");
    setDialogOpen(true);
  }

  function closeDialog() {
    if (submitting) return;
    setDialogOpen(false);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError("");
    setSubmitting(true);

    const data = {
      name: form.name.trim(),
      category: form.category.trim() || null,
      sku: form.sku.trim() || null,
      dailyRate: form.dailyRate.trim() || null,
      quantity: Number(form.quantity) || 0,
      replacementValue: form.replacementValue.trim() || null,
      description: form.description.trim() || null,
      ownerNotes: form.ownerNotes.trim() || null,
      active: form.active,
    };

    try {
      const url = editingItem
        ? `/api/gear/items/${editingItem.id}`
        : "/api/gear/items";
      const res = await fetch(url, {
        method: editingItem ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "That gear item could not be saved. Try again."),
        );
      }

      setDialogOpen(false);
      router.refresh();
    } catch (err) {
      setFormError(
        displayErrorMessage(err, "That gear item could not be saved. Try again."),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(item: GearInventoryItem) {
    if (!(await confirm({ message: `Delete "${item.name}"? This cannot be undone.`, destructive: true }))) {
      return;
    }
    const res = await fetch(`/api/gear/items/${item.id}`, { method: "DELETE" });
    if (res.ok) {
      router.refresh();
    } else {
      toast.error(await readApiError(res, "That gear item could not be deleted. Try again."));
    }
  }

  const inputClasses =
    "w-full border border-card-border bg-black/60 px-4 py-2.5 text-sm text-white transition-colors placeholder:text-muted focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60";
  const labelClasses =
    "block text-[10px] uppercase tracking-[0.14em] text-muted mb-1 font-[family-name:var(--font-heading)]";

  return (
    <AdminPaperPage>
      <AdminPaperHeader
        title="Gear"
        meta={`${items.length} total`}
        action={
          <button
            type="button"
            onClick={() => setAddSheetOpen(true)}
            className={sheetPrimaryClasses}
          >
            Add gear
          </button>
        }
      />

      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-white">
            Gear
          </h2>
        </div>
        <div className="dashboard-card-body space-y-4">
          <input
            aria-label="Search gear..."
            type="text"
            placeholder="Search by name, SKU or category..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={`${inputClasses} max-w-xs`}
          />

          <div className="flex flex-wrap gap-1.5">
            <FilterButton active={activeFilter === "all"} onClick={() => setActiveFilter("all")}>
              All ({items.length})
            </FilterButton>
            <FilterButton active={activeFilter === "active"} onClick={() => setActiveFilter("active")}>
              Active ({items.filter((item) => item.active).length})
            </FilterButton>
            <FilterButton active={activeFilter === "inactive"} onClick={() => setActiveFilter("inactive")}>
              Inactive ({items.filter((item) => !item.active).length})
            </FilterButton>
          </div>

          <div className="overflow-x-auto border border-card-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-card-border">
                  <SortableHeading label="Name" column="name" onSort={sortBy} icon={sortIcon("name")} />
                  <Heading>Category</Heading>
                  <SortableHeading
                    label="Daily Rate"
                    column="dailyRate"
                    onSort={sortBy}
                    icon={sortIcon("dailyRate")}
                  />
                  <SortableHeading label="Qty" column="quantity" onSort={sortBy} icon={sortIcon("quantity")} />
                  <Heading>Active</Heading>
                  <Heading>{""}</Heading>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-xs text-muted">
                      {items.length === 0 ? (
                        <span className="block max-w-2xl leading-relaxed">
                          No gear yet. Use Add gear above to import your
                          inventory or type an item in, with a daily rate,
                          and you can pick it on a project&apos;s equipment list,
                          place holds on it and book it instead of typing it
                          each time.
                        </span>
                      ) : (
                        <span className="block max-w-2xl leading-relaxed">
                          None of your {items.length} item
                          {items.length === 1 ? "" : "s"} match this search
                          and filter. Clear them to see the rest.
                        </span>
                      )}
                    </td>
                  </tr>
                ) : null}
                {filtered.map((item, index) => (
                  <tr
                    key={item.id}
                    className={`border-b border-card-border transition-colors hover:bg-graphite/50 ${
                      index % 2 === 1 ? "bg-navy/30" : ""
                    }`}
                  >
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        className="text-steel transition-colors hover:text-white"
                      >
                        {item.name}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-sm border border-card-border px-2 py-0.5 text-[10px] uppercase tracking-widest text-chrome">
                        {item.category ?? "-"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-chrome">
                      {item.dailyRateCents == null
                        ? "Not set"
                        : `${gearMoney(item.dailyRateCents)}/day`}
                    </td>
                    <td className="px-4 py-3 text-chrome">{item.quantity}</td>
                    <td className="px-4 py-3">
                      <span className={`text-xs ${item.active ? "text-green-400" : "text-muted"}`}>
                        {item.active ? "Yes" : "No"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-3">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          className="text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          className="text-[10px] uppercase tracking-widest text-red-400 transition-colors hover:text-red-300"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
            Showing {filtered.length} of {items.length} items
          </p>
        </div>
      </div>

      <AddWithImportSheet
        open={addSheetOpen}
        onClose={() => setAddSheetOpen(false)}
        title="Add gear"
        description="Bring in the inventory you already keep, or type one item in. Everything here can be picked on a project's equipment list, held and booked."
        canImport={canImport}
        importKind="gear"
        importRowName="A spreadsheet of your gear"
        importTitle="Import gear"
        importSummary="The gear you own. Rates and replacement values are read as dollars and stored to the cent. An item that is already here is matched by SKU, then by name, and blank cells never wipe what you typed."
        importColumns="Name or Item, Category, SKU or Serial, Quantity, Daily Rate, Replacement Value, Description, and Notes"
      >
        <SourceRow
          name="Just one item"
          detail="Type a name. A daily rate, quantity and replacement value are optional."
          action={
            <button
              type="button"
              onClick={() => {
                setAddSheetOpen(false);
                openAdd();
              }}
              className={canImport ? sheetActionClasses : sheetPrimaryClasses}
            >
              Type one in
            </button>
          }
        />
      </AddWithImportSheet>

      <DialogShell
        open={dialogOpen}
        onClose={closeDialog}
        title={editingItem ? "Edit gear" : "Add one item"}
      >
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
            <div>
              <label htmlFor="gear-name" className={labelClasses}>
                Name <span className="text-steel">*</span>
              </label>
              <input
                id="gear-name"
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="gear-category" className={labelClasses}>Category</label>
              <input
                id="gear-category"
                type="text"
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="gear-sku" className={labelClasses}>SKU</label>
              <input
                id="gear-sku"
                type="text"
                value={form.sku}
                onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="gear-quantity" className={labelClasses}>Quantity</label>
              <input
                id="gear-quantity"
                type="number"
                min="0"
                step="1"
                value={form.quantity}
                onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="gear-daily-rate" className={labelClasses}>Daily rate ($)</label>
              <input
                {...MONEY_INPUT_PROPS}
                id="gear-daily-rate"
                min="0"
                value={form.dailyRate}
                onChange={(e) => setForm((f) => ({ ...f, dailyRate: e.target.value }))}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="gear-replacement-value" className={labelClasses}>Replacement value ($)</label>
              <input
                {...MONEY_INPUT_PROPS}
                id="gear-replacement-value"
                min="0"
                value={form.replacementValue}
                onChange={(e) => setForm((f) => ({ ...f, replacementValue: e.target.value }))}
                className={inputClasses}
              />
            </div>
          </div>

          <div>
            <label htmlFor="gear-description" className={labelClasses}>Description</label>
            <textarea
              id="gear-description"
              rows={3}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              className={inputClasses}
            />
          </div>

          <div>
            <label htmlFor="gear-owner-notes" className={labelClasses}>Owner notes</label>
            <textarea
              id="gear-owner-notes"
              rows={3}
              value={form.ownerNotes}
              onChange={(e) => setForm((f) => ({ ...f, ownerNotes: e.target.value }))}
              className={inputClasses}
            />
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              role="switch"
              aria-checked={form.active}
              aria-labelledby="gear-active-label"
              onClick={() => setForm((f) => ({ ...f, active: !f.active }))}
              className="paper-toggle"
            >
              <span />
            </button>
            <span id="gear-active-label" className="text-xs text-chrome">
              {form.active ? "Active" : "Inactive"}
            </span>
          </div>

          {formError && (
            <p className="text-red-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
              {formError}
            </p>
          )}

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {submitting ? "Saving..." : editingItem ? "Save changes" : "Add gear"}
            </button>
            <button
              type="button"
              onClick={closeDialog}
              disabled={submitting}
              className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-3"
            >
              Cancel
            </button>
          </div>
        </form>
      </DialogShell>

      {ConfirmDialogEl}
    </AdminPaperPage>
  );
}

function FilterButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-sm border px-2.5 py-1 text-[10px] uppercase tracking-widest transition-colors ${
        active
          ? "border-steel bg-steel/10 text-steel"
          : "border-card-border text-muted hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <th
      scope="col"
      className="px-4 py-3 text-left font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted"
    >
      {children}
    </th>
  );
}

function SortableHeading({
  label,
  column,
  onSort,
  icon,
}: {
  label: string;
  column: SortKey;
  onSort: (key: SortKey) => void;
  icon: string;
}) {
  return (
    <th
      scope="col"
      onClick={() => onSort(column)}
      /* No `text-white` on hover and no `text-steel` on the arrow. Both
         tokens resolve to #2f2922 on paper, and this header sits on the
         table masthead, which is #221d18: the arrow measured 1.16:1 and the
         label disappeared under the pointer. The band supplies the ink, and
         the hover reads as a lift in opacity instead. */
      className="cursor-pointer select-none px-4 py-3 text-left font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-opacity hover:opacity-75"
    >
      {label}
      <span>{icon}</span>
    </th>
  );
}
