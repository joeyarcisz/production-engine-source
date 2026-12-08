import { z } from "zod";

export const VarianceNoteSchema = z.object({
  whatMoved: z.string().min(1),
  whyMoved: z.string().min(1),
  avoidable: z.boolean(),
  approved: z.boolean(),
  scheduleOrDeliverableImpact: z.string().optional(),
  notes: z.string().optional(),
});

export type VarianceNote = z.infer<typeof VarianceNoteSchema>;

export function summarizeVarianceNote(note: VarianceNote): string {
  const avoidable = note.avoidable ? "avoidable" : "unavoidable";
  const approved = note.approved ? "approved" : "unapproved";
  const impact = note.scheduleOrDeliverableImpact
    ? `; impact: ${note.scheduleOrDeliverableImpact}`
    : "";
  return `${note.whatMoved} (${avoidable}, ${approved})${impact}`;
}
