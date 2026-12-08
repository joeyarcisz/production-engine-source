import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { requireTenant } from "@/lib/tenant-context";
import {
  WORKSPACE_EDITABLE_FIELDS,
  toWorkspaceSettingsDTO,
  workspaceLastChangeFromActivity,
  workspaceSettingsPatchSchema,
  workspaceSettingsValuesFromPatch,
  type WorkspaceSettingsField,
} from "@/lib/workspace-settings";
import {
  WorkspaceConfigurationMissingError,
  WorkspaceConflictError,
  getLastWorkspaceChange,
  persistWorkspaceSettings,
} from "@/lib/workspace-settings-persistence";

const WORKSPACE_SELECT = {
  companyName: true,
  legalName: true,
  logoUrl: true,
  primaryColor: true,
  homeMarket: true,
  ianaTimezone: true,
  currency: true,
  documentNumberPrefix: true,
  replyToEmail: true,
  bccEmail: true,
  mailingAddress: true,
  showPoweredByOnPublicPages: true,
  updatedAt: true,
} satisfies Prisma.TenantConfigSelect;

function fieldErrors(issues: { path: PropertyKey[]; message: string }[]) {
  const errors: Partial<Record<WorkspaceSettingsField, string>> = {};
  for (const issue of issues) {
    const field = issue.path[0];
    if (
      typeof field === "string" &&
      WORKSPACE_EDITABLE_FIELDS.includes(field as WorkspaceSettingsField) &&
      !errors[field as WorkspaceSettingsField]
    ) {
      errors[field as WorkspaceSettingsField] = issue.message;
    }
  }
  return errors;
}

async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const tenant = requireTenant();
  const [config, lastActivity] = await Promise.all([
    prisma.tenantConfig.findFirst({ select: WORKSPACE_SELECT }),
    getLastWorkspaceChange(),
  ]);
  if (!config) {
    return NextResponse.json(
      {
        error: "Company settings could not load.",
        recovery: "Contact support to restore the workspace configuration.",
      },
      {
        status: 404,
        headers: { "cache-control": "private, no-store" },
      },
    );
  }
  return NextResponse.json(
    toWorkspaceSettingsDTO(config, {
      writable: tenant.writable !== false,
      readOnlyReason:
        tenant.writable === false
          ? "This workspace is read-only because its billing status does not allow changes."
          : null,
      lastChange: workspaceLastChangeFromActivity(lastActivity),
    }),
    { headers: { "cache-control": "private, no-store" } },
  );
}

async function PATCHInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const tenant = requireTenant();
  if (tenant.writable === false) {
    return NextResponse.json(
      {
        error: "This workspace is read-only.",
        recovery: "Resolve billing to restore editing, AI generation, and sends.",
      },
      { status: 402 },
    );
  }

  const invalidJson = Symbol("invalid-json");
  const body = await request.json().catch(() => invalidJson);
  if (body === invalidJson) {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }
  const parsed = workspaceSettingsPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Review the highlighted workspace fields.",
        fieldErrors: fieldErrors(parsed.error.issues),
      },
      { status: 400 },
    );
  }

  const nextValues = workspaceSettingsValuesFromPatch(parsed.data);
  const expectedVersion = new Date(parsed.data.version);

  try {
    const result = await persistWorkspaceSettings({
      actor: {
        id: auth.id,
        name: auth.name,
        email: auth.email,
      },
      expectedVersion,
      nextValues,
    });

    return NextResponse.json(
      toWorkspaceSettingsDTO(result.config, {
        writable: true,
        lastChange:
          result.lastChange ??
          workspaceLastChangeFromActivity(await getLastWorkspaceChange()),
      }),
    );
  } catch (error) {
    if (error instanceof WorkspaceConflictError) {
      return NextResponse.json(
        {
          error: "Company settings changed in another session.",
          recovery: "Reload the latest settings, review them, and try again.",
        },
        { status: 409 },
      );
    }
    if (error instanceof WorkspaceConfigurationMissingError) {
      return NextResponse.json(
        {
          error: "Company settings could not load.",
          recovery: "Contact support to restore the workspace configuration.",
        },
        { status: 409 },
      );
    }
    if (
      error instanceof Error &&
      "httpStatus" in error &&
      Number((error as { httpStatus: number }).httpStatus) === 402
    ) {
      return NextResponse.json(
        {
          error: "This workspace is read-only.",
          recovery: "Resolve billing to restore editing, AI generation, and sends.",
        },
        { status: 402 },
      );
    }
    logError({ route: "PATCH /api/system/workspace" }, error);
    return NextResponse.json(
      {
        error: "Company settings could not be saved.",
        recovery: "Your edits are still here. Try again in a moment.",
      },
      { status: 500 },
    );
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
