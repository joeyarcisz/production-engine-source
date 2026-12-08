const DEFAULT_TURNAROUND_HOURS = 10;

export interface TurnaroundInput {
  previousWrapAt: Date;
  nextCallAt: Date;
  minimumHours?: number;
}

export interface TurnaroundResult {
  hours: number;
  minimumHours: number;
  violation: boolean;
  shortfallHours: number;
  severity: "green" | "yellow" | "red";
}

export function computeTurnaround(input: TurnaroundInput): TurnaroundResult {
  const minimumHours = input.minimumHours ?? DEFAULT_TURNAROUND_HOURS;
  const hours =
    (input.nextCallAt.getTime() - input.previousWrapAt.getTime()) / (60 * 60 * 1000);
  const shortfallHours = Math.max(0, minimumHours - hours);
  const violation = shortfallHours > 0;
  const severity: "green" | "yellow" | "red" =
    !violation ? "green" : shortfallHours <= 1 ? "yellow" : "red";
  return { hours, minimumHours, violation, shortfallHours, severity };
}
