"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export type StartPacketContact = {
  phone: string | null;
  mailingStreet: string | null;
  mailingCity: string | null;
  mailingState: string | null;
  mailingZip: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
};

export default function CrewStartPacketForm({
  token,
  contact,
  submitted,
}: {
  token: string;
  contact: StartPacketContact;
  submitted: boolean;
}) {
  const router = useRouter();
  const [phone, setPhone] = useState(contact.phone ?? "");
  const [mailingStreet, setMailingStreet] = useState(contact.mailingStreet ?? "");
  const [mailingCity, setMailingCity] = useState(contact.mailingCity ?? "");
  const [mailingState, setMailingState] = useState(contact.mailingState ?? "");
  const [mailingZip, setMailingZip] = useState(contact.mailingZip ?? "");
  const [emergencyContactName, setEmergencyContactName] = useState(contact.emergencyContactName ?? "");
  const [emergencyContactPhone, setEmergencyContactPhone] = useState(contact.emergencyContactPhone ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/start/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone,
          mailingStreet,
          mailingCity,
          mailingState,
          mailingZip,
          emergencyContactName,
          emergencyContactPhone,
        }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(data?.error ?? "That did not save. Try again.");
        return;
      }
      setSaved(true);
      router.refresh();
    } catch {
      setError("That did not save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="mt-3 space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {submitted || saved ? <p className="text-xs text-emerald-400">Saved. Update any field and save again anytime.</p> : null}
      <label className="block text-xs text-muted">
        Phone
        <input
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          autoComplete="tel"
          className="mt-1 block min-h-11 w-full border border-card-border bg-black px-3 text-sm text-white"
        />
      </label>
      <label className="block text-xs text-muted">
        Mailing street
        <input
          value={mailingStreet}
          onChange={(event) => setMailingStreet(event.target.value)}
          autoComplete="street-address"
          className="mt-1 block min-h-11 w-full border border-card-border bg-black px-3 text-sm text-white"
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs text-muted">
          City
          <input
            value={mailingCity}
            onChange={(event) => setMailingCity(event.target.value)}
            autoComplete="address-level2"
            className="mt-1 block min-h-11 w-full border border-card-border bg-black px-3 text-sm text-white"
          />
        </label>
        <label className="block text-xs text-muted">
          State
          <input
            value={mailingState}
            onChange={(event) => setMailingState(event.target.value)}
            autoComplete="address-level1"
            className="mt-1 block min-h-11 w-full border border-card-border bg-black px-3 text-sm text-white"
          />
        </label>
      </div>
      <label className="block text-xs text-muted">
        Zip
        <input
          value={mailingZip}
          onChange={(event) => setMailingZip(event.target.value)}
          autoComplete="postal-code"
          className="mt-1 block min-h-11 w-full border border-card-border bg-black px-3 text-sm text-white"
        />
      </label>
      <label className="block text-xs text-muted">
        Emergency contact name
        <input
          value={emergencyContactName}
          onChange={(event) => setEmergencyContactName(event.target.value)}
          autoComplete="name"
          className="mt-1 block min-h-11 w-full border border-card-border bg-black px-3 text-sm text-white"
        />
      </label>
      <label className="block text-xs text-muted">
        Emergency contact phone
        <input
          value={emergencyContactPhone}
          onChange={(event) => setEmergencyContactPhone(event.target.value)}
          autoComplete="tel"
          className="mt-1 block min-h-11 w-full border border-card-border bg-black px-3 text-sm text-white"
        />
      </label>
      {error ? (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={busy}
        className="min-h-11 border border-white px-4 text-xs uppercase tracking-widest text-white disabled:opacity-50"
      >
        {busy ? "Saving" : "Save"}
      </button>
    </form>
  );
}
