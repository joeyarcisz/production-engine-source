"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LogActivityForm({
  crewMemberId,
}: {
  crewMemberId: string;
}) {
  const router = useRouter();
  const [type, setType] = useState("note");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!description.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/people/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, description, crewMemberId }),
      });
      if (!response.ok) throw new Error("Activity could not be logged.");
      setDescription("");
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Activity could not be logged.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap gap-2">
      <select
        value={type}
        onChange={(e) => setType(e.target.value)}
        className="bg-black/60 border border-card-border text-white text-sm px-3 py-2"
      >
        <option value="note">Note</option>
        <option value="call">Call</option>
        <option value="meeting">Meeting</option>
      </select>
      <input
        aria-label="Activity description"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Description..."
        className="min-w-64 flex-1 bg-black/60 border border-card-border text-white text-sm px-3 py-2"
      />
      <button
        type="submit"
        disabled={saving || !description.trim()}
        className="bg-steel text-black px-3 py-2 text-[10px] uppercase tracking-widest disabled:opacity-40"
      >
        {saving ? "Logging..." : "Log"}
      </button>
      {error ? <p className="w-full text-red-300 text-xs">{error}</p> : null}
    </form>
  );
}
