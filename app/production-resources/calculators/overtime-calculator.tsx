"use client";

import { useState } from "react";
import site from "@/components/marketing/site.module.css";
import type { OvertimePreset, OvertimePresetId } from "@/lib/production-calculators";
import { calculateOvertime, formatMoney, type OvertimeRule } from "@/lib/production-calculators/math";
import { Prompt, RuleNote, SelectField, TextField, parseAmount } from "./calculator-fields";
import styles from "./calculators.module.css";

type RateType = "day" | "hour";

function trimNumber(value: number): string {
  return String(Math.round(value * 100) / 100);
}

export function OvertimeCalculator({ presets }: { presets: OvertimePreset[] }) {
  const [rateType, setRateType] = useState<RateType>("day");
  const [rate, setRate] = useState("");
  const [hoursCovered, setHoursCovered] = useState("");
  const [hoursWorked, setHoursWorked] = useState("");
  const [presetId, setPresetId] = useState<OvertimePresetId>(presets[0].id);
  const [customTimeAndHalf, setCustomTimeAndHalf] = useState("");
  const [customDouble, setCustomDouble] = useState("");

  const preset = presets.find((candidate) => candidate.id === presetId) ?? presets[0];
  const rule: OvertimeRule = preset.rule ?? {
    timeAndHalfAfter: parseAmount(customTimeAndHalf),
    doubleTimeAfter: customDouble.trim() === "" ? null : parseAmount(customDouble),
  };

  const missing: string[] = [];
  if (!rate.trim()) missing.push(rateType === "day" ? "the day rate" : "the hourly rate");
  if (rateType === "day" && !hoursCovered.trim()) missing.push("the hours it covers");
  if (!hoursWorked.trim()) missing.push("the hours worked");
  if (preset.id === "custom" && !customTimeAndHalf.trim()) missing.push("when time and a half starts");

  const outcome =
    missing.length === 0
      ? calculateOvertime({
          rateType,
          rate: parseAmount(rate),
          hoursCovered: parseAmount(hoursCovered),
          hoursWorked: parseAmount(hoursWorked),
          rule,
        })
      : null;
  const error = outcome && !outcome.ok ? { field: outcome.field, message: outcome.message } : null;
  const result = outcome?.ok ? outcome.value : null;

  function fillExample() {
    setRateType("day");
    setRate("660");
    setHoursCovered("10");
    setHoursWorked("13");
    setPresetId("california");
  }

  const bands = result
    ? [
        { label: "Straight time", hours: result.bands.straight, multiple: 1, pay: result.pay.straight },
        { label: "Time and a half", hours: result.bands.timeAndHalf, multiple: 1.5, pay: result.pay.timeAndHalf },
        { label: "Double time", hours: result.bands.doubleTime, multiple: 2, pay: result.pay.doubleTime },
      ]
    : [];

  return (
    <div className={styles.panel} data-calculator="overtime">
      <div className={styles.form}>
        <SelectField<RateType>
          id="ot-rate-type"
          label="Paid by the"
          value={rateType}
          onChange={setRateType}
          options={[
            { value: "day", label: "Day" },
            { value: "hour", label: "Hour" },
          ]}
        />
        <TextField
          id="ot-rate"
          field="rate"
          label={rateType === "day" ? "Day rate" : "Hourly rate"}
          value={rate}
          onChange={setRate}
          error={error}
          money
        />
        {rateType === "day" ? (
          <TextField
            id="ot-hours-covered"
            field="hoursCovered"
            label="Hours the day rate covers"
            value={hoursCovered}
            onChange={setHoursCovered}
            error={error}
            numeric
            hint="The hours the deal memo guarantees, usually 10 or 12."
          />
        ) : null}
        <TextField
          id="ot-hours-worked"
          field="hoursWorked"
          label="Hours worked"
          value={hoursWorked}
          onChange={setHoursWorked}
          error={error}
          numeric
          hint="Call to wrap, less any unpaid meal. 12.5 is twelve and a half hours."
        />
      </div>

      <div className={styles.ruleBlock}>
        <SelectField<OvertimePresetId>
          id="ot-rule"
          label="Overtime rule"
          value={presetId}
          onChange={setPresetId}
          options={presets.map((option) => ({ value: option.id, label: option.label }))}
          hint={<RuleNote summary={preset.summary} source={preset.source} />}
        />
        {preset.id === "custom" ? (
          <div className={styles.form}>
            <TextField
              id="ot-custom-time-and-half"
              field="timeAndHalfAfter"
              label="Time and a half after (hours)"
              value={customTimeAndHalf}
              onChange={setCustomTimeAndHalf}
              error={error}
              numeric
            />
            <TextField
              id="ot-custom-double"
              field="doubleTimeAfter"
              label="Double time after (hours)"
              value={customDouble}
              onChange={setCustomDouble}
              error={error}
              numeric
              optional
            />
          </div>
        ) : null}
      </div>

      <div className={styles.actions}>
        <button type="button" className={`${site.button} ${site.buttonSecondary} ${site.buttonSmall}`} onClick={fillExample}>
          Try the worked example
        </button>
      </div>

      <div className={styles.result} aria-live="polite">
        {result ? (
          <>
            <p className={styles.total}>
              <span className={styles.totalLabel}>The day pays</span>
              <span data-testid="calculator-total">{formatMoney(result.total)}</span>
            </p>
            <p className={styles.resultLine}>
              {rateType === "day"
                ? `The day rate works out to ${formatMoney(result.hourlyRate)} an hour: ${trimNumber(
                    parseAmount(hoursCovered),
                  )} hours that count as ${trimNumber(parseAmount(rate) / result.hourlyRate)} at straight time.`
                : `At ${formatMoney(result.hourlyRate)} an hour.`}
            </p>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <caption className={styles.caption}>The hours worked, band by band</caption>
                <thead>
                  <tr>
                    <th scope="col">Band</th>
                    <th scope="col" className={styles.num}>Hours</th>
                    <th scope="col" className={styles.num}>Rate</th>
                    <th scope="col" className={styles.num}>Pay</th>
                  </tr>
                </thead>
                <tbody>
                  {bands.map((band) => (
                    <tr key={band.label}>
                      <th scope="row">{band.label}</th>
                      <td className={styles.num}>{trimNumber(band.hours)}</td>
                      <td className={styles.num}>{formatMoney(result.hourlyRate * band.multiple)}</td>
                      <td className={styles.num}>{formatMoney(band.pay)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className={styles.notes}>
              {result.guaranteeApplied ? (
                <li>
                  The hours worked earn {formatMoney(result.earned)}, less than the day rate, so the day
                  pays the full day rate.
                </li>
              ) : null}
              {result.overDayRate > 0.005 ? (
                <li>That is {formatMoney(result.overDayRate)} over the day rate.</li>
              ) : null}
              {rateType === "day" ? (
                <li>
                  This treats the day rate as an hourly rate with the hours it covers guaranteed. A flat
                  day rate with no hourly rate in the deal memo is figured differently and, in
                  California, can owe more.
                </li>
              ) : null}
              <li>An estimate for planning, not payroll.</li>
            </ul>
          </>
        ) : error ? (
          <p className={styles.prompt}>Fix the field marked above to see the result.</p>
        ) : (
          <Prompt missing={missing} />
        )}
      </div>
    </div>
  );
}
