"use client";

import { useEffect } from "react";
import DialogShell from "@/components/admin/DialogShell";

export default function SlideOutPanel({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);
  return (
    <DialogShell
      open={open}
      onClose={onClose}
      title="Detail panel"
      variant="drawer"
      align="right"
      maxWidthClass="max-w-[420px]"
    >
      <div className="h-full w-full bg-card animate-[slideIn_200ms_ease-out]">
        {children}
      </div>
    </DialogShell>
  );
}
