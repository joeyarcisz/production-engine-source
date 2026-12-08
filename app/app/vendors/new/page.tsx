"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { ApiMessageError, readApiError } from "@/lib/safe-error";

type Category = { id: string; name: string; slug: string };

export default function NewVendorPage() {
  const router = useRouter();
  const [categories, setCategories] = useState<Category[]>([]);
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [categoryFallback, setCategoryFallback] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [website, setWebsite] = useState("");
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);
  const [reloadingCategories, setReloadingCategories] = useState(false);

  // Both branches used to end at an empty list, which renders as a select
  // holding only "Uncategorized" plus the free-text fallback. The producer
  // reads that as a tenant with no categories and types one by hand, and the
  // vendor lands outside every category the workspace already has.
  const loadCategories = useCallback(async () => {
    setReloadingCategories(true);
    setCategoriesError(null);
    try {
      const res = await fetch("/api/vendor-categories");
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
  }, []);

  useEffect(() => {
    // The loader owns its own in-flight and error state, so a retry can re-run it.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    void loadCategories();
  }, [loadCategories]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("sending");
    setError(null);
    const chosen = categories.find((c) => c.id === categoryId);
    const res = await fetch("/api/vendors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        category: chosen?.name ?? categoryFallback,
        categoryId: categoryId || null,
        email: email || null,
        phone: phone || null,
        notes: [website ? `Website: ${website}` : "", notes].filter(Boolean).join("\n") || null,
      }),
    });
    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not create vendor");
      setStatus("error");
      return;
    }
    const vendor: { id: string } = await res.json();
    router.push(`/app/vendors/${vendor.id}`);
  }

  return (
    <AdminPaperPage width="narrow">
      <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest mb-6">
        New vendor
      </h1>
      <form onSubmit={submit} className="space-y-4">
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">Name</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          />
        </label>
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">Category</span>
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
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
            <span className="text-[10px] uppercase tracking-widest text-muted">Category fallback</span>
            <input aria-label="camera, grip, post, music, insurance, etc."
              type="text"
              value={categoryFallback}
              onChange={(e) => setCategoryFallback(e.target.value)}
              placeholder="camera, grip, post, music, insurance, etc."
              className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
            />
          </label>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-[10px] uppercase tracking-widest text-muted">Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
            />
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-widest text-muted">Phone</span>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
            />
          </label>
        </div>
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">Website</span>
          <input
            type="url"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          />
        </label>
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">Notes</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
          />
        </label>
        <button
          type="submit"
          disabled={status === "sending"}
          className="px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
        >
          {status === "sending" ? "Creating..." : "Create vendor"}
        </button>
        {error && <p className="text-xs text-red-400">{error}</p>}
      </form>
    </AdminPaperPage>
  );
}
