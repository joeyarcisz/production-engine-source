export type EstimateScopeLineInput = Readonly<{
  name: string;
  category: string;
  department: string;
  quantity: number;
  days: number;
}>;

export type EstimateScopeLineIdentity = Readonly<{
  name: string;
  category: string;
  department: string;
  quantity: number;
  days: number;
}>;

function normalizeScopeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function compareScopeLines(
  left: EstimateScopeLineIdentity,
  right: EstimateScopeLineIdentity,
): number {
  return (
    compareText(left.name, right.name) ||
    compareText(left.category, right.category) ||
    compareText(left.department, right.department) ||
    left.quantity - right.quantity ||
    left.days - right.days
  );
}

/**
 * Builds the complete, order-independent scope identity for one estimate path.
 * The returned multiset contains only real scope dimensions and retains one
 * entry per input line, including duplicates.
 */
export function buildEstimateScopeIdentity(
  lines: readonly EstimateScopeLineInput[],
): readonly EstimateScopeLineIdentity[] {
  return lines
    .map(({ name, category, department, quantity, days }) => ({
      name: normalizeScopeText(name),
      category,
      department: normalizeScopeText(department),
      quantity,
      days,
    }))
    .sort(compareScopeLines);
}

function scopeLinesAreEqual(
  left: EstimateScopeLineIdentity,
  right: EstimateScopeLineIdentity,
): boolean {
  return (
    left.name === right.name &&
    left.category === right.category &&
    left.department === right.department &&
    left.quantity === right.quantity &&
    left.days === right.days
  );
}

export function estimateScopeIdentitiesAreEqual(
  leftLines: readonly EstimateScopeLineInput[],
  rightLines: readonly EstimateScopeLineInput[],
): boolean {
  const left = buildEstimateScopeIdentity(leftLines);
  const right = buildEstimateScopeIdentity(rightLines);
  return (
    left.length === right.length &&
    left.every((line, index) => scopeLinesAreEqual(line, right[index]))
  );
}
