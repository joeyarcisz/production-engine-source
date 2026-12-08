/**
 * The expiration alerts on an example job's rights windows.
 *
 * Opening a rights window in the app writes three ExpirationEvent rows, at 60,
 * 30 and 7 days before it ends (POST /api/traffic/rights-windows). The example
 * specs wrote the windows and not the alerts, so every example window's page
 * read "Expiration alerts (0)" and nothing on it could ever fall due. This
 * writes the same three rows for each window a spec names.
 *
 * A row carries only its window and its lookahead. Due-ness is derived from
 * the window's endsAt (lib/rights-expiration), so a reseed that re-dates the
 * window re-dates its alerts too. `firedAt`, `acknowledgedAt` and
 * `acknowledgedByUserId` are never in the row, so a reseed never clears the
 * nightly sweep's stamp or a producer's acknowledgment.
 */
import { RIGHTS_LOOKAHEAD_DAYS } from "@/lib/traffic-guards";
import type { ExampleJobContext, ExampleJobRow } from "./types";

/** The 60, 30 and 7 day alerts for each rights window, by its `ctx.id` key. */
export function rightsWindowLookaheads(
  ctx: Pick<ExampleJobContext, "id">,
  windowKeys: readonly string[],
): Array<ExampleJobRow<"expirationEvent">> {
  return windowKeys.flatMap((key) =>
    RIGHTS_LOOKAHEAD_DAYS.map((daysBefore) => ({
      create: {
        id: ctx.id(`${key}-lookahead-${daysBefore}`),
        rightsWindowId: ctx.id(key),
        daysBefore,
      },
    })),
  );
}
