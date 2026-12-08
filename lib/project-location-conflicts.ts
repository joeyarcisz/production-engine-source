export type LocationWindow = {
  id: string;
  locationId: string;
  startsAt: Date | null;
  endsAt: Date | null;
};

export function findProjectLocationConflicts(windows: LocationWindow[]) {
  const conflicts: Array<{ firstId: string; secondId: string; locationId: string }> = [];
  for (let i = 0; i < windows.length; i += 1) {
    const first = windows[i];
    if (!first.startsAt || !first.endsAt || first.endsAt <= first.startsAt) continue;
    for (let j = i + 1; j < windows.length; j += 1) {
      const second = windows[j];
      if (first.locationId !== second.locationId || !second.startsAt || !second.endsAt) continue;
      if (first.startsAt < second.endsAt && second.startsAt < first.endsAt) {
        conflicts.push({ firstId: first.id, secondId: second.id, locationId: first.locationId });
      }
    }
  }
  return conflicts;
}
