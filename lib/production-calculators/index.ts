/**
 * Free crew calculators: the public pages at /production-resources/calculators.
 *
 * Readers type every rate and penalty amount. The pages carry no rates of
 * their own, from the knowledge base or anywhere else. The only presets are
 * rules a public, official page states, and each one cites that page with the
 * date it carries and the date it was last checked.
 *
 * The explanatory sections reuse the handbook's section and source shapes, so
 * the same renderer and the same copy rules apply. The sitemap, IndexNow, the
 * field guides hub and the content test all read this one registry.
 */
import { RESOURCE_BASE_PATH } from "@/lib/growth-content";
import type { HandbookSection, HandbookSource } from "@/lib/production-handbook/types";
import { CALIFORNIA_DAILY_OVERTIME, NO_DAILY_OVERTIME, type OvertimeRule } from "./math";

export const CALCULATORS_BASE_PATH = `${RESOURCE_BASE_PATH}/calculators`;

export type CalculatorKind = "overtime" | "meal" | "crew";

export interface CalculatorFaq {
  question: string;
  answer: string;
}

export interface CalculatorPage {
  slug: string;
  kind: CalculatorKind;
  /** The breadcrumb and card label. */
  shortName: string;
  /** Search result title, without the " | Production Engine" suffix. */
  metaTitle: string;
  description: string;
  /** The H1. */
  title: string;
  dek: string;
  searchIntents: string[];
  /** Last content review, YYYY-MM-DD. */
  updated: string;
  /** How the rules work, a worked example and what the page leaves out. */
  sections: HandbookSection[];
  faqs: CalculatorFaq[];
  /** The public pages behind every rule and figure on the page. */
  sources: HandbookSource[];
  /** Shown beside the calculator with a link to the estimator. */
  estimatorPrompt: string;
}

const UPDATED = "2026-12-03";
const CHECKED = "2026-12-03";

// ─── Sources ───────────────────────────────────────────────

export const WAGE_ORDER_12: HandbookSource = {
  title: "Wage Order 12-2001, Motion Picture Industry",
  publisher: "California Industrial Welfare Commission, Department of Industrial Relations",
  url: "https://www.dir.ca.gov/iwc/IWCArticle12.pdf",
  dated: "Effective January 1, 2002, as amended; form revised November 2025",
  checked: CHECKED,
};

const DLSE_OVERTIME: HandbookSource = {
  title: "Overtime",
  publisher: "California Labor Commissioner's Office",
  url: "https://www.dir.ca.gov/dlse/FAQ_overtime.htm",
  dated: "Web page, no date shown",
  checked: CHECKED,
};

const DLSE_MEALS: HandbookSource = {
  title: "Meal periods",
  publisher: "California Labor Commissioner's Office",
  url: "https://www.dir.ca.gov/dlse/FAQ_MealPeriods.htm",
  dated: "Revised July 11, 2012",
  checked: CHECKED,
};

const DOL_OVERTIME: HandbookSource = {
  title: "Overtime Pay",
  publisher: "U.S. Department of Labor, Wage and Hour Division",
  url: "https://www.dol.gov/agencies/whd/overtime",
  dated: "Web page, no date shown",
  checked: CHECKED,
};

export const DOL_FACT_SHEET_23: HandbookSource = {
  title: "Fact Sheet #23: Overtime Pay Requirements of the FLSA",
  publisher: "U.S. Department of Labor, Wage and Hour Division",
  url: "https://www.dol.gov/agencies/whd/fact-sheets/23-flsa-overtime-pay",
  dated: "Revised October 2019",
  checked: CHECKED,
};

const CFR_DAY_RATES: HandbookSource = {
  title: "29 CFR 778.112, Day rates and job rates",
  publisher: "Electronic Code of Federal Regulations, US Department of Labor rule",
  url: "https://www.ecfr.gov/current/title-29/section-778.112",
  dated: "Last amended December 1, 2016",
  checked: CHECKED,
};

const DLSE_MANUAL: HandbookSource = {
  title: "The 2002 Update of the DLSE Enforcement Policies and Interpretations Manual (Revised)",
  publisher: "California Labor Commissioner's Office",
  url: "https://www.dir.ca.gov/dlse/DLSEManual/dlse_enfcmanual.pdf",
  dated: "August 2019",
  checked: CHECKED,
};

