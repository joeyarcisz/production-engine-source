"use client";

/**
 * The signer's form. Ported from the donor's public signing page
 * (gearedlikeamachine app/d/[token]/page.tsx:396-400, which renders
 * `<FormRenderer isAdmin={false} ...>`, and :131-141 for the required-field
 * rule, now shared in lib/document-signer-fields).
 *
 * The clone replaced this with a read-only value grid, so the fields a
 * template declares for its signer were displayed as "Not provided" and never
 * collected. Documents completed structurally empty.
 *
 * This keeps the server component that wraps it: the page still resolves the
 * tenant, gates access, and marks VIEWED. Only the fields and the clickwrap
 * move to the client, and they submit to the existing sign route rather than a
 * new API, so the signing engine and its audit record are untouched.
 */

import { useState } from "react";
import FormRenderer from "./FormRenderer";
import type { FieldSchema } from "@/lib/document-types";
import {
  producerMissingFieldList,
  producerRequiredFieldErrors,
  signerFields,
  signerRequiredFieldErrors,
} from "@/lib/document-signer-fields";

export function PublicDocumentForm({
  token,
  fieldSchema,
  initialFormData,
  requiresSignature,
}: {
  token: string;
  fieldSchema: FieldSchema;
  initialFormData: Record<string, unknown>;
  requiresSignature: boolean;
}) {
  const [formData, setFormData] = useState<Record<string, unknown>>(initialFormData);
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const hasSignerFields = signerFields(fieldSchema).length > 0;
  // Required terms the sender owns and left blank. The signer cannot enter
  // them, and the sign route refuses without them, so say so up front instead
  // of showing an asterisk on an empty read-only box and a button that fails.
  const missingProducer = producerRequiredFieldErrors(fieldSchema, initialFormData);
  const blockedBySender = Object.keys(missingProducer).length > 0;

  async function submit() {
    if (busy || blockedBySender) return;
    setError(null);

    const fieldErrors = signerRequiredFieldErrors(fieldSchema, formData);
    if (requiresSignature) {
      if (name.trim().length < 2) {
        fieldErrors.signature = "Type your full legal name to sign.";
      } else if (!agreed) {
        fieldErrors.signature = "Confirm you agree to the terms.";
      }
    }
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      setError("Complete the highlighted fields before signing.");
      return;
    }
    setErrors({});

    setBusy(true);
    try {
      const response = await fetch(`/api/doc/${token}/sign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), formData }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        fieldErrors?: Record<string, string>;
      };
      if (!response.ok) {
        if (result.fieldErrors) setErrors(result.fieldErrors);
        setError(result.error ?? "Could not record the signature.");
        return;
      }
      window.location.reload();
    } catch {
      setError(
        "The signature could not be recorded. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-10 border-t border-card-border pt-8">
      {hasSignerFields ? (
        <>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-muted">
            Your details
          </p>
          <h2 className="font-heading text-xl uppercase tracking-wider text-white">
            Complete this document
          </h2>
          <div className="mt-6">
            <FormRenderer
              fieldSchema={fieldSchema}
              formData={formData}
              onChange={setFormData}
              isAdmin={false}
              errors={{ ...missingProducer, ...errors }}
            />
          </div>
        </>
      ) : null}

      {requiresSignature ? (
        <div className={hasSignerFields ? "mt-10 border-t border-card-border pt-8" : ""}>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-muted">
            Electronic signature
          </p>
          <h2 className="font-heading text-xl uppercase tracking-wider text-white">
            Review and sign
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-chrome">
            Type your full legal name to execute this document electronically.
            The signing time, network address, and device information will be
            retained with the signed audit record.
          </p>
          <label className="mt-6 block max-w-lg">
            <span className="mb-2 block text-xs uppercase tracking-wider text-muted">
              Full legal name
            </span>
            <input
              aria-label="Full legal name"
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="w-full border border-card-border bg-black px-4 py-3 text-white outline-none focus:border-steel"
            />
          </label>
          <label className="mt-5 flex max-w-lg cursor-pointer items-start gap-3 text-sm text-steel">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(event) => setAgreed(event.target.checked)}
              className="mt-1 accent-white"
            />
            <span>I have read this document and agree to its terms.</span>
          </label>
          {errors.signature ? (
            <p role="alert" className="mt-3 text-sm text-red-400">
              {errors.signature}
            </p>
          ) : null}
        </div>
      ) : null}

      {blockedBySender ? (
        <p role="alert" className="mt-4 text-sm text-red-400">
          This document is missing {producerMissingFieldList(fieldSchema, missingProducer)} from
          the sender. Ask them to fill it in; it cannot be signed until they do.
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="mt-4 text-sm text-red-400">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        onClick={submit}
        disabled={busy || blockedBySender}
        className="mt-6 bg-steel px-6 py-3 text-xs font-bold uppercase tracking-[0.14em] text-black disabled:cursor-not-allowed disabled:opacity-40"
      >
        {busy ? "Signing..." : "I agree and sign"}
      </button>
    </section>
  );
}
