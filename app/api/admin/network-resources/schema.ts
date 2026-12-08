import { z } from "zod";

export const networkResourceSchema = z.object({
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(100),
  specialties: z.string().max(2000).optional(),
  description: z.string().max(10000).optional(),
  metroArea: z.string().max(1000).optional(),
  city: z.string().max(200).optional(),
  state: z.string().max(100).optional(),
  tier: z.string().max(20).optional(),
  contactName: z.string().max(200).optional(),
  contactEmail: z.string().max(300).optional(),
  contactPhone: z.string().max(100).optional(),
  website: z.string().max(1000).optional(),
  notes: z.string().max(10000).optional(),
  source: z.string().max(200).optional(),
  /**
   * Integer cents, or null to clear. Nothing but scripts/seed-pe-baseline.ts
   * could set this: the Reference page prints a day rate beside every network
   * resource, and only the shared baseline rows ever had one, so a workspace
   * looked at its own people with the money column permanently blank and no
   * field anywhere to fill it in.
   *
   * Cents, not dollars, because that is what the column stores and what
   * lib/money.ts formats. The client multiplies before it sends.
   */
  dayRateCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
});
