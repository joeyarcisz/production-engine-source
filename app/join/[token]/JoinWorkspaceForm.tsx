"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import site from "@/components/marketing/site.module.css";

export function JoinWorkspaceForm({
  token,
  existingAccount,
}: {
  token: string;
  existingAccount: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(formData: FormData) {
    setBusy(true);
    setError("");
    const response = await fetch(`/api/auth/invites/${token}/accept`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        existingAccount
          ? {}
          : { name: formData.get("name"), password: formData.get("password") },
      ),
    });
    const body = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok)
      return setError(body.error ?? "Invitation could not be accepted");
    /* "/app", not a named page. An invitation cannot confer OWNER and most
       confer neither ADMIN nor the system section, so /app/system/users --
       which requireSystemPageAdmin refuses to anyone below admin, bounced a
       new MEMBER or FIELD_PRODUCER straight back out to /app/account. They had
       just joined a production workspace and landed on their own profile.

       /app decides where a person starts by what they actually hold: Getting
       Started, else Projects if they hold it, else firstOpenAppHref. It cannot
       choose a page the joiner cannot open.

       A brand-new account goes there too. The accept route signs in everyone
       it accepts, so a new teammate arrives with a session and never retypes
       the password they just chose. */
    router.push("/app");
    router.refresh();
  }
  return (
    <form action={submit} className={site.form}>
      {existingAccount ? (
        <p className={site.formText}>Accept using your signed-in account.</p>
      ) : (
        <>
          <div className={site.field}>
            <label htmlFor="join-name" className={site.fieldLabel}>
              Your name
            </label>
            <input
              id="join-name"
              name="name"
              required
              autoComplete="name"
              className={site.input}
            />
          </div>
          <div className={site.field}>
            <label htmlFor="join-password" className={site.fieldLabel}>
              Create password
            </label>
            <input
              id="join-password"
              name="password"
              type="password"
              minLength={12}
              required
              autoComplete="new-password"
              aria-describedby="join-password-hint"
              className={site.input}
            />
            <p id="join-password-hint" className={site.fieldHint}>
              At least 12 characters.
            </p>
          </div>
        </>
      )}
      {error ? (
        <p role="alert" className={site.formError}>
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={busy}
        aria-busy={busy}
        className={`${site.button} ${site.buttonPrimary} ${site.buttonBlock}`}
      >
        {busy ? "Accepting…" : "Accept invitation"}
      </button>
    </form>
  );
}
