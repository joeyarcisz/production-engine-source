const DEFAULT_MEAL_WINDOW_HOURS = 6;
const PENALTY_UNIT_MINUTES = 30;

export interface MealPenaltyInput {
  callAt: Date;
  firstMealCalledAt: Date | null;
  secondMealCalledAt?: Date | null;
  mealWindowHours?: number;
}

export interface MealPenaltyResult {
  firstMealUnits: number;
  secondMealUnits: number;
  totalUnits: number;
  severity: "green" | "yellow" | "red";
}

export function computeMealPenalty(input: MealPenaltyInput): MealPenaltyResult {
  const windowMs = (input.mealWindowHours ?? DEFAULT_MEAL_WINDOW_HOURS) * 60 * 60 * 1000;
  const firstDeadline = new Date(input.callAt.getTime() + windowMs);

  let firstMealUnits = 0;
  if (input.firstMealCalledAt && input.firstMealCalledAt > firstDeadline) {
    firstMealUnits = Math.ceil(
      (input.firstMealCalledAt.getTime() - firstDeadline.getTime()) /
        (PENALTY_UNIT_MINUTES * 60 * 1000),
    );
  }

  let secondMealUnits = 0;
  if (input.secondMealCalledAt && input.firstMealCalledAt) {
    const secondDeadline = new Date(input.firstMealCalledAt.getTime() + windowMs);
    if (input.secondMealCalledAt > secondDeadline) {
      secondMealUnits = Math.ceil(
        (input.secondMealCalledAt.getTime() - secondDeadline.getTime()) /
          (PENALTY_UNIT_MINUTES * 60 * 1000),
      );
    }
  }

  const totalUnits = firstMealUnits + secondMealUnits;
  const severity: "green" | "yellow" | "red" =
    totalUnits === 0 ? "green" : totalUnits <= 2 ? "yellow" : "red";

  return { firstMealUnits, secondMealUnits, totalUnits, severity };
}