const DGA_COMMERCIAL: HandbookSource = {
  title: "Commercial Agreement Minimum Salary Schedule",
  publisher: "Directors Guild of America",
  url: "https://edge.sitecorecloud.io/directorsguf4d4-dga2c79-dgaprod1615-f6e3/media/Files/Contracts/Commercial/DGACommercialRates2026_251111.pdf",
  dated: "Effective December 1, 2025 to November 30, 2026",
  checked: CHECKED,
};

const SSA_2026: HandbookSource = {
  title: "Cost-of-Living Increase and Other Determinations for 2026",
  publisher: "Social Security Administration, in the Federal Register",
  url: "https://www.govinfo.gov/content/pkg/FR-2025-11-03/pdf/2025-19763.pdf",
  dated: "November 3, 2025",
  checked: CHECKED,
};

const IRS_751: HandbookSource = {
  title: "Topic no. 751, Social Security and Medicare withholding rates",
  publisher: "Internal Revenue Service",
  url: "https://www.irs.gov/taxtopics/tc751",
  dated: "Page last reviewed or updated November 9, 2026",
  checked: CHECKED,
};

const IRS_759: HandbookSource = {
  title: "Topic no. 759, Form 940, Employers Annual Federal Unemployment (FUTA) Tax Return: filing and deposit requirements",
  publisher: "Internal Revenue Service",
  url: "https://www.irs.gov/taxtopics/tc759",
  dated: "Page last reviewed or updated November 9, 2026",
  checked: CHECKED,
};

// ─── Rule presets ──────────────────────────────────────────

export type OvertimePresetId = "california" | "none" | "custom";

export interface OvertimePreset {
  id: OvertimePresetId;
  label: string;
  /** Null for the reader's own rule, which comes from the form. */
  rule: OvertimeRule | null;
  /** Shown under the rule picker. */
  summary: string;
  source?: HandbookSource;
}

/** Exact wording the page shows when a reader picks no daily overtime. */
export const NO_DAILY_OVERTIME_NOTE =
  "No daily overtime under this rule. Federal law counts overtime by the week, after 40 hours, which this calculator doesn't add up.";

export const OVERTIME_PRESETS: OvertimePreset[] = [
  {
    id: "california",
    label: "California daily overtime (Wage Order 12)",
    rule: CALIFORNIA_DAILY_OVERTIME,
    summary:
      "Time and a half after 8 hours and double time after 12 hours in a workday, from section 3(A) of Wage Order 12, which covers the motion picture industry.",
    source: WAGE_ORDER_12,
  },
  {
    id: "none",
    label: "No daily overtime",
    rule: NO_DAILY_OVERTIME,
    summary: NO_DAILY_OVERTIME_NOTE,
    source: DOL_FACT_SHEET_23,
  },
  {
    id: "custom",
    label: "Your own rule",
    rule: null,
    summary: "Enter the hours from your union agreement or deal memo. Leave double time blank if the rule has none.",
  },
];

export type MealRuleId = "contract" | "california";

export interface MealRuleOption {
  id: MealRuleId;
  label: string;
  summary: string;
  source?: HandbookSource;
}

export const MEAL_RULE_OPTIONS: MealRuleOption[] = [
  {
    id: "contract",
    label: "Your contract's penalty schedule",
    summary:
      "Enter the amounts from your union agreement or deal memo. The calculator counts each half hour late, or part of one, as a full half hour, so check that your agreement counts the same way.",
  },
  {
    id: "california",
    label: "California meal premium (Wage Order 12)",
    summary:
      "One additional hour of pay at the regular rate for each workday a meal period is not provided, from section 11(C) of Wage Order 12. One premium per workday.",
    source: WAGE_ORDER_12,
  },
];

// ─── Pages ─────────────────────────────────────────────────

/** The not-payroll line every calculator and crew rate page carries. */
export const NOT_PAYROLL = {
  type: "note" as const,
  label: "Not payroll",
  text: "This is an estimate for planning a budget or checking a timecard, not payroll or legal advice. The union agreement, the deal memo or your payroll company sets the real numbers.",
};

