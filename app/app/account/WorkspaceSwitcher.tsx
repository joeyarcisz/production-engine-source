"use client";
/* eslint-disable react-hooks/set-state-in-effect -- initial workspace hydration */
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
type Workspace = {
  tenantId: string;
  name: string;
  role: string;
  active: boolean;
};
export function WorkspaceSwitcher() {
  const router = useRouter();
  const [rows, setRows] = useState<Workspace[]>([]);
  const load = useCallback(async () => {
    const response = await fetch("/api/auth/workspaces");
    if (response.ok) setRows(await response.json());
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function change(tenantId: string) {
    const response = await fetch("/api/auth/workspaces/switch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tenantId }),
    });
    if (response.ok) {
      router.push("/app");
      router.refresh();
    } else {
      toast.error("That workspace could not be opened. Try again.");
    }
  }
  if (rows.length < 2) return null;
  return (
    <section style={{ marginTop: 36 }}>
      <h2
        style={{
          fontFamily: "var(--font-heading)",
          fontSize: 16,
          textTransform: "uppercase",
          letterSpacing: "0.06em",
        }}
      >
        Workspace
      </h2>
      <div style={{ display: "grid", gap: 8, maxWidth: 420 }}>
        {rows.map((row) => (
          <button
            key={row.tenantId}
            disabled={row.active}
            onClick={() => void change(row.tenantId)}
            style={{
              padding: 12,
              textAlign: "left",
              border: "1px solid var(--color-card-border)",
              opacity: row.active ? 0.6 : 1,
            }}
          >
            {row.name} · {row.role.toLowerCase()}
            {row.active ? " (active)" : ""}
          </button>
        ))}
      </div>
    </section>
  );
}
