/**
 * Cursor pagination for /api/v1 list routes (spec FR-007).
 *
 * Order is always createdAt descending, then id descending, so rows created
 * in the same millisecond still have one fixed order. The cursor is the last
 * row's pair, base64url JSON, opaque to clients. A page reads `limit + 1` rows
 * to learn whether another page exists without counting.
 */
import { z } from "zod";

export const DEFAULT_LIMIT = 25;
export const MAX_LIMIT = 100;

export type CursorPosition = { createdAt: Date; id: string };

export function encodeCursor(position: CursorPosition): string {
  return Buffer.from(JSON.stringify({ c: position.createdAt.toISOString(), i: position.id }), "utf8").toString("base64url");
}

const cursorShape = z.object({ c: z.string().datetime(), i: z.string().min(1).max(64) }).strict();

/** The position a cursor names, or null when it is not one of ours. */
export function decodeCursor(cursor: string): CursorPosition | null {
  if (!/^[A-Za-z0-9_-]+$/.test(cursor) || cursor.length > 256) return null;
  try {
    const parsed = cursorShape.safeParse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
    if (!parsed.success) return null;
    return { createdAt: new Date(parsed.data.c), id: parsed.data.i };
  } catch {
    return null;
  }
}

/** The Prisma `where` fragment for rows after a cursor, in list order. */
export function afterCursor(position: CursorPosition | null) {
  if (!position) return {};
  return {
    OR: [{ createdAt: { lt: position.createdAt } }, { createdAt: position.createdAt, id: { lt: position.id } }],
  };
}

export const LIST_ORDER = [{ createdAt: "desc" as const }, { id: "desc" as const }];

/**
 * Cuts a `limit + 1` read to one page. `rows` must be in LIST_ORDER and carry
 * createdAt and id; `serialize` turns each kept row into its public shape.
 */
export function page<Row extends { createdAt: Date; id: string }, Out>(
  rows: Row[],
  limit: number,
  serialize: (row: Row) => Out,
): { data: Out[]; next_cursor: string | null } {
  const kept = rows.slice(0, limit);
  const last = kept[kept.length - 1];
  return {
    data: kept.map(serialize),
    next_cursor: rows.length > limit && last ? encodeCursor(last) : null,
  };
}
