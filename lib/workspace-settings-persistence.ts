import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import {
  WORKSPACE_EDITABLE_FIELDS,
  WORKSPACE_FIELD_LABELS,
  diffWorkspaceSettings,
  workspaceLastChangeFromActivity,
  type CanonicalWorkspaceSettingsValues,
  type WorkspaceLastChange,
  type WorkspaceSettingsField,
} from "@/lib/workspace-settings";

const WORKSPACE_PERSIST_SELECT = {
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

export const WORKSPACE_LAST_CHANGE_SELECT = {
  metadata: true,
  createdAt: true,
} satisfies Prisma.ActivitySelect;

export class WorkspaceConflictError extends Error {
  constructor() {
    super("Company settings changed in another session.");
    this.name = "WorkspaceConflictError";
  }
}

export class WorkspaceConfigurationMissingError extends Error {
  constructor() {
    super("Company settings could not load.");
    this.name = "WorkspaceConfigurationMissingError";
  }
}

function workspaceValues(source: CanonicalWorkspaceSettingsValues) {
  return Object.fromEntries(
    WORKSPACE_EDITABLE_FIELDS.map((field) => [field, source[field]]),
  ) as CanonicalWorkspaceSettingsValues;
}

function changedValues(
  values: CanonicalWorkspaceSettingsValues,
  changedFields: WorkspaceSettingsField[],
) {
  return Object.fromEntries(
    changedFields.map((field) => [field, values[field]]),
  );
}

export async function getLastWorkspaceChange() {
  return prisma.activity.findFirst({
    where: { action: "workspace.settings.updated" },
    orderBy: { createdAt: "desc" },
    select: WORKSPACE_LAST_CHANGE_SELECT,
  });
}

export async function persistWorkspaceSettings(input: {
  actor: {
    id: string;
    name: string;
    email: string;
  };
  expectedVersion: Date;
  nextValues: CanonicalWorkspaceSettingsValues;
}) {
  const tenantId = requireTenant().tenantId;

  return prisma.$transaction(async (tx) => {
    const current = await tx.tenantConfig.findFirst({
      select: WORKSPACE_PERSIST_SELECT,
    });
    if (!current) throw new WorkspaceConfigurationMissingError();
    if (current.updatedAt.getTime() !== input.expectedVersion.getTime()) {
      throw new WorkspaceConflictError();
    }

    const currentValues = workspaceValues(current);
    const changedFields = diffWorkspaceSettings(
      currentValues,
      input.nextValues,
    );
    if (changedFields.length === 0) {
      return {
        config: current,
        changedFields,
        lastChange: null as WorkspaceLastChange | null,
      };
    }

    const updatedCount = await tx.tenantConfig.updateMany({
      where: { updatedAt: input.expectedVersion },
      data: input.nextValues,
    });
    if (updatedCount.count !== 1) throw new WorkspaceConflictError();

    await tx.tenant.update({
      where: { id: tenantId },
      data: { name: input.nextValues.companyName },
    });

    const updated = await tx.tenantConfig.findFirst({
      select: WORKSPACE_PERSIST_SELECT,
    });
    if (!updated) throw new WorkspaceConfigurationMissingError();

    const activity = await tx.activity.create({
      data: {
        tenantId,
        type: "updated",
        action: "workspace.settings.updated",
        description: `Company settings updated: ${changedFields
          .map((field) => WORKSPACE_FIELD_LABELS[field])
          .join(", ")}.`,
        metadata: {
          actorId: input.actor.id,
          actorName: input.actor.name,
          actorEmail: input.actor.email,
          changedFields,
          before: changedValues(currentValues, changedFields),
          after: changedValues(input.nextValues, changedFields),
        },
      },
      select: WORKSPACE_LAST_CHANGE_SELECT,
    });

    return {
      config: updated,
      changedFields,
      lastChange: workspaceLastChangeFromActivity(activity),
    };
  });
}
