/**
 * State film incentives for commercials: the public pages at
 * /production-resources/film-incentives.
 *
 * Every state record comes from the state's own pages: its film office, its
 * statute, its administrative rule or its tax department. Each claim carries
 * the exact wording it rests on and the page that wording came from, and every
 * quote was matched against that page's live text by script before it shipped.
 *
 * Figures are stored as numbers and formatted by the builder. The unit test
 * checks that each figure appears in its own supporting quote, and that every
 * dollar or percent figure on a page outside the quotes appears in one of that
 * state's quotes. No figure on these pages stands without the state's wording
 * behind it.
 *
 * Left out on purpose: county and city programs, and worked "what it's worth"
 * examples. Each state defines the spending its rate applies to differently,
 * so a rate times a sample budget would look like a figure from the state
 * when it is not.
 */
import { RESOURCE_BASE_PATH } from "@/lib/growth-content";
import type {
  HandbookBlock,
  HandbookSection,
  HandbookSource,
} from "@/lib/production-handbook/types";
import { STATE_RECORDS } from "./states";

export const FILM_INCENTIVES_BASE_PATH = `${RESOURCE_BASE_PATH}/film-incentives`;

const UPDATED = "2026-12-03";

// ─── Types ─────────────────────────────────────────────────

/** Exact wording from an official page, and the page it is on. */
export interface Quote {
  /** Verbatim, under about 40 words. Never paraphrased. */
  text: string;
  /** One of the state's source urls. */
  url: string;
}

/** A claim in plain words, and the state's own wording behind it. */
export interface Sourced {
  /** Hand-written. Any dollar or percent figure must appear in a quote. */
  summary: string;
  quote: Quote;
}

/** A dollar amount: a minimum spend or a cap. */
export interface DollarFigure {
  label: string;
  dollars: number;
  /** For a minimum the state words as "more than", "greater than" or
   * "exceeds": spending exactly this amount does not qualify. */
  moreThan?: boolean;
  quote: Quote;
}

/** A percentage rate: the base rate, a tier or an uplift. */
export interface RateFigure {
  label: string;
  /** The rate, or the top of the range when the state gives one. */
  percent: number;
  /** The bottom of the range, for a rate the state gives as "1 - 2.5%". */
  from?: number;
  /** False for an uplift the state does not give commercials. */
  forCommercials: boolean;
  /** An addition on top of the base rate. Left out of the headline rate. */
  uplift?: boolean;
  /** For a rate the state gives as a ceiling: "up to 30%" or "a maximum of". */
  upTo?: boolean;
  quote: Quote;
}

/** A cap the state says it does not set. */
export interface NoCap extends Sourced {
  /** The table row, for example "Per-project cap". */
  label: string;
}

interface StateBase {
  slug: string;
  name: string;
  /** The program's official name. */
  program: string;
  /** The office that runs it, without a leading "the". */
  agency: string;
  searchIntents: string[];
  /** When the record was last checked against its sources, YYYY-MM-DD. */
  checked: string;
  /** Whether commercials qualify, in the state's words. */
  rule: Sourced;
  /** More of the state's wording: refunds, transfers, exclusions. */
  notes?: Sourced[];
  sources: HandbookSource[];
  /** Other state slugs, for "More states". */
  related: string[];
}

export interface QualifyingState extends StateBase {
  commercials: "qualify" | "qualify with conditions";
  /** For example "Cash grant" or "Refundable tax credit". No figures. */
  incentiveType: string;
  /** Minimum spends that apply to a commercial. Empty when the state sets none. */
  minimums: DollarFigure[];
  /** The test a state uses in place of a dollar minimum. */
  minimumTest?: Sourced;
  /** Whether several commercials can be combined toward the minimum. */
  aggregation?: Sourced;
  rates: RateFigure[];
  caps: DollarFigure[];
  /** A cap the state says it does not set. */
  noCap?: NoCap;
  /** Residency, in-state shooting and wage rules. */
  labor: Sourced;
  /** How and when to apply. */
  timing: Sourced;
  /** Funding, sunset or amendment. */
  status?: Sourced;
}

export interface ExcludedState extends StateBase {
  commercials: "excluded";
  /** What the program does cover. */
  covers: Sourced;
  status: Sourced;
}

export interface NoProgramState extends StateBase {
  commercials: "no statewide program";
  /** What the state does offer a production, if anything. */
  offers?: Sourced;
}

