/**
 * Layer C wrappers for by-id access to [SCOPED] models.
 *
 * `findUnique({ where: { id } })` bypasses the scoping extension's where
 * injection (the documented donor-codebase leak class), so the extension
 * refuses it and this module provides the safe equivalents: findFirst /
 * updateMany / deleteMany with an explicit `{ id, tenantId }` compound where.
 */
import { requireTenant } from "./tenant-context";

// Structural delegate shapes. Internals cast to keep Prisma's generated
// argument types (which are stricter than these) assignable at call sites.
/* eslint-disable @typescript-eslint/no-explicit-any */
interface CreateDelegate<T> {
  create(args: any): Promise<T>;
}
interface FindDelegate<T> {
  findFirst(args: any): Promise<T | null>;
}
interface UpdateManyDelegate {
  updateMany(args: any): Promise<{ count: number }>;
}
interface DeleteManyDelegate {
  deleteMany(args: any): Promise<{ count: number }>;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Create a scoped row without hand-passing tenantId. Prisma's generated
 * create types require tenantId even though the runtime extension stamps it;
 * this wrapper supplies it from the current tenant scope so call sites stay
 * both type-correct and tenant-correct.
 */
export async function createScoped<T>(
  delegate: CreateDelegate<T>,
  data: Record<string, unknown>
): Promise<T> {
  const { tenantId } = requireTenant();
  return await delegate.create({ data: { ...data, tenantId } });
}

/** Fetch a scoped row by id: returns null unless it belongs to the current tenant. */
export async function findByIdScoped<T>(
  delegate: FindDelegate<T>,
  id: string
): Promise<T | null> {
  const { tenantId } = requireTenant();
  // `await` INSIDE this function: Prisma queries are lazy promises that
  // execute on await: awaiting here keeps execution inside the caller's
  // tenant scope even if the caller returns this promise out of it.
  return await delegate.findFirst({ where: { id, tenantId } });
}

/**
 * Update a scoped row by id within the current tenant. Returns the number of
 * rows updated (0 = not found or foreign tenant). tenantId in `data` is
 * dropped: rows never move across tenants.
 */
export async function updateByIdScoped(
  delegate: UpdateManyDelegate,
  id: string,
  data: Record<string, unknown>
): Promise<number> {
  const { tenantId } = requireTenant();
  const rest = { ...data };
  delete rest.tenantId;
  const result = await delegate.updateMany({ where: { id, tenantId }, data: rest });
  return result.count;
}

/** Delete a scoped row by id within the current tenant. Returns rows deleted. */
export async function deleteByIdScoped(
  delegate: DeleteManyDelegate,
  id: string
): Promise<number> {
  const { tenantId } = requireTenant();
  const result = await delegate.deleteMany({ where: { id, tenantId } });
  return result.count;
}