export const calculatorPages: CalculatorPage[] = [
  {
    slug: "film-crew-overtime-calculator",
    kind: "overtime",
    shortName: "Overtime calculator",
    metaTitle: "Film Crew Overtime Calculator: Day Rate to Hourly",
    description:
      "Turn a crew day rate into an hourly rate and see straight time, time and a half and double time for any day. Includes a sourced California daily overtime preset.",
    title: "Film crew overtime calculator",
    dek: "Enter a day rate and the hours it guarantees, or an hourly rate, then the hours worked. The calculator splits the day into straight time, time and a half and double time, and shows what the day pays.",
    searchIntents: [
      "film crew overtime calculator",
      "day rate overtime calculator",
      "day rate to hourly rate calculator",
      "10 hour day rate overtime",
      "12 hour day rate calculator",
      "time and a half and double time calculator",
    ],
    updated: UPDATED,
    sections: [
      {
        id: "day-rate-to-hourly",
        heading: "How does a day rate turn into an hourly rate?",
        blocks: [
          {
            type: "paragraph",
            text: "A crew deal memo often states a day rate for a set number of hours, usually 10 or 12, with the overtime inside those hours built in. When the memo names the hourly rate and guarantees those hours, the hourly rate is the day rate divided by the hours it covers, counting each overtime hour at its premium.",
          },
          {
            type: "paragraph",
            text: "Under California's daily bands, a 10-hour day is 8 straight hours plus 2 at time and a half, so the day rate divides by 8 + (2 × 1.5) = 11. A 12-hour day divides by 8 + (4 × 1.5) = 14. An 8-hour day has no overtime in it and divides by 8. The Directors Guild's commercial minimum salary schedule for December 2025 through November 2026, which covers directors, unit production managers and assistant directors, writes its rates this way: the hourly rate is 1/14 of the daily rate, with time and a half for the 9th through 12th hours. When this page was checked, it was still the commercial rate card the guild's rate page linked, so check with the DGA for any newer card.",
          },
          {
            type: "note",
            label: "A flat day rate is different",
            text: "This calculator works the way that guaranteed-hours deal does. A flat day rate paid without regard to the hours worked is figured differently. Federal rules find its regular rate by dividing the week's day-rate pay by the hours actually worked (29 CFR 778.112). California's Labor Commissioner, in its enforcement manual, ordinarily counts no more than 8 hours a day when computing a regular rate, so a flat California day rate can owe more overtime than this calculator shows. Write the hourly rate and the guaranteed hours into the deal memo, and check with your payroll company.",
          },
        ],
      },
      {
        id: "when-overtime-starts",
        heading: "When does overtime start?",
        blocks: [
          {
            type: "paragraph",
            text: "In California, Wage Order 12 covers the motion picture industry. Its section 3(A) pays time and a half for hours over 8 and up to 12 in a workday, and double time after 12. On the seventh consecutive day of work in a workweek, the first 8 hours are at time and a half and every hour after 8 is at double time. Overtime pay is not compounded.",
          },
          {
            type: "paragraph",
            text: "Federal law counts overtime by the workweek, not the day. The Fair Labor Standards Act pays time and a half after 40 hours in a workweek. Other states set their own rules, so check with the labor department of the state where you shoot.",
          },
          {
            type: "note",
            label: "Union crews",
            text: "Section 3 of Wage Order 12, which holds its overtime rules, mostly does not apply to employees covered by a valid collective bargaining agreement that expressly sets their wages, hours and working conditions, pays premium rates for all overtime hours, and pays a regular hourly rate at least 30 percent above the state minimum wage. Union crews follow their agreement. Pick \"Your own rule\" and enter its hours.",
          },
        ],
      },
      {
        id: "worked-example",
        heading: "A worked example",
        blocks: [
          {
            type: "paragraph",
            text: "These figures are an example, not a rate. A crew member's deal memo books $660 for a guaranteed 10-hour day under California's daily bands, so the hourly rate is $660 ÷ 11 = $60. The day runs 13 hours.",
          },
          {
            type: "table",
            caption: "A $660 day rate for 10 hours, worked for 13 hours",
            columns: ["Band", "Hours", "Rate", "Pay"],
            rows: [
              ["Straight time", "8", "$60.00", "$480.00"],
              ["Time and a half", "4", "$90.00", "$360.00"],
              ["Double time", "1", "$120.00", "$120.00"],
            ],
          },
          {
            type: "paragraph",
            text: "The day pays $960, which is $300 over the day rate. Most deal memos treat the day rate as the least the day pays, so if the same crew member wraps after 7 hours the day still pays $660. The calculator works the same way.",
          },
        ],
      },
      {
        id: "what-it-leaves-out",
        heading: "What the calculator leaves out",
        blocks: [
          {
            type: "list",
            items: [
              "Weekly overtime after 40 hours and California's seventh-day rule. Add those up across the week yourself.",
              "Meal penalties, which the meal penalty calculator works out.",
              "Turnaround, night premiums, holidays and travel time, which come from your agreement or deal memo.",
              "Payroll taxes and benefits, which the crew cost calculator adds as a fringe percentage.",
            ],
          },
          NOT_PAYROLL,
        ],
      },
    ],
    faqs: [
      {
        question: "How do I convert a day rate to an hourly rate?",
        answer:
          "When the deal memo names an hourly rate and guarantees the hours, divide the day rate by those hours, counting each overtime hour at its premium. Under California's daily bands, a 10-hour day rate divides by 11 and a 12-hour day rate by 14. A flat day rate with no hourly rate written down is figured differently, and in California it can owe more overtime.",
      },
      {
        question: "When does double time start for film crews in California?",
        answer:
          "After 12 hours in a workday under section 3(A) of Wage Order 12, and after 8 hours on the seventh consecutive day of work in a workweek. A qualifying union agreement can set its own overtime rules for the crew it covers.",
      },
      {
        question: "Does federal law require daily overtime?",
        answer:
          "No. The Fair Labor Standards Act counts overtime by the workweek: time and a half after 40 hours. Daily overtime comes from state law, such as California's, or from a union agreement or deal memo.",
      },
      {
        question: "Does a short day still pay the full day rate?",
        answer:
          "In most deal memos, yes. The day rate is the least the day pays, so a crew member who wraps early still gets it. This calculator pays the day rate on a short day. Your own deal memo decides.",
      },
      {
        question: "Is this calculator payroll?",
        answer:
          "No. It is an estimate for planning a budget or checking a timecard. A payroll company applies the union agreement, the deal memo, tax withholding and state rules that this page does not.",
      },
    ],
    sources: [
      WAGE_ORDER_12,
      DLSE_OVERTIME,
      DLSE_MANUAL,
      DOL_OVERTIME,
      DOL_FACT_SHEET_23,
      CFR_DAY_RATES,
      DGA_COMMERCIAL,
    ],
    estimatorPrompt:
      "Overtime is one line of a budget. See how the estimator prices a whole shoot: sample estimates from real briefs, each with three line-itemed versions of the budget, Minimum, Right and Premium.",
  },
  {
    slug: "meal-penalty-calculator",
    kind: "meal",
    shortName: "Meal penalty calculator",
    metaTitle: "Meal Penalty Calculator for Film and Video Crews",
    description:
      "Enter call, meal and wrap times to see when each meal was due and how late it ran, then apply your contract's penalty amounts or California's one-hour premium.",
    title: "Meal penalty calculator",
    dek: "Enter the call time, each meal break and the wrap time. The calculator shows when each meal was due, how many half hours it ran late and what that costs under the rule you pick: your contract's penalty amounts or California's one-hour meal premium.",
    searchIntents: [
      "meal penalty calculator",
      "film meal penalty calculator",
      "meal penalty film crew",
      "how are meal penalties calculated",
      "california meal break penalty film",
    ],
    updated: UPDATED,
    sections: [
      {
        id: "how-meal-penalties-work",
        heading: "How are meal penalties counted?",
        blocks: [
          {
            type: "paragraph",
            text: "A meal is due a set time after call, usually six hours. The next meal is due six hours after the previous one ends, not after it starts. When a meal starts late, the delay is counted in half hours, and part of a half hour counts as a whole one: 1 to 30 minutes late is one half hour, 31 to 60 minutes is two.",
          },
          {
            type: "paragraph",
            text: "Union agreements set the penalty for each half hour, and it usually grows the longer the crew goes without a meal. The amounts differ by union and by agreement, and they change when an agreement is renegotiated. We did not find a current crew schedule we could verify on an official public page, so the calculator leaves the amounts for you to enter from your agreement or deal memo.",
          },
        ],
      },
      {
        id: "california-meal-periods",
        heading: "What does California require?",
        blocks: [
          {
            type: "paragraph",
            text: "Section 11 of Wage Order 12, which covers the motion picture industry, says no employer may employ a person for a work period of more than six hours without a meal period of at least 30 minutes and no more than one hour. The next meal period is due no later than six hours after the previous one ends.",
          },
          {
            type: "paragraph",
            text: "When a meal period is not provided, section 11(C) has the employer pay one additional hour of pay at the employee's regular rate for each workday. That is one premium per workday, however many meals ran late. The Labor Commissioner's office adds that this extra hour is not counted as hours worked when figuring overtime.",
          },
          {
            type: "note",
            label: "Short breaks",
            text: "A break shorter than 30 minutes is not a meal period under the wage order. The calculator flags it and keeps the meal clock running through it.",
          },
        ],
      },
      {
        id: "worked-example",
        heading: "A worked example",
        blocks: [
          {
            type: "paragraph",
            text: "Crew call is 7:00 AM, so the first meal is due at 1:00 PM. Lunch starts at 1:45 PM, 45 minutes late, which is two half hours. Lunch ends at 2:15 PM, so the second meal is due at 8:15 PM. The crew wraps at 9:00 PM without a second meal: another 45 minutes, or two more half hours.",
          },
          {
            type: "paragraph",
            text: "Take a made-up schedule of $10 for the first half hour, $15 for the second and $20 for each one after. Each late meal costs $25 a person, so the day costs $50 a person. Under California's premium the same day costs one hour at each person's regular rate, once.",
          },
        ],
      },
      {
        id: "what-it-leaves-out",
        heading: "What the calculator leaves out",
        blocks: [
          {
            type: "list",
            items: [
              "Grace periods, non-deductible breakfasts and walking meals that some agreements allow. Enter the meal times the way your agreement counts them.",
              "Different penalty schedules for different crafts on the same day. Run the calculator once for each schedule.",
              "Overtime, turnaround and night premiums. The overtime calculator covers overtime.",
            ],
          },
          NOT_PAYROLL,
        ],
      },
    ],
    faqs: [
      {
        question: "How are meal penalties calculated?",
        answer:
          "Count how late each meal started from the time it was due, round up to whole half hours, then apply the penalty for each half hour from your agreement. Multiply by the number of people who were held.",
      },
      {
        question: "When is the second meal due?",
        answer:
          "Usually six hours after the first meal ends, not six hours after it starts. California's Wage Order 12 puts it no later than six hours after the end of the previous meal period.",
      },
      {
        question: "How much is a meal penalty?",
        answer:
          "It depends on the union agreement or the deal memo, and the amount often rises with each half hour. This calculator has no amounts built in. Enter the ones from your agreement.",
      },
      {
        question: "Does a 20-minute lunch count as a meal?",
        answer:
          "Not under California's Wage Order 12, which sets a meal period of at least 30 minutes. The calculator flags a shorter break and keeps the meal clock running through it.",
      },
      {
        question: "How many California meal premiums can one day owe?",
        answer:
          "One per workday. Wage Order 12 pays one additional hour at the regular rate for each workday a meal period is not provided, however many meals ran late that day.",
      },
    ],
    sources: [WAGE_ORDER_12, DLSE_MEALS],
    estimatorPrompt:
      "Meal penalties are one line of a budget. See how the estimator prices a whole shoot: sample estimates from real briefs, each with three line-itemed versions of the budget, Minimum, Right and Premium.",
  },
  {
    slug: "crew-cost-calculator",
    kind: "crew",
    shortName: "Crew cost calculator",
    metaTitle: "Crew Cost Calculator for Video Production Budgets",
    description:
      "List positions, head counts, day rates and days to total a crew budget, then add a payroll fringe percentage. Free, no sign-up, and nothing leaves your browser.",
    title: "Crew cost calculator",
    dek: "List each position with its head count, day rate and days, then add a fringe percentage for payroll taxes and benefits. The calculator totals the person-days, labor, fringe and crew budget. Enter your own rates; the page has none built in.",
    searchIntents: [
      "crew cost calculator",
      "film crew budget calculator",
      "video production crew cost",
      "crew labor cost calculator",
      "how much does a film crew cost per day",
    ],
    updated: UPDATED,
    sections: [
      {
        id: "how-crew-cost-adds-up",
        heading: "How does a crew budget add up?",
        blocks: [
          {
            type: "paragraph",
            text: "Each line is people × day rate × days. Add the lines for the labor total, then add fringe on top of it.",
          },
          {
            type: "paragraph",
            text: "Budget the days each person actually works on the job, including scouts, prep, travel and wrap days, not just the shoot days. A key grip who preps for a day before a two-day shoot is three days, and a prep day is often at a different rate, so give it its own line.",
          },
        ],
      },
      {
        id: "what-is-fringe",
        heading: "What is fringe?",
        blocks: [
          {
            type: "paragraph",
            text: "Fringe is the cost of employing crew on top of their pay: the employer's payroll taxes, workers' compensation insurance and, for union crew, the pension and health contributions their agreement requires. Budgets usually carry it as a percentage of labor.",
          },
          {
            type: "table",
            caption: "Federal employer payroll taxes for 2026",
            columns: ["Tax", "Employer rate", "On wages up to"],
            rows: [
              ["Social Security", "6.2%", "$184,500 a year"],
              ["Medicare", "1.45%", "No limit"],
              ["Federal unemployment (FUTA)", "6.0%, less a credit of up to 5.4% for state unemployment tax (smaller in a credit reduction state)", "$7,000 a year"],
            ],
          },
          {
            type: "paragraph",
            text: "State unemployment tax, workers' compensation, any payroll company fee and union pension and health contributions come on top, and they change by state, by craft and by agreement. Ask your payroll company for the fringe rate it charges for the job, and enter that.",
          },
        ],
      },
      {
        id: "worked-example",
        heading: "A worked example",
        blocks: [
          {
            type: "table",
            caption: "A two-day shoot with made-up rates",
            columns: ["Position", "People", "Day rate", "Days", "Subtotal"],
            rows: [
              ["Gaffer", "1", "$700", "2", "$1,400"],
              ["Grip", "2", "$500", "2", "$2,000"],
            ],
          },
          {
            type: "paragraph",
            text: "Labor is $3,400 across 6 person-days. At a made-up 20% fringe, fringe is $680 and the crew budget is $4,080.",
          },
        ],
      },
      {
        id: "what-it-leaves-out",
        heading: "What the calculator leaves out",
        blocks: [
          {
            type: "list",
            items: [
              "Overtime and meal penalties. Work them out with the overtime and meal penalty calculators and add them as their own lines.",
              "Kit and box rentals, mileage and per diems, which are usually paid as rentals or reimbursements, not wages.",
              "Production company markup on labor.",
            ],
          },
          NOT_PAYROLL,
        ],
      },
    ],
    faqs: [
      {
        question: "How do I calculate crew cost for a shoot?",
        answer:
          "For each position, multiply the number of people by the day rate and by the number of days. Add the lines, then add fringe as a percentage of that labor total.",
      },
      {
        question: "What fringe percentage should I use?",
        answer:
          "The one your payroll company quotes for the job. It covers the employer's payroll taxes and workers' compensation, plus pension and health for union crew, so it changes by state, craft and agreement. The federal part alone in 2026 is 6.2% for Social Security on wages up to $184,500 and 1.45% for Medicare, plus federal unemployment tax on the first $7,000.",
      },
      {
        question: "Does fringe apply to kit rentals?",
        answer:
          "Usually not. Kit and box rentals are paid as rentals, not wages, so payroll taxes do not apply to them. Keep them on their own line without fringe.",
      },
      {
        question: "Should prep and wrap days be in the crew budget?",
        answer:
          "Yes. Count every day each person works on the job, including scouts, prep, travel and wrap days, often at a different rate than a shoot day. Give each its own line.",
      },
      {
        question: "Does this calculator include overtime?",
        answer:
          "No. Each line is a flat day rate times days. Use the overtime calculator to price a long day, then enter that as the line's day rate or add the overtime as its own line.",
      },
    ],
    sources: [SSA_2026, IRS_751, IRS_759],
    estimatorPrompt:
      "Crew is one part of a budget. See how the estimator prices a whole shoot: sample estimates from real briefs, each with three line-itemed versions of the budget, Minimum, Right and Premium.",
  },
];

export function getCalculatorPage(slug: string): CalculatorPage | undefined {
  return calculatorPages.find((page) => page.slug === slug);
}

export function calculatorPath(slug: string): string {
  return `${CALCULATORS_BASE_PATH}/${slug}`;
}

export function calculatorCanonical(slug: string): string {
  return `https://production-engine.com${calculatorPath(slug)}`;
}

/** The latest review date across the calculators, for the hub and the sitemap. */
export function calculatorsLastUpdated(): string {
  return calculatorPages
    .map((page) => page.updated)
    .sort()
    .at(-1) as string;
}
