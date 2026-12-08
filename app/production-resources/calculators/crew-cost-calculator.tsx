"use client";

import { useState } from "react";
import site from "@/components/marketing/site.module.css";
import { calculateCrewCost, formatMoney } from "@/lib/production-calculators/math";
import { TextField, parseAmount, type FieldError } from "./calculator-fields";
import styles from "./calculators.module.css";

const MAX_LINES = 30;

interface CrewRow {
  key: number;
  position: string;
  people: string;
  dayRate: string;
  days: string;
}

const EMPTY_ROW = { position: "", people: "", dayRate: "", days: "" };

function isBlank(row: CrewRow): boolean {
  return [row.position, row.people, row.dayRate, row.days].every((value) => value.trim() === "");
}

export function CrewCostCalculator() {
  const [rows, setRows] = useState<CrewRow[]>([{ key: 0, ...EMPTY_ROW }]);
  const [nextKey, setNextKey] = useState(1);
  const [fringe, setFringe] = useState("");

  function updateRow(key: number, change: Partial<CrewRow>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));
  }

  function addRow() {
    setRows((current) => [...current, { key: nextKey, ...EMPTY_ROW }]);
    setNextKey((key) => key + 1);
  }

  function removeRow(key: number) {
    setRows((current) => current.filter((row) => row.key !== key));
  }

  function fillExample() {
    setRows([
      { key: nextKey, position: "Gaffer", people: "1", dayRate: "700", days: "2" },
      { key: nextKey + 1, position: "Grip", people: "2", dayRate: "500", days: "2" },
    ]);
    setNextKey((key) => key + 2);
    setFringe("20");
  }

  // Blank rows are ignored. The math layer names a field by its place among
  // the rows it saw, so map that back to the row on screen.
  const filled = rows.map((row, index) => ({ row, index })).filter(({ row }) => !isBlank(row));
  const fringePercent = fringe.trim() === "" ? 0 : parseAmount(fringe);
  const outcome =
    filled.length > 0
      ? calculateCrewCost(
          filled.map(({ row }, index) => ({
            position: row.position.trim() || `Line ${filled[index].index + 1}`,
            people: parseAmount(row.people),
            dayRate: parseAmount(row.dayRate),
            days: parseAmount(row.days),
          })),
          fringePercent,
        )
      : null;

  let error: FieldError | null = null;
  if (outcome && !outcome.ok) {
    const match = /^line-(\d+)-(\w+)$/.exec(outcome.field);
    error = match
      ? { field: `line-${filled[Number(match[1])].index}-${match[2]}`, message: outcome.message }
      : { field: outcome.field, message: outcome.message };
  }
  const result = outcome?.ok ? outcome.value : null;
  const subtotalFor = (rowIndex: number) => {
    if (!result) return null;
    const position = filled.findIndex(({ index }) => index === rowIndex);
    return position === -1 ? null : result.lines[position].subtotal;
  };

  return (
    <div className={styles.panel} data-calculator="crew">
      <div className={styles.rows}>
        {rows.map((row, index) => {
          const subtotal = subtotalFor(index);
          return (
            <fieldset key={row.key} className={`${styles.row} ${styles.crewRow}`}>
              <legend className={styles.rowLegend}>Line {index + 1}</legend>
              <div className={styles.positionCell}>
                <TextField
                  id={`line-${index}-position`}
                  field={`line-${index}-position`}
                  label="Position"
                  value={row.position}
                  onChange={(value) => updateRow(row.key, { position: value })}
                  error={error}
                />
              </div>
              <TextField
                id={`line-${index}-people`}
                field={`line-${index}-people`}
                label="People"
                numeric
                value={row.people}
                onChange={(value) => updateRow(row.key, { people: value })}
                error={error}
              />
              <TextField
                id={`line-${index}-dayRate`}
                field={`line-${index}-dayRate`}
                label="Day rate"
                value={row.dayRate}
                onChange={(value) => updateRow(row.key, { dayRate: value })}
                error={error}
                money
              />
              <TextField
                id={`line-${index}-days`}
                field={`line-${index}-days`}
                label="Days"
                numeric
                value={row.days}
                onChange={(value) => updateRow(row.key, { days: value })}
                error={error}
              />
              <p className={styles.subtotal}>
                <span className={styles.subtotalLabel}>Subtotal</span>
                {subtotal === null ? "None yet" : formatMoney(subtotal)}
              </p>
              {rows.length > 1 ? (
                <button type="button" className={styles.removeButton} onClick={() => removeRow(row.key)}>
                  Remove<span className={styles.visuallyHidden}> line {index + 1}</span>
                </button>
              ) : null}
            </fieldset>
          );
        })}
      </div>

      <div className={styles.actions}>
        {rows.length < MAX_LINES ? (
          <button type="button" className={`${site.button} ${site.buttonSecondary} ${site.buttonSmall}`} onClick={addRow}>
            Add a position
          </button>
        ) : null}
        <button type="button" className={`${site.button} ${site.buttonSecondary} ${site.buttonSmall}`} onClick={fillExample}>
          Try the worked example
        </button>
      </div>

      <div className={styles.ruleBlock}>
        <div className={styles.form}>
          <TextField
            id="crew-fringe"
            field="fringe"
            label="Fringe (%)"
            numeric
            value={fringe}
            onChange={setFringe}
            error={error}
            optional
            hint="Payroll taxes, workers' compensation and union benefits, as a percentage of labor. Ask your payroll company for the rate."
          />
        </div>
      </div>

      <div className={styles.result} aria-live="polite">
        {result ? (
          <>
            <p className={styles.total}>
              <span className={styles.totalLabel}>Crew budget</span>
              <span data-testid="calculator-total">{formatMoney(result.total)}</span>
            </p>
            <dl className={styles.summary}>
              <div>
                <dt>Labor</dt>
                <dd>{formatMoney(result.labor)}</dd>
              </div>
              <div>
                <dt>Fringe{fringePercent > 0 ? `, ${fringePercent}%` : ""}</dt>
                <dd>{fringePercent > 0 ? formatMoney(result.fringe) : "None entered"}</dd>
              </div>
              <div>
                <dt>Person-days</dt>
                <dd>{Math.round(result.personDays * 100) / 100}</dd>
              </div>
            </dl>
            <ul className={styles.notes}>
              <li>An estimate for planning, not payroll.</li>
            </ul>
          </>
        ) : error ? (
          <p className={styles.prompt}>Fix the field marked above to see the result.</p>
        ) : (
          <p className={styles.prompt}>Enter a position with its people, day rate and days to see the total.</p>
        )}
      </div>
    </div>
  );
}