export type StateIncentive = QualifyingState | ExcludedState | NoProgramState;

export type CommercialsStatus = StateIncentive["commercials"];

export const COMMERCIALS_LABELS: Record<CommercialsStatus, string> = {
  qualify: "Qualify",
  "qualify with conditions": "Qualify, with conditions",
  excluded: "Excluded",
  "no statewide program": "No statewide program",
};

export const states: StateIncentive[] = STATE_RECORDS;

export function isQualifying(state: StateIncentive): state is QualifyingState {
  return state.commercials === "qualify" || state.commercials === "qualify with conditions";
}

// ─── Formatting ────────────────────────────────────────────

/** "$100,000", or "$1 million" and "$7.5 million" for round millions. */
export function formatDollars(dollars: number): string {
  if (dollars >= 1_000_000 && dollars % 100_000 === 0) {
    return `$${dollars / 1_000_000} million`;
  }
  return `$${dollars.toLocaleString("en-US")}`;
}

export function formatPercent(percent: number): string {
  return `${percent}%`;
}

/** "5%", "1% to 2.5%" for a range, or "up to 30%" for a ceiling. */
export function formatRate(rate: RateFigure): string {
  const figure =
    rate.from === undefined
      ? formatPercent(rate.percent)
      : `${formatPercent(rate.from)} to ${formatPercent(rate.percent)}`;
  return rate.upTo ? `up to ${figure}` : figure;
}

