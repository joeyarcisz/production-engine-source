"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { vendorCategorySlug } from "@/lib/vendor-category-slug";

export default function NewCategoryForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("sending");
    setError(null);
    const res = await fetch("/api/vendor-categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        slug: vendorCategorySlug(name),
        description: description || undefined,
      }),
    });
    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not create category");
      setStatus("error");
      return;
    }
    setName("");
    setDescription("");
    setStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap gap-2 items-end max-w-2xl">
      <label className="block flex-1 min-w-[12rem]">
        <span className="text-[10px] uppercase tracking-widest text-muted">Name</span>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
        />
      </label>
      <label className="block flex-1 min-w-[16rem]">
        <span className="text-[10px] uppercase tracking-widest text-muted">Description (optional)</span>
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
        />
      </label>
      <button
        type="submit"
        disabled={status === "sending"}
        className="px-3 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest"
      >
        {status === "sending" ? "Adding..." : "Add"}
      </button>
      {error && <p className="text-xs text-red-400 w-full">{error}</p>}
    </form>
  );
}
