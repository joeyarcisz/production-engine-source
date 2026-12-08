"use client";

import { useState } from "react";
import site from "@/components/marketing/site.module.css";
import type { MealRuleId, MealRuleOption } from "@/lib/production-calculators";
import {
  calculateMealPenalties,
  californiaMealPremium,
  contractPenalty,
  contractPenaltyTotal,
  formatClock,
  formatMoney,
  parseClock,
} from "@/lib/production-calculators/math";
import { Prompt, RuleNote, SelectField, TextField, joinWords, parseAmount, type FieldError } from "./calculator-fields";
import styles from "./calculators.module.css";

const MAX_MEALS = 4;

interface MealRow {
  key: number;
  start: string;
  end: string;
}

function minutesLabel(minutes: number): string {
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

export function MealPenaltyCalculator({
  rules,
  overtimeHref,
}: {
  rules: MealRuleOption[];
  overtimeHref: string;
}) {
  const [call, setCall] = useState("");
  const [wrap, setWrap] = useState("");
  const [rows, setRows] = useState<MealRow[]>([{ key: 0, start: "", end: "" }]);
  const [nextKey, setNextKey] = useState(1);
  const [ruleId, setRuleId] = useState<MealRuleId>(rules[0].id);
  const [firstHalfHour, setFirstHalfHour] = useState("");
  const [secondHalfHour, setSecondHalfHour] = useState("");
  const [eachAfter, setEachAfter] = useState("");
  const [people, setPeople] = useState("1");
  const [regularRate, setRegularRate] = useState("");

  const rule = rules.find((option) => option.id === ruleId) ?? rules[0];

  function updateRow(key: number, change: Partial<MealRow>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));
  }

  function addRow() {
    setRows((current) => [...current, { key: nextKey, start: "", end: "" }]);
    setNextKey((key) => key + 1);
  }

  function removeRow(key: number) {
    setRows((current) => current.filter((row) => row.key !== key));
  }

  function fillExample() {
    setCall("07:00");
    setWrap("21:00");
    setRows([{ key: nextKey, start: "13:45", end: "14:15" }]);
    setNextKey((key) => key + 1);
    setRuleId("contract");
    setFirstHalfHour("10");
    setSecondHalfHour("15");
    setEachAfter("20");
    setPeople("3");
  }

  // A meal row with both times blank is ignored. Errors from the math layer
  // name the position among the rows it saw, so map them back to the form.
  const filled = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => row.start.trim() !== "" || row.end.trim() !== "");

  const missing: string[] = [];
  if (!call.trim()) missing.push("the call time");
  if (!wrap.trim()) missing.push("the wrap time");

  const outcome =
    missing.length === 0
      ? calculateMealPenalties({
          call,
          wrap,
          meals: filled.map(({ row }) => ({ start: row.start, end: row.end })),
        })
      : null;

  let timelineError: FieldError | null = null;
  if (outcome && !outcome.ok) {
    const match = /^meal-(\d+)-(start|end)$/.exec(outcome.field);
    const field = match ? `meal-${filled[Number(match[1])].index}-${match[2]}` : outcome.field;
    const message = match
      ? outcome.message.replace(/meal (\d+)/gi, (text, n: string) => {
          const original = filled[Number(n) - 1]?.index;
          return original === undefined ? text : `${text[0]}eal ${original + 1}`;
        })
      : outcome.message;
    timelineError = { field, message };
  }
  const result = outcome?.ok ? outcome.value : null;

  // The money side needs its own inputs; the timeline shows without them.
  let moneyError: FieldError | null = null;
  const moneyMissing: string[] = [];
  let owed: { total: number; perPerson: number; headcount: number } | null = null;
  if (result) {
    if (rule.id === "contract") {
      const amounts = { firstHalfHour, secondHalfHour, eachAfter };
      if (!firstHalfHour.trim()) moneyMissing.push("the first half hour's penalty");
      if (!secondHalfHour.trim()) moneyMissing.push("the second half hour's penalty");
      if (!eachAfter.trim()) moneyMissing.push("the penalty for each half hour after");
      if (!people.trim()) moneyMissing.push("the number of people held");
      if (moneyMissing.length === 0) {
        const schedule = {
          firstHalfHour: parseAmount(amounts.firstHalfHour),
          secondHalfHour: parseAmount(amounts.secondHalfHour),
          eachAfter: parseAmount(amounts.eachAfter),
        };
        const headcount = parseAmount(people);
        const badAmount = (Object.keys(schedule) as Array<keyof typeof schedule>).find(
          (key) => !Number.isFinite(schedule[key]) || schedule[key] < 0,
        );
        if (badAmount) {
          moneyError = { field: badAmount, message: "Enter an amount in dollars, or 0." };
        } else if (!Number.isInteger(headcount) || headcount < 1) {
          moneyError = { field: "people", message: "Enter how many people were held, as a whole number." };
        } else {
          const total = contractPenaltyTotal(result, schedule, headcount);
          owed = { total, perPerson: total / headcount, headcount };
        }
      }
    } else {
      if (!regularRate.trim()) moneyMissing.push("the regular hourly rate");
      else {
        const rate = parseAmount(regularRate);
        if (!Number.isFinite(rate) || rate <= 0) {
          moneyError = { field: "regularRate", message: "Enter the regular hourly rate in dollars." };
        } else {
          const premium = californiaMealPremium(result, rate);
          owed = { total: premium, perPerson: premium, headcount: 1 };
        }
      }
    }
  }

  const schedule = {
    firstHalfHour: parseAmount(firstHalfHour),
    secondHalfHour: parseAmount(secondHalfHour),
    eachAfter: parseAmount(eachAfter),
  };

  return (
    <div className={styles.panel} data-calculator="meal">
      <div className={styles.form}>
        <TextField id="meal-call" field="call" label="Crew call" type="time" value={call} onChange={setCall} error={timelineError} />
        <TextField id="meal-wrap" field="wrap" label="Wrap" type="time" value={wrap} onChange={setWrap} error={timelineError} hint="A time earlier than call is read as the next morning." />
      </div>

      <div className={styles.rows}>
        {rows.map((row, index) => (
          <fieldset key={row.key} className={`${styles.row} ${styles.mealRow}`}>
            <legend className={styles.rowLegend}>Meal {index + 1}</legend>
            <TextField
              id={`meal-${index}-start`}
              field={`meal-${index}-start`}
              label="Meal started"
              type="time"
              value={row.start}
              onChange={(value) => updateRow(row.key, { start: value })}
              error={timelineError}
            />
            <TextField
              id={`meal-${index}-end`}
              field={`meal-${index}-end`}
              label="Crew back to work"
              type="time"
              value={row.end}
              onChange={(value) => updateRow(row.key, { end: value })}
              error={timelineError}
            />
            {rows.length > 1 ? (
              <button type="button" className={styles.removeButton} onClick={() => removeRow(row.key)}>
                Remove<span className={styles.visuallyHidden}> meal {index + 1}</span>
              </button>
            ) : null}
          </fieldset>
        ))}
      </div>

      <div className={styles.actions}>
        {rows.length < MAX_MEALS ? (
          <button type="button" className={`${site.button} ${site.buttonSecondary} ${site.buttonSmall}`} onClick={addRow}>
            Add a meal
          </button>
        ) : null}
        <button type="button" className={`${site.button} ${site.buttonSecondary} ${site.buttonSmall}`} onClick={fillExample}>
          Try the worked example
        </button>
      </div>

      <div className={styles.ruleBlock}>
        <SelectField<MealRuleId>
          id="meal-rule"
          label="Penalty rule"
          value={ruleId}
          onChange={setRuleId}
          options={rules.map((option) => ({ value: option.id, label: option.label }))}
          hint={<RuleNote summary={rule.summary} source={rule.source} />}
        />
        {rule.id === "contract" ? (
          <div className={styles.form}>
            <TextField id="meal-first" field="firstHalfHour" label="First half hour late" value={firstHalfHour} onChange={setFirstHalfHour} error={moneyError} money />
            <TextField id="meal-second" field="secondHalfHour" label="Second half hour" value={secondHalfHour} onChange={setSecondHalfHour} error={moneyError} money />
            <TextField id="meal-after" field="eachAfter" label="Each half hour after" value={eachAfter} onChange={setEachAfter} error={moneyError} money />
            <TextField id="meal-people" field="people" label="People held" numeric value={people} onChange={setPeople} error={moneyError} />
          </div>
        ) : (
          <div className={styles.form}>
            <TextField
              id="meal-regular-rate"
              field="regularRate"
              label="Regular hourly rate, one person"
              value={regularRate}
              onChange={setRegularRate}
              error={moneyError}
              money
              hint={
                <>
                  Paid by the day?{" "}
                  <a href={overtimeHref} className={site.inlineLink}>
                    The overtime calculator
                  </a>{" "}
                  turns a day rate into an hourly rate.
                </>
              }
            />
          </div>
        )}
      </div>

      <div className={styles.result} aria-live="polite">
        {result ? (
          <>
            {owed ? (
              <p className={styles.total}>
                <span className={styles.totalLabel}>
                  {rule.id === "contract"
                    ? owed.headcount === 1
                      ? "Meal penalties, one person"
                      : `Meal penalties, ${owed.headcount} people`
                    : "California meal premium, one person"}
                </span>
                <span data-testid="calculator-total">{formatMoney(owed.total)}</span>
              </p>
            ) : null}
            {owed && rule.id === "contract" && owed.headcount > 1 ? (
              <p className={styles.resultLine}>{formatMoney(owed.perPerson)} a person.</p>
            ) : null}
            {result.periods.length === 0 ? (
              <p className={styles.resultLine}>Wrap came within six hours of call, so no meal was due.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={`${styles.table} ${styles.stack}`}>
                  <caption className={styles.caption}>When each meal was due</caption>
                  <thead>
                    <tr>
                      <th scope="col">Meal</th>
                      <th scope="col">Due</th>
                      <th scope="col">Started</th>
                      <th scope="col">Late</th>
                      {rule.id === "contract" && owed ? <th scope="col" className={styles.num}>Penalty, each</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {result.periods.map((period) => (
                      <tr key={period.number}>
                        <th scope="row">Meal {period.number}</th>
                        <td data-label="Due">{formatClock(period.due)}</td>
                        <td data-label="Started">{period.mealStart === null ? `None before wrap at ${formatClock(result.wrap)}` : formatClock(period.mealStart)}</td>
                        <td data-label="Late">
                          {period.minutesLate === 0
                            ? "On time"
                            : `${minutesLabel(period.minutesLate)}, ${period.halfHours} half ${period.halfHours === 1 ? "hour" : "hours"}`}
                        </td>
                        {rule.id === "contract" && owed ? (
                          <td className={styles.num} data-label="Penalty, each">{formatMoney(contractPenalty(period.halfHours, schedule))}</td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <ul className={styles.notes}>
              {result.shortBreaks.map((index) => {
                const original = filled[index];
                const start = parseClock(original.row.start) ?? 0;
                const end = parseClock(original.row.end) ?? 0;
                const length = (end - start + 24 * 60) % (24 * 60);
                return (
                  <li key={original.row.key}>
                    Meal {original.index + 1} ran {minutesLabel(length)}. A break under 30 minutes is not a
                    meal period, so the meal clock kept running.
                  </li>
                );
              })}
              {result.periods.length > 0 && !result.anyLate ? <li>No meal ran late, so nothing is owed.</li> : null}
              {rule.id === "california" && result.anyLate ? (
                <li>One premium for the day, however many meals ran late.</li>
              ) : null}
              {!owed && !moneyError && moneyMissing.length > 0 && result.anyLate ? (
                <li>Enter {joinWords(moneyMissing)} to see what is owed.</li>
              ) : null}
              <li>An estimate for planning, not payroll.</li>
            </ul>
          </>
        ) : timelineError ? (
          <p className={styles.prompt}>Fix the field marked above to see the result.</p>
        ) : (
          <Prompt missing={missing} />
        )}
      </div>
    </div>
  );
}