export function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(`${value}T00:00:00Z`),
  );
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** Lowercases the first letter, but leaves an acronym such as "GEP" alone. */
function lowerFirst(text: string): string {
  if (/^[A-Z]{2}/.test(text)) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** "$300,000", or "more than $300,000" for a minimum the spend must exceed. */
function minimumWords(figure: DollarFigure): string {
  return figure.moreThan ? `more than ${formatDollars(figure.dollars)}` : formatDollars(figure.dollars);
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function sentence(text: string): string {
  const trimmed = text.trim();
  return /[.?!]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

// ─── Shared blocks ─────────────────────────────────────────

export const NOT_TAX_ADVICE = {
  type: "note" as const,
  label: "Not tax advice",
  text: "This is a summary of the state's published rules for planning a budget, not tax or legal advice. Programs change with each legislative session, so confirm the terms with the film office before you budget around them.",
};

function sourceTitle(state: StateIncentive, url: string): string {
  const source = state.sources.find((candidate) => candidate.url === url);
  if (!source) throw new Error(`${state.slug}: quote url ${url} is not one of its sources`);
  return source.title;
}

function quoteText(state: StateIncentive, quote: Quote): string {
  return `“${quote.text}” ${sourceTitle(state, quote.url)}.`;
}

function quoteNote(state: StateIncentive, quote: Quote): HandbookBlock {
  return { type: "note", label: "In the state's words", text: quoteText(state, quote) };
}

function sourcedBlocks(state: StateIncentive, item: Sourced): HandbookBlock[] {
  return [{ type: "paragraph", text: sentence(item.summary) }, quoteNote(state, item.quote)];
}

// ─── Page model ────────────────────────────────────────────

export interface IncentiveFaq {
  question: string;
  answer: string;
}

export interface IncentivePage {
  slug: string;
  /** The breadcrumb and card label. */
  shortName: string;
  commercials: CommercialsStatus;
  /** Search result title, without the " | Production Engine" suffix. */
  metaTitle: string;
  description: string;
  /** The H1. */
  title: string;
  dek: string;
  searchIntents: string[];
  /** Last content review, YYYY-MM-DD. */
  updated: string;
  /** When the state's figures were last checked, YYYY-MM-DD. */
  checked: string;
  sections: HandbookSection[];
  faqs: IncentiveFaq[];
  sources: HandbookSource[];
  /** Shown after the opening section with a link to the estimator. */
  estimatorPrompt: string;
  related: string[];
}

const ESTIMATOR_PROMPT =
  "An incentive pays back part of what a shoot costs, so the budget comes first. See how the estimator prices a whole shoot: sample estimates from real briefs, each with three line-itemed versions of the budget, Minimum, Right and Premium.";

/** The states where commercials qualify, by name, for the excluded pages. */
function qualifyingNames(): string[] {
  return states.filter(isQualifying).map((state) => state.name);
}

function whereCommercialsQualify(state: StateIncentive): HandbookSection {
  return {
    id: "where-commercials-qualify",
    heading: "Where commercials do qualify",
    blocks: [
      {
        type: "paragraph",
        text: `Of the states on these pages, commercials qualify for the incentive in ${joinWords(qualifyingNames())}. Each state's page shows its commercial minimum, its rate and its caps, from the state's own pages.`,
      },
      {
        type: "paragraph",
        text:
          state.commercials === "excluded"
            ? `A shoot in ${state.name} can still be priced and planned the usual way, but the ${state.program} will not cover it.`
            : `A shoot in ${state.name} can still be priced and planned the usual way, with no state film incentive to apply for.`,
      },
    ],
  };
}

function notesBlocks(state: StateIncentive): HandbookBlock[] {
  return (state.notes ?? []).flatMap((note) => sourcedBlocks(state, note));
}

function pickDescription(options: string[]): string {
  return options.find((option) => option.length <= 165) ?? (options.at(-1) as string);
}

// ─── Qualifying states ─────────────────────────────────────

function commercialRates(state: QualifyingState): RateFigure[] {
  return state.rates.filter((rate) => rate.forCommercials);
}

/** The rates behind the headline figure: for commercials, before any uplift. */
function baseRates(state: QualifyingState): RateFigure[] {
  return commercialRates(state).filter((rate) => !rate.uplift);
}

function verdict(state: QualifyingState): string {
  return state.commercials === "qualify" ? "Yes." : "Yes, with conditions.";
}

/** One wording entry per distinct quote, naming every figure it backs. */
function figureWording(state: QualifyingState): HandbookBlock {
  const figures: Array<{ label: string; quote: Quote }> = [
    ...state.minimums,
    ...state.rates,
    ...state.caps,
  ];
  const byQuote = new Map<string, { labels: string[]; quote: Quote }>();
  for (const figure of figures) {
    const key = `${figure.quote.url}\n${figure.quote.text}`;
    const entry = byQuote.get(key) ?? { labels: [], quote: figure.quote };
    entry.labels.push(figure.label);
    byQuote.set(key, entry);
  }
  return {
    type: "definitions",
    items: [...byQuote.values()].map((entry) => ({
      term: joinWords(entry.labels),
      definition: quoteText(state, entry.quote),
    })),
  };
}

function numbersTable(state: QualifyingState): HandbookBlock {
  const minimums =
    state.minimums.length > 0
      ? state.minimums.map((figure) => [figure.label, capitalize(minimumWords(figure))])
      : [["Minimum spend", "No dollar minimum"]];
  return {
    type: "table",
    caption: `${state.program}, checked ${formatDate(state.checked)}`,
    columns: ["Item", "Figure"],
    rows: [
      ["Incentive", state.incentiveType],
      ["Run by", state.agency],
      ...minimums,
      ...state.rates.map((rate) => [
        rate.forCommercials ? rate.label : `${rate.label} (not for commercials)`,
        capitalize(formatRate(rate)),
      ]),
      ...state.caps.map((figure) => [figure.label, formatDollars(figure.dollars)]),
      ...(state.noCap ? [[state.noCap.label, "None"]] : []),
    ],
  };
}

function qualifyingSections(state: QualifyingState): HandbookSection[] {
  const qualify: HandbookBlock[] = [
    { type: "paragraph", text: `${verdict(state)} ${sentence(state.rule.summary)}` },
    quoteNote(state, state.rule.quote),
  ];
  if (state.aggregation) qualify.push(...sourcedBlocks(state, state.aggregation));

  const numbers: HandbookBlock[] = [
    {
      type: "paragraph",
      text: `These are the terms for the ${state.program}, from the state's own pages, as checked on ${formatDate(state.checked)}. The wording behind each figure follows the table.`,
    },
    numbersTable(state),
    figureWording(state),
  ];
  if (state.minimumTest) numbers.push(...sourcedBlocks(state, state.minimumTest));
  if (state.noCap) numbers.push(...sourcedBlocks(state, state.noCap));
  numbers.push(...notesBlocks(state));

  const sections: HandbookSection[] = [
    { id: "do-commercials-qualify", heading: `Do commercials qualify in ${state.name}?`, blocks: qualify },
    { id: "the-numbers", heading: `The numbers for a commercial in ${state.name}`, blocks: numbers },
    {
      id: "crew-and-residency",
      heading: `Crew and in-state rules in ${state.name}`,
      blocks: sourcedBlocks(state, state.labor),
    },
    { id: "when-to-apply", heading: "How and when to apply", blocks: sourcedBlocks(state, state.timing) },
  ];
  if (state.status) {
    sections.push({
      id: "program-status",
      heading: "Funding and program status",
      blocks: sourcedBlocks(state, state.status),
    });
  }
  sections[sections.length - 1].blocks.push(NOT_TAX_ADVICE);
  return sections;
}

/** Orders minimums from easiest to meet: by amount, then "at least" before "more than". */
function compareMinimums(a: DollarFigure, b: DollarFigure): number {
  return a.dollars - b.dollars || Number(Boolean(a.moreThan)) - Number(Boolean(b.moreThan));
}

function lowestMinimum(state: QualifyingState): DollarFigure | undefined {
  return [...state.minimums].sort(compareMinimums)[0];
}

function minimumCell(state: QualifyingState): string {
  const lowest = lowestMinimum(state);
  return lowest === undefined ? "No dollar minimum" : capitalize(minimumWords(lowest));
}

function minimumAnswer(state: QualifyingState): string {
  if (state.minimums.length === 0) {
    const test = state.minimumTest ? ` ${sentence(state.minimumTest.summary)}` : "";
    return `${state.name} sets no dollar minimum.${test}`;
  }
  const minimums = state.minimums.map((figure) => `${figure.label}: ${minimumWords(figure)}.`);
  const lead =
    minimums.length === 1
      ? minimums[0]
      : `${state.name} sets ${minimums.length === 2 ? "two" : minimums.length} minimums. ${minimums.join(" ")}`;
  return state.aggregation ? `${lead} ${sentence(state.aggregation.summary)}` : lead;
}

function rateAnswer(state: QualifyingState): string {
  const rates = commercialRates(state).map((rate) => `${lowerFirst(rate.label)}, ${formatRate(rate)}`);
  const excluded = state.rates.filter((rate) => !rate.forCommercials).map((rate) => lowerFirst(rate.label));
  const parts = [`It is a ${lowerFirst(state.incentiveType)}.`, `For a commercial: ${rates.join("; ")}.`];
  if (excluded.length > 0) {
    parts.push(`The ${joinWords(excluded)} ${excluded.length === 1 ? "does" : "do"} not apply to commercials.`);
  }
  return parts.join(" ");
}

function capAnswer(state: QualifyingState): string {
  const parts: string[] = [];
  if (state.caps.length > 0) {
    parts.push(`${state.caps.map((figure) => `${figure.label}: ${formatDollars(figure.dollars)}`).join("; ")}.`);
  }
  if (state.noCap) parts.push(sentence(state.noCap.summary));
  if (parts.length === 0) {
    parts.push(`This page lists no cap figure for ${state.name}. Confirm any cap with the film office before you budget.`);
  }
  return parts.join(" ");
}

function qualifyingFaqs(state: QualifyingState): IncentiveFaq[] {
  return [
    {
      question: `Do commercials qualify for the ${state.name} film incentive?`,
      answer: `${verdict(state)} ${sentence(state.rule.summary)}`,
    },
    {
      question: `What is the minimum spend for a commercial in ${state.name}?`,
      answer: minimumAnswer(state),
    },
    { question: `How much is the ${state.name} incentive for a commercial?`, answer: rateAnswer(state) },
    { question: "Is there a cap?", answer: capAnswer(state) },
    { question: "How and when do you apply?", answer: sentence(state.timing.summary) },
  ];
}

function rateRange(state: QualifyingState): string {
  const percents = baseRates(state).flatMap((rate) =>
    rate.from === undefined ? [rate.percent] : [rate.from, rate.percent],
  );
  const low = Math.min(...percents);
  const high = Math.max(...percents);
  const range = low === high ? formatPercent(low) : `${formatPercent(low)} to ${formatPercent(high)}`;
  return baseRates(state).every((rate) => rate.upTo) ? `up to ${range}` : range;
}

function qualifyingDescription(state: QualifyingState): string {
  const lowest = lowestMinimum(state);
  const minimum =
    lowest === undefined
      ? "no dollar minimum"
      : lowest.moreThan
        ? `spend over ${formatDollars(lowest.dollars)}`
        : `${formatDollars(lowest.dollars)} minimum`;
  const facts = `${minimum}, ${rateRange(state)} ${lowerFirst(state.incentiveType)}`;
  const answer = state.commercials === "qualify" ? "Yes" : "Yes, with conditions";
  return pickDescription([
    `Do commercials qualify for the ${state.name} film incentive? ${answer}: ${facts}. Caps, crew rules and how to apply, from the state's own pages.`,
    `Do commercials qualify for the ${state.name} film incentive? ${answer}: ${facts}. Caps and how to apply, from the state's pages.`,
    `${state.name} film incentive for commercials: ${facts}. Caps and how to apply, from the state's pages.`,
  ]);
}

function qualifyingDek(state: QualifyingState): string {
  return `${verdict(state)} ${sentence(state.rule.summary)} Here is the commercial minimum, the rate, the caps, the crew rules and how to apply, from the state's own pages, checked ${formatDate(state.checked)}.`;
}

// ─── Excluded and no-program states ────────────────────────

function excludedSections(state: ExcludedState): HandbookSection[] {
  return [
    {
      id: "do-commercials-qualify",
      heading: `Do commercials qualify in ${state.name}?`,
      blocks: [
        { type: "paragraph", text: `No. ${sentence(state.rule.summary)}` },
        quoteNote(state, state.rule.quote),
        ...notesBlocks(state),
      ],
    },
    {
      id: "what-it-covers",
      heading: `What the ${state.name} program covers`,
      blocks: sourcedBlocks(state, state.covers),
    },
    {
      id: "program-status",
      heading: "Funding and program status",
      blocks: [...sourcedBlocks(state, state.status), NOT_TAX_ADVICE],
    },
    whereCommercialsQualify(state),
  ];
}

function noProgramSections(state: NoProgramState): HandbookSection[] {
  const sections: HandbookSection[] = [
    {
      id: "is-there-a-program",
      heading: `Does ${state.name} have a film incentive for commercials?`,
      blocks: [
        { type: "paragraph", text: `No. ${sentence(state.rule.summary)}` },
        quoteNote(state, state.rule.quote),
        ...notesBlocks(state),
        NOT_TAX_ADVICE,
      ],
    },
  ];
  if (state.offers) {
    sections.push({
      id: "what-the-state-offers",
      heading: `What ${state.name} does offer a production`,
      blocks: sourcedBlocks(state, state.offers),
    });
  }
  sections.push(whereCommercialsQualify(state));
  return sections;
}

function notQualifyingFaqs(state: ExcludedState | NoProgramState): IncentiveFaq[] {
  const faqs: IncentiveFaq[] = [];
  if (state.commercials === "excluded") {
    faqs.push(
      {
        question: `Do commercials qualify for the ${state.name} film incentive?`,
        answer: `No. ${sentence(state.rule.summary)}`,
      },
      { question: `What does the ${state.name} program cover?`, answer: sentence(state.covers.summary) },
    );
  } else {
    faqs.push({
      question: `Does ${state.name} have a film incentive for commercials?`,
      answer: `No. ${sentence(state.rule.summary)}`,
    });
    if (state.offers) {
      faqs.push({ question: `What does ${state.name} offer a production?`, answer: sentence(state.offers.summary) });
    }
  }
  faqs.push(
    {
      question: "Which states' incentives cover commercials?",
      answer: `Of the states on these pages, commercials qualify in ${joinWords(qualifyingNames())}.`,
    },
    {
      question: "How current is this?",
      answer: `It was checked against the state's own pages on ${formatDate(state.checked)}. Programs change with each legislative session, so confirm with the film office before you budget.`,
    },
  );
  return faqs;
}

// ─── Page builder ──────────────────────────────────────────

function sectionsFor(state: StateIncentive): HandbookSection[] {
  if (isQualifying(state)) return qualifyingSections(state);
  return state.commercials === "excluded" ? excludedSections(state) : noProgramSections(state);
}

function faqsFor(state: StateIncentive): IncentiveFaq[] {
  return isQualifying(state) ? qualifyingFaqs(state) : notQualifyingFaqs(state);
}

function descriptionFor(state: StateIncentive): string {
  if (isQualifying(state)) return qualifyingDescription(state);
  if (state.commercials === "excluded") {
    return pickDescription([
      `Does the ${state.name} film incentive cover commercials? No. What the ${state.program} does cover, in the state's own words, and where commercials qualify.`,
      `Does the ${state.name} film incentive cover commercials? No. What the program does cover, in the state's own words, and where commercials qualify.`,
    ]);
  }
  return `Does ${state.name} have a film incentive for commercials? No statewide program, in the state's own words, and the states where commercials do qualify.`;
}

function dekFor(state: StateIncentive): string {
  if (isQualifying(state)) return qualifyingDek(state);
  return `No. ${sentence(state.rule.summary)} Here is the state's own wording, checked ${formatDate(state.checked)}, and the states where commercials do qualify.`;
}

function metaTitleFor(state: StateIncentive): string {
  const long = `${state.name} Film Incentive for Commercials`;
  return long.length <= 58 ? long : `${state.name} Film Incentive: Commercials`;
}

export function buildIncentivePage(state: StateIncentive): IncentivePage {
  return {
    slug: state.slug,
    shortName: state.name,
    commercials: state.commercials,
    metaTitle: metaTitleFor(state),
    description: descriptionFor(state),
    title: `${state.name} film incentive for commercials`,
    dek: dekFor(state),
    searchIntents: state.searchIntents,
    updated: UPDATED,
    checked: state.checked,
    sections: sectionsFor(state),
    faqs: faqsFor(state),
    sources: state.sources,
    estimatorPrompt: ESTIMATOR_PROMPT,
    related: state.related,
  };
}

export const incentivePages: IncentivePage[] = states.map(buildIncentivePage);

// ─── Hub ───────────────────────────────────────────────────

export interface IncentivesHub {
  metaTitle: string;
  description: string;
  title: string;
  dek: string;
  updated: string;
  sections: HandbookSection[];
  faqs: IncentiveFaq[];
  sources: HandbookSource[];
}

function hubRow(state: StateIncentive): string[] {
  if (!isQualifying(state)) {
    return [state.name, COMMERCIALS_LABELS[state.commercials], "None for commercials", "None", "None"];
  }
  return [
    state.name,
    COMMERCIALS_LABELS[state.commercials],
    state.incentiveType,
    minimumCell(state),
    capitalize(rateRange(state)),
  ];
}

function lowestMinimumAnswer(qualifying: QualifyingState[]): string | undefined {
  const withMinimum = qualifying.flatMap((state) => {
    const lowest = lowestMinimum(state);
    return lowest ? [{ name: state.name, lowest }] : [];
  });
  if (withMinimum.length === 0) return undefined;
  const floor = withMinimum.map((entry) => entry.lowest).sort(compareMinimums)[0];
  const atFloor = withMinimum.filter((entry) => compareMinimums(entry.lowest, floor) === 0).map((entry) => entry.name);
  const amount = minimumWords(floor);
  const parts = [
    atFloor.length === 1
      ? `Of the states on these pages, ${atFloor[0]}, at ${amount}.`
      : `Of the states on these pages, ${joinWords(atFloor)}, each at ${amount}.`,
  ];
  const justOver = floor.moreThan
    ? []
    : withMinimum
        .filter((entry) => entry.lowest.dollars === floor.dollars && entry.lowest.moreThan)
        .map((entry) => entry.name);
  if (justOver.length > 0) {
    parts.push(
      `${joinWords(justOver)} ${justOver.length === 1 ? "requires" : "require"} more than ${formatDollars(floor.dollars)}.`,
    );
  }
  const lead = parts.join(" ");
  const noDollar = qualifying.filter((state) => lowestMinimum(state) === undefined);
  if (noDollar.length === 0) return lead;
  if (noDollar.length === 1 && noDollar[0].minimumTest) {
    return `${lead} ${noDollar[0].name} sets no dollar minimum. ${sentence(noDollar[0].minimumTest.summary)}`;
  }
  return `${lead} ${joinWords(noDollar.map((state) => state.name))} set no dollar minimum.`;
}

function creditsApplyAnswer(qualifying: QualifyingState[], notQualifying: StateIncentive[]): string {
  const parts = [
    `In ${qualifying.length} of the ${states.length} states on these pages, yes, though the terms can differ from a film or series: a separate minimum for a commercial, or an uplift a commercial cannot get.`,
  ];
  const excluded = notQualifying.filter((state) => state.commercials === "excluded").map((state) => state.name);
  const noProgram = notQualifying
    .filter((state) => state.commercials === "no statewide program")
    .map((state) => state.name);
  if (excluded.length > 0) {
    const verb = excluded.length === 1 ? "leaves commercials out of its program" : "leave commercials out of their programs";
    parts.push(`${joinWords(excluded)} ${verb}.`);
  }
  if (noProgram.length > 0) {
    parts.push(`${joinWords(noProgram)} ${noProgram.length === 1 ? "has" : "have"} no statewide program.`);
  }
  parts.push("Each state's page has the exact wording.");
  return parts.join(" ");
}

function buildHub(): IncentivesHub {
  const qualifying = states.filter(isQualifying);
  const notQualifying = states.filter((state) => !isQualifying(state));
  const lowestAnswer = lowestMinimumAnswer(qualifying);
  const lastChecked = states.map((state) => state.checked).sort().at(-1) ?? UPDATED;
  return {
    metaTitle: "State Film Incentives for Commercials",
    description: `Which state film incentives cover TV commercials: ${states.length} states compared on minimum spend, rate, caps and crew rules, from each state's own pages.`,
    title: "State film incentives for commercials",
    dek: `Whether each state's film incentive covers a commercial, and on what terms: the commercial minimum, the rate, the caps and the crew rules, quoted from ${states.length} states' own film office, statute and tax pages and checked ${formatDate(lastChecked)}.`,
    updated: UPDATED,
    sections: [
      {
        id: "commercials-by-state",
        heading: "Commercials by state",
        blocks: [
          {
            type: "paragraph",
            text: "The minimum is the smallest spend the state names for a commercial, and \"more than\" means the spend has to go over that figure. The rate is what the state pays or credits on the spending it counts, before any uplift, and a rate the state does not give commercials is left out. Each state's page quotes the wording behind every figure.",
          },
          {
            type: "table",
            caption: "State film incentives and commercials",
            columns: ["State", "Commercials", "Incentive", "Lowest commercial minimum", "Rate for commercials"],
            rows: states.map(hubRow),
          },
        ],
      },
      {
        id: "how-to-read",
        heading: "How to read these figures",
        blocks: [
          {
            type: "paragraph",
            text: "A rate is not a discount on the whole budget. Each state decides which spending counts, such as money spent in the state or wages paid to crew who live there, and the rate applies to that alone.",
          },
          {
            type: "paragraph",
            text: "Some states set a separate minimum for a commercial, and some let a company count several commercials together toward it. An uplift a state offers films may not reach a commercial: Georgia gives a commercial its base credit but not its GEP uplift.",
          },
          {
            type: "paragraph",
            text: "Timing rules differ. Texas will not take an application once principal photography has started, while New York takes applications after the commercial is finished. Some programs, such as Ohio's and Oklahoma's, also have a yearly total, so check the state's page before the shoot.",
          },
          NOT_TAX_ADVICE,
        ],
      },
      ...(notQualifying.length > 0
        ? [
            {
              id: "where-commercials-do-not-qualify",
              heading: "Where commercials do not qualify",
              blocks: notQualifying.map(
                (state): HandbookBlock => ({
                  type: "paragraph",
                  text: `${state.name}: ${lowerFirst(COMMERCIALS_LABELS[state.commercials])}. ${sentence(state.rule.summary)}`,
                }),
              ),
            },
          ]
        : []),
    ],
    faqs: [
      {
        question: "Which states have a film incentive for commercials?",
        answer: `Of the ${states.length} states on these pages, commercials qualify in ${joinWords(qualifying.map((state) => state.name))}.`,
      },
      {
        question: "Do film tax credits apply to commercials?",
        answer: creditsApplyAnswer(qualifying, notQualifying),
      },
      ...(lowestAnswer
        ? [{ question: "Which state has the lowest minimum spend for a commercial?", answer: lowestAnswer }]
        : []),
      {
        question: "How current are these figures?",
        answer: `Each state's page shows the date its figures were checked against the state's own pages, most recently ${formatDate(lastChecked)}. Programs change with each legislative session, so confirm with the film office before you budget.`,
      },
    ],
    sources: states.map((state) => state.sources[0]).filter(Boolean),
  };
}

export const incentivesHub: IncentivesHub = buildHub();

// ─── Paths ─────────────────────────────────────────────────

export function getIncentivePage(slug: string): IncentivePage | undefined {
  return incentivePages.find((page) => page.slug === slug);
}

export function incentivePath(slug: string): string {
  return `${FILM_INCENTIVES_BASE_PATH}/${slug}`;
}

export function incentiveCanonical(slug: string): string {
  return `https://production-engine.com${incentivePath(slug)}`;
}

/** The latest review date across the incentive pages, for the hub and the sitemap. */
export function incentivesLastUpdated(): string {
  return [incentivesHub.updated, ...incentivePages.map((page) => page.updated)].sort().at(-1) as string;
}
