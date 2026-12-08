/**
 * Tenant intake endpoint (Phase 5 wire): a messy paste or upload becomes a
 * persisted, provenance-tracked scope read. Accepts JSON {text} (paste) or
 * multipart form-data with a `file` field (upload). Behind the session seam
 * (withAppTenant, write-gated), so tenancy + billing enforcement apply before
 * any byte is stored.
 *
 * The response carries the canonical scope-read href (C5): the client
 * navigates to what the server returns, never a constructed URL.
 */
export const maxDuration = 300;

import { withAppTenant, NoSessionError } from "@/lib/app-auth";
import { requireSection } from "@/lib/section-access";
import { TenantNotWritableError } from "@/lib/billing/enforcement";
import { UsageCapError } from "@/lib/billing/usage-caps";
import { stageIntakeUpload, stageIntakePaste } from "@/lib/intake/persistence";
import { runIntakeToScope } from "@/lib/intake/pipeline";
import { INTAKE_NDJSON_MIME, encodeIntakeProgressLine } from "@/lib/intake/progress";
import { DOCUMENT_UPLOAD_MAX_BYTES } from "@/lib/document-intake";
import { logError } from "@/lib/logger";
import { creditExhaustionResponse } from "@/lib/ai-stream-error";

const PASTE_MAX_CHARS = 200_000;

export async function POST(request: Request) {
  // This route enters the tenant scope through withAppTenant, not the
  // withTenantRoute wrapper that derives the section from the URL, so it
  // declares the section itself. scripts/check-section-permissions.ts
  // fails the build if a route in a gated tree has neither, and if the
  // section named here disagrees with the one the URL resolves to.
  //
  // `estimates`, not `pipeline`: this ends in createEstimateFromGeneration,
  // so a paste mints an Estimate priced off the rate card. It is the
  // estimator's paste/upload door, and /app/estimator/intake, the only page
  // that calls it, is gated the same way.
  const denied = await requireSection("estimates");
  if (denied) return denied;
  try {
    return await withAppTenant(async () => {
      const contentType = request.headers.get("content-type") ?? "";

      let stagingId: string;
      if (contentType.includes("multipart/form-data")) {
        // Malformed multipart (bad boundary, truncated body) is a client
        // error, not a 500.
        const form = await request.formData().catch(() => null);
        if (!form) {
          return Response.json({ error: "Malformed upload body." }, { status: 400 });
        }
        const file = form.get("file");
        if (!(file instanceof File) || file.size === 0) {
          return Response.json({ error: "Attach a non-empty file." }, { status: 400 });
        }
        if (file.size > DOCUMENT_UPLOAD_MAX_BYTES) {
          return Response.json(
            { error: `File is larger than ${Math.round(DOCUMENT_UPLOAD_MAX_BYTES / 1024 / 1024)} MB.` },
            { status: 400 }
          );
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const { staging } = await stageIntakeUpload({
          bytes,
          filename: file.name || "uploaded-document",
          declaredMime: file.type || null,
        });
        stagingId = staging.id;
      } else {
        const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
        const text = typeof body?.text === "string" ? body.text.trim() : "";
        if (!text) {
          return Response.json({ error: "Paste the brief text." }, { status: 400 });
        }
        if (text.length > PASTE_MAX_CHARS) {
          return Response.json(
            { error: `Paste is longer than ${PASTE_MAX_CHARS.toLocaleString()} characters.` },
            { status: 400 }
          );
        }
        const { staging } = await stageIntakePaste({ text });
        stagingId = staging.id;
      }

      if (request.headers.get("accept")?.includes(INTAKE_NDJSON_MIME)) {
        const encoder = new TextEncoder();
        const capturedStagingId = stagingId;
        const stream = new ReadableStream<Uint8Array>({
          // `start` runs SYNCHRONOUSLY inside the ReadableStream constructor,
          // which itself runs inside this withAppTenant callback, so the
          // AsyncLocalStorage tenant scope from lib/tenant-context is still
          // live when runIntakeToScope's first await point captures it, so no
          // extra propagation is needed here.
          start(controller) {
            const enqueue = (line: string) => controller.enqueue(encoder.encode(line));
            void (async () => {
              try {
                const result = await runIntakeToScope(capturedStagingId, {
                  onProgress: (event) => enqueue(encodeIntakeProgressLine(event)),
                });
                enqueue(encodeIntakeProgressLine({ kind: "result", result }));
              } catch (error) {
                let message = "Intake failed. Try again.";
                if (error instanceof TenantNotWritableError) {
                  message = error.message;
                } else {
                  const creditResponse = creditExhaustionResponse(error, "tenant");
                  if (creditResponse) {
                    message = await creditResponse.text();
                  } else {
                    logError({ route: "POST /api/app/intake (stream)" }, error);
                  }
                }
                enqueue(encodeIntakeProgressLine({ kind: "error", message }));
              } finally {
                controller.close();
              }
            })();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: {
            "Content-Type": `${INTAKE_NDJSON_MIME}; charset=utf-8`,
            "Cache-Control": "no-store",
            "X-Accel-Buffering": "no",
          },
        });
      }

      const result = await runIntakeToScope(stagingId);
      return Response.json(result, { status: 201 });
    }, { write: true });
  } catch (error) {
    if (error instanceof NoSessionError) {
      return Response.json({ error: error.message }, { status: error.httpStatus });
    }
    if (error instanceof TenantNotWritableError || error instanceof UsageCapError) {
      return Response.json({ error: error.message }, { status: error.httpStatus });
    }
    const creditResponse = creditExhaustionResponse(error, "tenant");
    if (creditResponse) return creditResponse;
    logError({ route: "POST /api/app/intake" }, error);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
