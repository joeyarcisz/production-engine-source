/**
 * The state records behind /production-resources/film-incentives. Each quote
 * is verbatim from the url it names, and was matched against that page's live
 * text before it shipped. See index.ts for how the pages use them.
 *
 * Summaries are plain words. A dollar or percent figure in a summary or label
 * must also appear in one of the state's quotes; the unit test enforces it.
 */
import type { HandbookSource } from "@/lib/production-handbook/types";
import type { StateIncentive } from "./index";

const CHECKED = "2026-12-03";

function source(title: string, publisher: string, url: string, dated: string): HandbookSource {
  return { title, publisher, url, dated, checked: CHECKED };
}

const NO_DATE_PAGE = "No date shown on the page";
const NO_DATE_DOC = "No date shown on the document";

// ─── California ────────────────────────────────────────────

const CA_GUIDELINES = "https://cdn.film.ca.gov/wp-content/uploads/2025/08/4.0-Program-Guidelines-1.pdf";
const CA_FAQ = "https://cdn.film.ca.gov/wp-content/uploads/2020/10/FAQs4.0.pdf";

const california: StateIncentive = {
  slug: "california",
  name: "California",
  commercials: "excluded",
  program: "California Film and Television Tax Credit Program 4.0",
  agency: "California Film Commission",
  searchIntents: [
    "california film tax credit commercials",
    "does the california film incentive cover commercials",
    "california program 4.0 commercial advertising",
  ],
  checked: CHECKED,
  rule: {
    summary:
      "California's Program 4.0 guidelines list commercial advertising among the productions that cannot apply for the tax credit",
    quote: {
      text: "The following productions are ineligible to apply to the tax credit program: ... Commercial advertising",
      url: CA_GUIDELINES,
    },
  },
  notes: [
    {
      summary:
        "The film commission's own FAQ answers the question directly: it does not currently offer incentives for commercial productions",
      quote: { text: "No, we do not currently offer incentives for commercial productions.", url: CA_FAQ },
    },
  ],
  covers: {
    summary:
      "The program covers television series, pilots, limited series, and independent and non-independent feature films",
    quote: {
      text: "A qualified motion picture (television series, pilot, limited series, independent, and non-independent feature films) must meet one of the conditions below in order to be an eligible applicant.",
      url: CA_GUIDELINES,
    },
  },
  status: {
    summary:
      "Program 4.0 began on July 1, 2025, runs through fiscal year 2029-2030 and allocates $750 million of tax credits each fiscal year",
    quote: {
      text: "The five-year program began on July 1, 2025, and will continue through fiscal year 2029-2030. ... The program allocates $750 million of tax credits each fiscal year.",
      url: CA_GUIDELINES,
    },
  },
  sources: [
    source(
      "Film and Television Tax Credit Program 4.0: Program Guidelines",
      "California Film Commission",
      CA_GUIDELINES,
      "January 1, 2026",
    ),
    source(
      "Film and Television Tax Credit Program 4.0: Frequently Asked Questions",
      "California Film Commission",
      CA_FAQ,
      "January, 2026",
    ),
  ],
  related: ["washington", "hawaii", "utah"],
};

// ─── Connecticut ───────────────────────────────────────────

const CT_DECD =
  "https://portal.ct.gov/DECD/Content/Film-TV-Digital-Media/02_Learn_About_Tax_Incentives/02-Digital-Media-Motion-Picture-Tax-Credit";
const CT_STATUTE =
  "https://portal.ct.gov/-/media/decd/film_tv_media/film__12-217jj_digitalmediamotionpictaxcreditlegislation.pdf";

const connecticut: StateIncentive = {
  slug: "connecticut",
  name: "Connecticut",
  commercials: "qualify",
  program: "Digital Media and Motion Picture Tax Credit",
  agency: "Connecticut Department of Economic and Community Development",
  incentiveType: "Nonrefundable tax credit",
  searchIntents: [
    "connecticut film tax credit commercials",
    "connecticut digital media and motion picture tax credit",
    "connecticut commercial production incentive minimum",
  ],
  checked: CHECKED,
  rule: {
    summary: "Connecticut names commercials in its definition of the entertainment content the credit covers",
    quote: {
      text: "Entertainment content is defined to include motion pictures, documentaries, television series, music videos, commercials, miniseries, video games and other productions listed in the statute",
      url: CT_DECD,
    },
  },
  minimums: [
    {
      label: "Minimum spend",
      dollars: 100_000,
      quote: { text: "To qualify for this tax credit, the minimum expenditure is $100,000.", url: CT_DECD },
    },
  ],
  rates: [
    {
      label: "Rate when spending is $100,000 to $500,000",
      percent: 10,
      forCommercials: true,
      quote: {
        text: "not less than one hundred thousand dollars, but not more than five hundred thousand dollars, shall be eligible for a credit ... equal to ten per cent of such production expenses or costs",
        url: CT_STATUTE,
      },
    },
    {
      label: "Rate when spending is over $500,000, up to $1 million",
      percent: 15,
      forCommercials: true,
      quote: {
        text: "more than five hundred thousand dollars, but not more than one million dollars, shall be eligible for a credit ... equal to fifteen per cent of such production expenses or costs",
        url: CT_STATUTE,
      },
    },
    {
      label: "Rate when spending is over $1 million",
      percent: 30,
      forCommercials: true,
      quote: {
        text: "more than one million dollars shall be eligible for a credit ... equal to thirty per cent of such production expenses or costs",
        url: CT_STATUTE,
      },
    },
  ],
  caps: [
    {
      label: "Star pay counted toward the credit, all stars combined",
      dollars: 20_000_000,
      quote: {
        text: "Compensation for all-star talent featured in a film or digital media production is limited to $20 million in the aggregate",
        url: CT_DECD,
      },
    },
  ],
  notes: [
    {
      summary: "Spending outside Connecticut does not count toward the credit",
      quote: { text: "No out-of-state expenses are eligible.", url: CT_DECD },
    },
    {
      summary:
        "The credits are nonrefundable, but a production company can sell, assign or transfer them to another taxpayer",
      quote: {
        text: "The tax credits are nonrefundable. ... An eligible production company may sell, assign or otherwise transfer the tax credits to another taxpayer.",
        url: CT_DECD,
      },
    },
  ],
  labor: {
    summary:
      "On top of the minimum spend, a production must shoot at least 50% of its principal photography days in Connecticut, spend at least 50% of its postproduction costs there, or spend $1 million or more on postproduction there",
    quote: {
      text: "conducts at least 50% of principal photography days within the state; expends at least 50% of postproduction costs within the state; or expends $1 million or more in postproduction costs in this state.",
      url: CT_DECD,
    },
  },
  timing: {
    summary:
      "A production company applies to the department for a tax credit voucher each year, no later than 90 days after it first incurs production costs",
    quote: {
      text: "shall apply to the department for a tax credit voucher on an annual basis, but not later than ninety days after the first production expenses or costs are incurred",
      url: CT_STATUTE,
    },
  },
  sources: [
    source(
      "Digital Media & Motion Picture Tax Credit",
      "Connecticut Department of Economic and Community Development",
      CT_DECD,
      NO_DATE_PAGE,
    ),
    source(
      "Sec. 12-217jj, Film production tax credit",
      "Connecticut Department of Economic and Community Development",
      CT_STATUTE,
      NO_DATE_DOC,
    ),
  ],
  related: ["new-york", "massachusetts", "pennsylvania"],
};

// ─── Georgia ───────────────────────────────────────────────

const GA_RULE = "https://rules.sos.ga.gov/gac/159-1-1";
const GA_DOR = "https://dor.georgia.gov/film-tax-credits";
const GA_FAQ = "https://georgia.org/sites/default/files/2024-01/faq_film_tax_credit_2024.pdf";

const georgia: StateIncentive = {
  slug: "georgia",
  name: "Georgia",
  commercials: "qualify with conditions",
  program: "Georgia Film Tax Credit",
  agency: "Georgia Department of Economic Development",
  incentiveType: "Tax credit",
  searchIntents: [
    "georgia film tax credit commercials",
    "georgia tax credit for tv commercials",
    "georgia gep uplift commercials",
  ],
  checked: CHECKED,
  rule: {
    summary:
      "A qualified commercial earns Georgia's base tax credit, but not the Georgia Entertainment Promotion (GEP) uplift",
    quote: {
      text: "Qualified Commercial Advertisements are eligible for the Base Tax Credit; however, such Commercial Advertisements are not eligible for the GEP Tax Credit.",
      url: GA_RULE,
    },
  },
  minimums: [
    {
      label: "Minimum Georgia spend",
      dollars: 500_000,
      quote: {
        text: "A production is required to spend a minimum of $500,000 in Georgia qualified expenditures to qualify for the film tax credit.",
        url: GA_DOR,
      },
    },
  ],
  aggregation: {
    summary:
      "Several commercials from the same production company can count together toward the $500,000 minimum, if they reach it in a single tax year",
    quote: {
      text: "Yes, if the qualified in-state production expenditures on a project or multiple projects produced by the same production company is at least $500,000 in a single tax year.",
      url: GA_FAQ,
    },
  },
  rates: [
    {
      label: "Base credit",
      percent: 20,
      forCommercials: true,
      quote: { text: "if applying for a televised commercial project the 20% application only.", url: GA_FAQ },
    },
    {
      label: "GEP uplift",
      percent: 10,
      forCommercials: false,
      uplift: true,
      quote: {
        text: "Music video producers may also submit the GEP Uplift application for consideration of the 10%. Commercials do not qualify for the GEP Uplift.",
        url: GA_FAQ,
      },
    },
  ],
  caps: [
    {
      label: "Salary counted per person, per project, when paid on a W-2",
      dollars: 500_000,
      quote: {
        text: "the salary cap of $500,000 per person per project will apply if the person is paid by W2",
        url: GA_FAQ,
      },
    },
  ],
  labor: {
    summary: "Wages count when they are paid to someone working in Georgia, for the time they work in Georgia",
    quote: {
      text: "The wages qualify if paid to an individual working in Georgia for the time worked in Georgia.",
      url: GA_FAQ,
    },
  },
  timing: {
    summary:
      "For a project budgeted under $100 million, the completed application goes in no earlier than 120 days before principal photography starts and no later than 7 calendar days after it starts",
    quote: {
      text: "For Projects with estimated Project budgets under $100 Million, the Completed Application must be submitted not earlier than one hundred twenty (120) days prior to the Principal Photography Start Date and no later than seven (7) calendar days after the Principal Photography Start Date.",
      url: GA_FAQ,
    },
  },
  status: {
    summary: "The current version of Georgia's film tax credit rule took effect on January 1, 2026",
    quote: { text: "This regulation as amended shall become effective on January 1, 2026", url: GA_RULE },
  },
  sources: [
    source(
      "Rule 159-1-1, Film Tax Credit",
      "Georgia Department of Economic Development",
      GA_RULE,
      "Effective January 1, 2026",
    ),
    source("Film Tax Credits", "Georgia Department of Revenue", GA_DOR, NO_DATE_PAGE),
    source("FAQ Film Tax Credit 2024", "Georgia Department of Economic Development", GA_FAQ, "2024"),
  ],
  related: ["north-carolina", "tennessee", "oklahoma"],
};

// ─── Hawaii ────────────────────────────────────────────────

const HI_OVERVIEW =
  "https://filmoffice.hawaii.gov/wp-content/uploads/2024/10/UPDATED-Overview-Instructions-22-27Credit-Oct-2024-2.pdf";
const HI_DBEDT = "https://dbedt.hawaii.gov/taxcredits/";
const HI_HRS = "https://data.capitol.hawaii.gov/hrscurrent/Vol04_Ch0201-0257/HRS0235/HRS_0235-0017.htm";

const hawaii: StateIncentive = {
  slug: "hawaii",
  name: "Hawaii",
  commercials: "qualify with conditions",
  program: "Motion Picture, Digital Media and Film Production Income Tax Credit",
  agency: "Hawaii Film Office",
  incentiveType: "Tax credit",
  searchIntents: [
    "hawaii film tax credit commercials",
    "hawaii commercial production tax credit oahu neighbor island",
    "hawaii film incentive minimum spend",
  ],
  checked: CHECKED,
  rule: {
    summary:
      "Hawaii's statute counts a commercial made for television broadcast or theatrical distribution, but not one with internet-only distribution",
    quote: {
      text: "Means an advertising message that is filmed using film, videotape, or digital media, for dissemination via television broadcast or theatrical distribution; ... Does not include an advertising message with Internet-only distribution.",
      url: HI_HRS,
    },
  },
  minimums: [
    {
      label: "Minimum Hawaii spend",
      dollars: 100_000,
      quote: { text: 'spends a minimum of $100,000 in "qualified production costs" in Hawaii', url: HI_OVERVIEW },
    },
  ],
  rates: [
    {
      label: "Filming on Oahu",
      percent: 22,
      forCommercials: true,
      quote: { text: "22% on Oahu 27% on Neighbor Islands (Maui, Kauai, Hawaii Island, Molokai, Lanai)", url: HI_DBEDT },
    },
    {
      label: "Filming on a neighbor island",
      percent: 27,
      forCommercials: true,
      quote: { text: "22% on Oahu 27% on Neighbor Islands (Maui, Kauai, Hawaii Island, Molokai, Lanai)", url: HI_DBEDT },
    },
    {
      label: "Uplift for a workforce of at least 80% local hires",
      percent: 5,
      forCommercials: true,
      uplift: true,
      quote: {
        text: "qualified productions with a workforce consisting of at least 80% local hires receive an additional 5% credit on qualified production costs incurred after Dec. 31, 2025.",
        url: HI_DBEDT,
      },
    },
  ],
  caps: [
    {
      label: "Credit per production",
      dollars: 20_000_000,
      quote: { text: "Up to $20 million per qualified production in tax credits", url: HI_DBEDT },
    },
    {
      label: "Statewide credits per year",
      dollars: 60_000_000,
      quote: { text: "$60 million annual tax credit cap statewide", url: HI_DBEDT },
    },
  ],
  notes: [
    {
      summary:
        "The film office's overview adds that a commercial is filmed within 6 consecutive weeks in Hawaii, for television broadcast or theatrical distribution",
      quote: {
        text: "Commercial (an advertising message filmed within 6 consecutive weeks in Hawaii for dissemination via television broadcast or theatrical distribution)",
        url: HI_OVERVIEW,
      },
    },
    {
      summary:
        "Hawaii's sources disagree on the caps. The state's tax credit page gives the caps in the table, while the statute text listed in the sources sets $17 million per production. Confirm the cap with the Hawaii Film Office before you budget",
      quote: { text: "Total tax credits claimed per qualified production shall not exceed $17,000,000.", url: HI_HRS },
    },
  ],
  labor: {
    summary: "A production must show reasonable efforts to hire local talent and crew",
    quote: { text: "Demonstrate reasonable efforts to hire local talent and crew.", url: HI_OVERVIEW },
  },
  timing: {
    summary: "A production registers with the Hawaii Film Office at least one week before its first Hawaii shoot date",
    quote: {
      text: 'At least one week prior to the first Hawaii shoot date, a "qualified production" must register with the Hawaii Film Office',
      url: HI_OVERVIEW,
    },
  },
  status: {
    summary: "Act 185 of 2026 amended Hawaii's film tax credit law, section 235-17 of the Hawaii Revised Statutes",
    quote: {
      text: "Act 185, Session Laws of Hawaii 2026: Amendments to Section 235-17, Hawaii Revised Statutes",
      url: HI_DBEDT,
    },
  },
  sources: [
    source(
      "Overview and Instructions: Motion Picture, Digital Media, and Film Production Income Tax Credit",
      "Hawaii Film Office",
      HI_OVERVIEW,
      NO_DATE_DOC,
    ),
    source(
      "Hawaii Film Tax Credit",
      "Hawaii Department of Business, Economic Development and Tourism",
      HI_DBEDT,
      NO_DATE_PAGE,
    ),
    source(
      "HRS 235-17, Motion picture, digital media, and film production income tax credit",
      "Hawaii State Legislature",
      HI_HRS,
      NO_DATE_PAGE,
    ),
  ],
  related: ["california", "washington", "texas"],
};

// ─── Illinois ──────────────────────────────────────────────

const IL_STATUTE = "https://www.ilga.gov/legislation/ilcs/fulltext.asp?DocName=003500160K10";
const IL_FACT_SHEET =
  "https://dceo.illinois.gov/content/dam/soi/en/web/dceo/whyillinois/film/filmtaxcredit/documents/taxcreditfactsheet.pdf";
const IL_BULLETIN =
  "https://tax.illinois.gov/content/dam/soi/en/web/tax/research/publications/bulletins/documents/2026/fy-2026-15.pdf";

const illinois: StateIncentive = {
  slug: "illinois",
  name: "Illinois",
  commercials: "qualify",
  program: "Illinois Film Production Services Tax Credit",
  agency: "Illinois Film Office",
  incentiveType: "Tax credit",
  searchIntents: [
    "illinois film tax credit commercials",
    "illinois film production services tax credit commercial",
    "illinois commercial production incentive minimum",
  ],
  checked: CHECKED,
  rule: {
    summary:
      "Illinois has an application route for commercial productions, filed with the Illinois Film Office 24 hours before filming in the state begins",
    quote: {
      text: "Commercial production applications filed with the Illinois Film Office 24 hours before filming begins in Illinois",
      url: IL_FACT_SHEET,
    },
  },
  minimums: [
    {
      label: "Minimum Illinois spend for a production under 30 minutes",
      dollars: 50_000,
      moreThan: true,
      quote: { text: "exceeds $50,000 for productions of less than 30 minutes", url: IL_STATUTE },
    },
  ],
  rates: [
    {
      label: "Spending with Illinois vendors and pay to Illinois residents",
      percent: 35,
      forCommercials: true,
      quote: {
        text: "35% of the Illinois production spending for the use of tangible personal property or the expenses to acquire services from vendors in Illinois and for Illinois labor expenditures generated by the employment of Illinois residents",
        url: IL_STATUTE,
      },
    },
    {
      label: "Wages paid to nonresidents in listed positions",
      percent: 30,
      forCommercials: true,
      quote: {
        text: "30% of the wages paid to nonresidents for services performed on an accredited production",
        url: IL_STATUTE,
      },
    },
  ],
  caps: [
    {
      label: "Pay counted per employee",
      dollars: 500_000,
      quote: {
        text: "Illinois labor expenditure compensation, not to exceed $500,000 for any one employee",
        url: IL_STATUTE,
      },
    },
  ],
  notes: [
    {
      summary:
        "Nonresident pay counts for up to nine people in listed positions, such as director, writer and director of photography, up to $500,000 per worker",
      quote: {
        text: "30% of non-resident labor up to $500,000 per worker for up to nine (9) non-resident employees in the following positions: Director, Writer, Director of Photography",
        url: IL_FACT_SHEET,
      },
    },
    {
      summary: "These rates apply to an accredited production that starts on or after July 1, 2025",
      quote: {
        text: "for an accredited production commencing on or after July 1, 2025, the amount equal to: (i) 35% of the Illinois production spending",
        url: IL_STATUTE,
      },
    },
    {
      summary:
        "The film office's fact sheet still shows the rate from before July 1, 2025. The rates in the table come from the statute as it reads now",
      quote: { text: "30% of qualified Illinois production spending", url: IL_FACT_SHEET },
    },
  ],
  labor: {
    summary:
      "An Illinois resident is someone with a valid state ID or driver's license issued before they started work on the production",
    quote: {
      text: "An Illinois resident is someone who has a valid state ID or driver's license that was issued prior to their commencement of work on the production.",
      url: IL_FACT_SHEET,
    },
  },
  timing: {
    summary: "File the commercial application with the Illinois Film Office 24 hours before filming begins in Illinois",
    quote: {
      text: "Commercial production applications filed with the Illinois Film Office 24 hours before filming begins in Illinois",
      url: IL_FACT_SHEET,
    },
  },
  status: {
    summary: "Illinois extended the credit to tax years that begin before January 1, 2039",
    quote: {
      text: "The expiration date was extended to include tax years beginning prior to January 1, 2039.",
      url: IL_BULLETIN,
    },
  },
  sources: [
    source(
      "35 ILCS 16/10, Film Production Services Tax Credit Act: Tax credit award",
      "Illinois General Assembly",
      IL_STATUTE,
      NO_DATE_PAGE,
    ),
    source(
      "Illinois Film Production Services Tax Credit Fact Sheet",
      "Illinois Department of Commerce and Economic Opportunity",
      IL_FACT_SHEET,
      NO_DATE_DOC,
    ),
    source("Informational Bulletin FY 2026-15", "Illinois Department of Revenue", IL_BULLETIN, "December 2025"),
  ],
  related: ["ohio", "pennsylvania", "new-york"],
};

// ─── Massachusetts ─────────────────────────────────────────

const MA_GUIDE = "https://mafilm.org/wp-content/uploads/2025/03/NEW-STEP-BY-STEP-GUIDE-3.4.25.pdf";
const MA_FAST_FACTS = "https://mafilm.org/?p=4705";

const massachusetts: StateIncentive = {
  slug: "massachusetts",
  name: "Massachusetts",
  commercials: "qualify with conditions",
  program: "Massachusetts Film Tax Credit",
  agency: "Massachusetts Film Office",
  incentiveType: "Tax credit",
  searchIntents: [
    "massachusetts film tax credit commercials",
    "massachusetts film incentive minimum spend commercial",
    "massachusetts payroll credit commercials",
  ],
  checked: CHECKED,
  rule: {
    summary: "The Massachusetts Film Office lists a commercial made for theatrical or TV viewing among the productions that qualify",
    quote: {
      text: "Eligible: Feature-length film, video, digital media project, a TV series with a maximum of 27 episodes, a commercial for theatrical or TV viewing or as a TV pilot.",
      url: MA_FAST_FACTS,
    },
  },
  minimums: [
    {
      label: "Minimum Massachusetts spend",
      dollars: 50_000,
      quote: { text: "Do you plan to spend a minimum of $50,000 in Massachusetts?", url: MA_GUIDE },
    },
  ],
  aggregation: {
    summary: "Several commercials for the same client can be combined to reach the minimum",
    quote: {
      text: "Multiple episodes of a TV series or multiple commercials for the same client may be aggregated to qualify.",
      url: MA_FAST_FACTS,
    },
  },
  rates: [
    {
      label: "Qualifying payroll",
      percent: 25,
      forCommercials: true,
      quote: { text: "25% of qualifying aggregate payroll.", url: MA_FAST_FACTS },
    },
    {
      label: "Production, preproduction and postproduction spending",
      percent: 25,
      forCommercials: true,
      quote: {
        text: "25% of production and pre- and post- postproduction expenses directly related to the Massachusetts production.",
        url: MA_FAST_FACTS,
      },
    },
  ],
  caps: [],
  noCap: {
    label: "Project or annual cap",
    summary: "Massachusetts sets no cap per project and no annual cap on the program",
    quote: { text: "No project or annual caps.", url: MA_FAST_FACTS },
  },
  notes: [
    {
      summary: "The film office lists in-house corporate advertising as ineligible",
      quote: { text: "corporate training and in-house corporate advertising", url: MA_FAST_FACTS },
    },
    {
      summary:
        "Pay to anyone earning $1 million or more from the production is left out of the payroll credit, though it can count toward the production credit",
      quote: {
        text: "Entire salary of any employee whose total payments in connection with the production are $1 million or greater is excluded from the qualifying aggregate payroll but is eligible for the production credit.",
        url: MA_FAST_FACTS,
      },
    },
    {
      summary: "Once its tax liability is paid, a production company can ask for a refund of 90% of its unused credits",
      quote: {
        text: "After satisfying its tax liabilities, production company may request a refund of 90% of unused credits.",
        url: MA_FAST_FACTS,
      },
    },
  ],
  labor: {
    summary:
      "The state's eligibility test asks whether a production will shoot 75% or more of its principal photography days in Massachusetts, or spend more than 75% of its total budget there",
    quote: {
      text: "Test: Do you plan to shoot 75%* or more of principal photography days in Massachusetts? OR Will your Massachusetts budget exceed 75%* of your total project budget?",
      url: MA_GUIDE,
    },
  },
  timing: {
    summary: "Every film credit application goes in through MassTaxConnect, the state's online tax system",
    quote: { text: "ALL Film Credit Applications should be submitted on MassTaxConnect (MTC)", url: MA_GUIDE },
  },
  sources: [
    source("Production Step by Step Guide", "Massachusetts Film Office", MA_GUIDE, "March 4, 2025"),
    source("Fast Facts", "Massachusetts Film Office", MA_FAST_FACTS, NO_DATE_PAGE),
  ],
  related: ["connecticut", "new-york", "illinois"],
};

// ─── New York ──────────────────────────────────────────────

const NY_PAGE = "https://esd.ny.gov/commercial-tax-credit-program";
const NY_INSTRUCTIONS =
  "https://esd.ny.gov/sites/default/files/media/document/Instructions-Commercials-Credit-20260820.pdf";
const NY_REGULATIONS = "https://esd.ny.gov/sites/default/files/5_NYCRR_180.pdf";

const NY_SPLIT: { text: string; url: string } = {
  text: "The $7 million per year consists of two components for companies: producing commercials Downstate ($ 4 million) and producing Upstate ($3 million).",
  url: NY_PAGE,
};

const newYork: StateIncentive = {
  slug: "new-york",
  name: "New York",
  commercials: "qualify",
  program: "New York State Commercial Production Credit",
  agency: "Empire State Development",
  incentiveType: "Refundable tax credit",
  searchIntents: [
    "new york commercial production tax credit",
    "nys commercial production credit upstate downstate",
    "new york tax credit for tv commercials minimum",
  ],
  checked: CHECKED,
  rule: {
    summary: "New York's credit covers advertisements of any length recorded in New York for multi-market distribution",
    quote: {
      text: "advertisements of any length that is recorded on film, audiotape, videotape or digital medium in New York for multi-market distribution",
      url: NY_INSTRUCTIONS,
    },
  },
  minimums: [
    {
      label: "Minimum for shoots downstate (the MCTD)",
      dollars: 500_000,
      moreThan: true,
      quote: {
        text: "must be greater than $500,000 and such credit shall be applied only to qualified production costs exceeding such amount in the calendar year.",
        url: NY_REGULATIONS,
      },
    },
    {
      label: "Minimum for shoots upstate (outside the MCTD)",
      dollars: 100_000,
      moreThan: true,
      quote: {
        text: "must be greater than one hundred thousand dollars. Such credit shall be applied to all qualified production costs in the calendar year.",
        url: NY_REGULATIONS,
      },
    },
  ],
  aggregation: {
    summary:
      "Downstate, the minimum counts all of a company's qualified costs in the MCTD over the calendar year, so several commercials can add up to it",
    quote: {
      text: "the total qualified production costs of a qualified production company in the aggregate incurred in the metropolitan commuter transportation district during the calendar year",
      url: NY_REGULATIONS,
    },
  },
  rates: [
    {
      label: "Downstate (the MCTD), on qualified costs over $500,000",
      percent: 20,
      forCommercials: true,
      quote: {
        text: "The Downstate program provides a refundable 20% tax credit for qualified commercial companies which film or record qualified commercials within the Metropolitan Commuter Transportation District (MCTD).",
        url: NY_INSTRUCTIONS,
      },
    },
    {
      label: "Upstate (outside the MCTD), on all qualified costs",
      percent: 30,
      forCommercials: true,
      quote: {
        text: "The Upstate program provides a refundable 30% tax credit for qualified commercial companies which film or record qualified commercials outside the MCTD but within New York State.",
        url: NY_INSTRUCTIONS,
      },
    },
  ],
  caps: [
    { label: "Statewide credits per year", dollars: 7_000_000, quote: NY_SPLIT },
    { label: "Downstate share", dollars: 4_000_000, quote: NY_SPLIT },
    { label: "Upstate share", dollars: 3_000_000, quote: NY_SPLIT },
  ],
  notes: [
    {
      summary:
        "Downstate, the credit applies only to the qualified costs above $500,000. Upstate, it applies to all qualified costs in the calendar year",
      quote: {
        text: "must be greater than $500,000 and such credit shall be applied only to qualified production costs exceeding such amount in the calendar year.",
        url: NY_REGULATIONS,
      },
    },
    {
      summary:
        "Downstate credits are shared out pro rata among the year's downstate applicants, and the program page says the same of the upstate credit",
      quote: {
        text: "Credits are distributed on a pro rata basis among applicants for the downstate credit",
        url: NY_PAGE,
      },
    },
  ],
  labor: {
    summary:
      "At least 75% of the production costs of the shoot itself, leaving out postproduction, must be qualified costs incurred in New York",
    quote: {
      text: "at least 75% of the production costs (excluding post production costs) paid or incurred directly and predominantly in the actual filming or recording of the qualified commercial must be qualified production costs incurred in New York State.",
      url: NY_INSTRUCTIONS,
    },
  },
  timing: {
    summary:
      "New York takes applications after the commercial is done. For a commercial completed in 2026, the application is due by 5:30 p.m. on April 1, 2027",
    quote: {
      text: "For commercials completed in 2026, applications must be submitted on or before 5:30 p.m., April 1, 2027.",
      url: NY_INSTRUCTIONS,
    },
  },
  status: {
    summary: "Up to $7 million in credits can be allocated each year",
    quote: { text: "Credits of up to $7 million per year can be allocated", url: NY_PAGE },
  },
  sources: [
    source("Commercial Tax Credit Program", "Empire State Development", NY_PAGE, NO_DATE_PAGE),
    source(
      "New York State Commercial Production Credit: Instructions for Application, Calendar Year 2026",
      "Empire State Development",
      NY_INSTRUCTIONS,
      "August 2026",
    ),
    source(
      "Part 180, Empire State Commercial Production Credit Program",
      "Empire State Development",
      NY_REGULATIONS,
      NO_DATE_DOC,
    ),
  ],
  related: ["connecticut", "massachusetts", "illinois"],
};

// ─── North Carolina ────────────────────────────────────────

const NC_GUIDELINES = "https://www.commerce.nc.gov/guidelines-north-carolina-film-and-entertainment-grant/open";
const NC_GRANTS = "https://www.commerce.nc.gov/grants-incentives/film-industry-grants";

const northCarolina: StateIncentive = {
  slug: "north-carolina",
  name: "North Carolina",
  commercials: "qualify with conditions",
  program: "North Carolina Film and Entertainment Grant",
  agency: "North Carolina Film Office",
  incentiveType: "Grant",
  searchIntents: [
    "north carolina film grant commercials",
    "north carolina film and entertainment grant commercial minimum",
    "nc film incentive tv commercial",
  ],
  checked: CHECKED,
  rule: {
    summary:
      "North Carolina rules out a production whose primary purpose is political advertising, fundraising or marketing, except a commercial that markets a product or service",
    quote: {
      text: "The production has the primary purpose of political advertising, fundraising, or marketing (other than marketing a product or service by commercial).",
      url: NC_GUIDELINES,
    },
  },
  minimums: [
    {
      label: "Minimum qualifying spend for a commercial",
      dollars: 250_000,
      quote: {
        text: "For a commercial, the Production Company must have qualifying expenses of at least two hundred fifty thousand dollars ($250,000).",
        url: NC_GUIDELINES,
      },
    },
  ],
  rates: [
    {
      label: "Grant on qualifying expenses",
      percent: 25,
      forCommercials: true,
      quote: { text: "Twenty-five percent (25%) of the qualifying expenses for the production.", url: NC_GUIDELINES },
    },
  ],
  caps: [
    {
      label: "Grant per commercial",
      dollars: 250_000,
      quote: { text: "For a commercial, awards cannot exceed $250,000.", url: NC_GRANTS },
    },
    {
      label: "Program funding per fiscal year",
      dollars: 31_000_000,
      quote: {
        text: "The North Carolina Film and Entertainment Grant is funded at $31 million each fiscal year (July 1-June 30).",
        url: NC_GRANTS,
      },
    },
  ],
  labor: {
    summary:
      "The application asks what share of the people working on the production in North Carolina are permanent state residents",
    quote: {
      text: "The percentage of individuals the Applicant estimates will work on the production in North Carolina who may also be permanent State residents.",
      url: NC_GUIDELINES,
    },
  },
  timing: {
    summary: "The state reviews grant applications at least once a month",
    quote: { text: "Applications for Grant Awards will be reviewed at least once a month", url: NC_GUIDELINES },
  },
  status: {
    summary: "The grant is funded as a recurring budget item with no sunset date",
    quote: {
      text: "The funding is designated as a recurring budget item, and has no sunset date.",
      url: NC_GRANTS,
    },
  },
  sources: [
    source(
      "Guidelines for the North Carolina Film and Entertainment Grant",
      "North Carolina Department of Commerce",
      NC_GUIDELINES,
      "Revised June 23, 2025",
    ),
    source("Film Industry Grants", "North Carolina Department of Commerce", NC_GRANTS, "Last modified June 26, 2025"),
  ],
  related: ["georgia", "tennessee", "ohio"],
};

// ─── Ohio ──────────────────────────────────────────────────

const OH_STATUTE =
  "https://codes.ohio.gov/assets/laws/revised-code/authenticated/1/122/122.85/9-30-2025/122.85-9-30-2025.pdf";
const OH_GUIDE =
  "https://dam.assets.ohio.gov/image/upload/development.ohio.gov/business/stateincentives/OMPTC_Instruction_FY2026_July.pdf";

const OH_CAP = {
  text: "The amount of tax credit allowed per fiscal year shall not exceed the sum of fifty million dollars and the difference between the maximum amount of credits that could have been awarded in the previous fiscal year under this section and the amount actually awarded.",
  url: OH_STATUTE,
};

const ohio: StateIncentive = {
  slug: "ohio",
  name: "Ohio",
  commercials: "qualify",
  program: "Ohio Motion Picture Tax Credit",
  agency: "Ohio Department of Development",
  incentiveType: "Tax credit",
  searchIntents: [
    "ohio motion picture tax credit commercials",
    "ohio film tax credit minimum spend",
    "ohio commercial production incentive",
  ],
  checked: CHECKED,
  rule: {
    summary: "Ohio's statute includes commercials in its definition of a motion picture for the credit",
    quote: { text: "interactive games; video games; commercials; any format of digital media;", url: OH_STATUTE },
  },
  minimums: [
    {
      label: "Ohio spend per project",
      dollars: 300_000,
      moreThan: true,
      quote: {
        text: "is greater than three hundred thousand dollars, the credit equals thirty per cent",
        url: OH_STATUTE,
      },
    },
  ],
  rates: [
    {
      label: "Credit on eligible spending",
      percent: 30,
      forCommercials: true,
      quote: {
        text: "the credit equals thirty per cent of the least of such budgeted or actual eligible expenditure amounts.",
        url: OH_STATUTE,
      },
    },
  ],
  caps: [
    {
      label: "Statewide credits per fiscal year, plus the prior year's unawarded amount",
      dollars: 50_000_000,
      quote: OH_CAP,
    },
  ],
  labor: {
    summary: "The application asks for the level of employment of cast and crew who live in Ohio",
    quote: { text: "The level of employment of cast and crew who reside in Ohio;", url: OH_STATUTE },
  },
  notes: [
    {
      summary: "Ohio scores and ranks each round's applications against all the other eligible applications in that round",
      quote: {
        text: "Applications are scored and ranked against all eligible applications submitted in the application round.",
        url: OH_GUIDE,
      },
    },
  ],
  timing: {
    summary:
      "Spending before the project is certified as a tax credit eligible production does not count, so apply before you spend",
    quote: {
      text: "Expenditures made prior to the project receiving certification as a tax credit eligible production will not qualify as eligible expenditures.",
      url: OH_GUIDE,
    },
  },
  status: {
    summary:
      "The state can award up to $50 million in credits each fiscal year, plus whatever could have been awarded the year before and was not",
    quote: OH_CAP,
  },
  sources: [
    source(
      "Ohio Revised Code Section 122.85, Motion picture tax credit",
      "Ohio Legislative Service Commission",
      OH_STATUTE,
      "Effective September 30, 2025",
    ),
    source(
      "Ohio Motion Picture Tax Credit Program Application Guide, FY2026 July Application Round",
      "Ohio Department of Development",
      OH_GUIDE,
      "FY2026, July application round",
    ),
  ],
  related: ["pennsylvania", "illinois", "connecticut"],
};

// ─── Oklahoma ──────────────────────────────────────────────

const OK_FAQ = "https://www.okfilmmusic.org/faq";
const OK_INCENTIVES = "https://okfilmmusic.org/INCENTIVES/";

const oklahoma: StateIncentive = {
  slug: "oklahoma",
  name: "Oklahoma",
  commercials: "qualify",
  program: "Filmed in Oklahoma Act Rebate Program",
  agency: "Oklahoma Film and Music Office",
  incentiveType: "Cash rebate",
  searchIntents: [
    "oklahoma film rebate commercials",
    "filmed in oklahoma act commercial",
    "oklahoma film incentive minimum spend",
  ],
  checked: CHECKED,
  rule: {
    summary:
      "Oklahoma's film office quotes the law's definition of film, which names commercials as well as national advertising messages broadcast on a national affiliate or cable network",
    quote: {
      text: '"Film" means a professional single media, multimedia program or feature ... including, but not limited to, animation, commercials, documentaries, feature films, game shows, pilots, reality television, scripted television, talk shows, national advertising messages that are broadcast on a national affiliate or cable network',
      url: OK_FAQ,
    },
  },
  minimums: [
    {
      label: "Minimum total spend",
      dollars: 50_000,
      quote: {
        text: "A Production must have total expenditures of $50,000 or more to be eligible for the rebate payment.",
        url: OK_FAQ,
      },
    },
  ],
  rates: [
    {
      label: "Base rebate",
      percent: 20,
      forCommercials: true,
      upTo: true,
      quote: {
        text: "With a base of up to 20% and several possible percentage uplifts, even small independent films will find the Filmed in Oklahoma Act easily accessible.",
        url: OK_FAQ,
      },
    },
  ],
  caps: [
    {
      label: "Program rebates per fiscal year",
      dollars: 30_000_000,
      quote: {
        text: "the Filmed in Oklahoma Act Rebate Program is capped at $30 million per fiscal year (July 1-June 30).",
        url: OK_FAQ,
      },
    },
    {
      label: "Share of that cap for budgets under $7.5 million",
      dollars: 7_500_000,
      quote: {
        text: "Of the $30 million cap, $22.5 million is allocated for productions with budget of at least $7.5 million, and $7.5 million is allocate for productions with budget of less than $7.5 million.",
        url: OK_FAQ,
      },
    },
  ],
  noCap: {
    label: "Per-project cap",
    summary: "Oklahoma sets no cap on how much one project can receive",
    quote: { text: "There are no caps for how much a single project may obtain in rebates.", url: OK_FAQ },
  },
  notes: [
    {
      summary:
        "The film office says an approved project may get a rebate of 20% to 30%, depending on which uplifts it qualifies for. Check with the office which uplifts a commercial can reach",
      quote: {
        text: "Projects approved for the Filmed in Oklahoma Act may receive a rebate of 20-30%, depending on which available percentage uplift opportunities the project qualifies for.",
        url: OK_INCENTIVES,
      },
    },
  ],
  labor: {
    summary: "An Oklahoma resident is someone who is a resident under the Oklahoma Tax Code when they are hired",
    quote: {
      text: '"Oklahoma resident" means a person who is a resident under the Oklahoma Tax Code at the time of hire.',
      url: OK_FAQ,
    },
  },
  timing: {
    summary: "Apply no earlier than one year and no later than 45 days before principal photography starts",
    quote: {
      text: "may be submitted no earlier than one (1) year prior to the start of Principal Photography but no later than forty-five (45) days prior to the start of Principal Photography.",
      url: OK_FAQ,
    },
  },
  status: {
    summary: "The Filmed in Oklahoma Act sunsets on June 30, 2031",
    quote: { text: "The Filmed in Oklahoma Act's sunset date is June 30, 2031.", url: OK_FAQ },
  },
  sources: [
    source("FAQ", "Oklahoma Film and Music Office", OK_FAQ, NO_DATE_PAGE),
    source(
      "Filmed in Oklahoma Act of 2021",
      "Oklahoma Film and Music Office",
      OK_INCENTIVES,
      "Project list revised December 2, 2026",
    ),
  ],
  related: ["texas", "utah", "hawaii"],
};

// ─── Pennsylvania ──────────────────────────────────────────

const PA_GUIDELINES = "https://dced.pa.gov/download/film-production-tax-credit-guidelines-2017/?wpdmdl=75431";
const PA_STATUTE =
  "https://www.palegis.us/statutes/unconsolidated/law-information/view-statute?iFrame=true&txtType=HTM&yr=1971&sessInd=0&smthLwInd=0&act=002&chpt=17D";

const pennsylvania: StateIncentive = {
  slug: "pennsylvania",
  name: "Pennsylvania",
  commercials: "qualify",
  program: "Pennsylvania Film Production Tax Credit",
  agency: "Pennsylvania Film Office",
  incentiveType: "Tax credit",
  searchIntents: [
    "pennsylvania film tax credit commercials",
    "pennsylvania film production tax credit television commercial",
    "pa film incentive 60 percent test",
  ],
  checked: CHECKED,
  rule: {
    summary: "Pennsylvania's guidelines list a television commercial among the types of film eligible for the credit",
    quote: {
      text: "The types of Film eligible for a Film Production Tax Credit under the Program are restricted to: ... a television commercial",
      url: PA_GUIDELINES,
    },
  },
  minimums: [],
  minimumTest: {
    summary:
      "Pennsylvania spending must make up at least 60 percent of a film's total production expenses",
    quote: {
      text: "Pennsylvania Production Expenses must comprise at least 60 percent of a Film's total Production Expenses.",
      url: PA_GUIDELINES,
    },
  },
  rates: [
    {
      label: "Maximum credit on qualified production expenses",
      percent: 25,
      forCommercials: true,
      upTo: true,
      quote: {
        text: "Films with eligible expenses may receive a Film Production Tax Credit of up to 25 percent of their Qualified Film Production Expenses.",
        url: PA_GUIDELINES,
      },
    },
  ],
  caps: [
    {
      label: "Program credits per fiscal year",
      dollars: 100_000_000,
      quote: {
        text: "in no case shall the aggregate amount of tax credits awarded in any fiscal year under this subarticle exceed $100,000,000",
        url: PA_STATUTE,
      },
    },
  ],
  labor: {
    summary: "Wage and salary payments count when Pennsylvania personal income tax has been withheld from them",
    quote: {
      text: "Only payments made to persons from which withholding of taxes under Part VII of Article III (Pennsylvania Personal Income Tax) of the Tax Reform Code of 1971 has been made.",
      url: PA_GUIDELINES,
    },
  },
  timing: {
    summary: "A complete application can go in no sooner than 90 days before principal photography starts",
    quote: {
      text: "Complete application packages may not be submitted sooner than 90 days prior to the start date of principal photography",
      url: PA_GUIDELINES,
    },
  },
  status: {
    summary: "Awards depend on how much credit is left in the fiscal year",
    quote: { text: "are subject to the availability of tax credits in a fiscal year.", url: PA_GUIDELINES },
  },
  sources: [
    source(
      "Film Production Tax Credit Program Guidelines",
      "Pennsylvania Department of Community and Economic Development",
      PA_GUIDELINES,
      "October 2020",
    ),
    source(
      "Tax Reform Code of 1971, Article XVII-D, Entertainment Production Tax Credit",
      "Pennsylvania General Assembly",
      PA_STATUTE,
      NO_DATE_PAGE,
    ),
  ],
  related: ["ohio", "massachusetts", "north-carolina"],
};

// ─── Tennessee ─────────────────────────────────────────────

const TN_GUIDELINES =
  "https://www.tnentertainment.com/lib/file/manager/PDFs/TEC_Production_Incentive_Guidelines_Rev_July_1_2025.pdf";
const TN_GRANT = "https://www.tnentertainment.com/film/incentives/grant";

const tennessee: StateIncentive = {
  slug: "tennessee",
  name: "Tennessee",
  commercials: "excluded",
  program: "Tennessee Production Incentive Program",
  agency: "Tennessee Entertainment Commission",
  searchIntents: [
    "tennessee film incentive commercials",
    "does tennessee film grant cover commercials",
    "tennessee entertainment commission incentive eligibility",
  ],
  checked: CHECKED,
  rule: {
    summary:
      "Tennessee's guidelines list three production types that can apply: feature films, scripted television series and scripted television pilots. Commercials are not among them",
    quote: {
      text: "Feature films, Scripted Television Series, and Scripted Television Pilots are eligible to apply for the incentive program",
      url: TN_GUIDELINES,
    },
  },
  covers: {
    summary: "The incentive is a grant of up to 25% of qualified Tennessee spending, for productions filming in the state",
    quote: {
      text: "offers up to a twenty-five percent grant on Qualified Tennessee Expenditures (QTE) to Production Companies filming within Tennessee.",
      url: TN_GUIDELINES,
    },
  },
  notes: [
    {
      summary: "Series, features and pilots need at least $500,000 in qualified Tennessee spending",
      quote: {
        text: "Scripted Television Series, Feature Films, and Television Pilots are required to have a minimum of $500,000 in Qualified Tennessee Expenditures (QTE).",
        url: TN_GUIDELINES,
      },
    },
  ],
  status: {
    summary: "The legislature sets the program's funding each year",
    quote: {
      text: "Funding for the program is subject to annual appropriations by the State Legislature.",
      url: TN_GRANT,
    },
  },
  sources: [
    source(
      "Production Incentive Guidelines and Instructions for Application",
      "Tennessee Entertainment Commission",
      TN_GUIDELINES,
      "Revised July 1st, 2025",
    ),
    source("Grant Rebate", "Tennessee Entertainment Commission", TN_GRANT, NO_DATE_PAGE),
  ],
  related: ["georgia", "north-carolina", "texas"],
};

// ─── Texas ─────────────────────────────────────────────────

const TX_COMMERCIAL = "https://gov.texas.gov/film/page/miiip_commercial";
const TX_PROGRAM = "https://gov.texas.gov/film/page/tmiiip";
const TX_BILL = "https://capitol.texas.gov/tlodocs/89R/billtext/html/SB00022F.htm";

const TX_RATES = {
  text: "Commercial Projects ... 5% for $100,000 - $1 million 10% for $1 million+",
  url: TX_PROGRAM,
};

const texas: StateIncentive = {
  slug: "texas",
  name: "Texas",
  commercials: "qualify",
  program: "Texas Moving Image Industry Incentive Program",
  agency: "Texas Film Commission",
  incentiveType: "Cash grant",
  searchIntents: [
    "texas film incentive commercials",
    "texas moving image industry incentive program commercial",
    "texas commercial production grant minimum",
  ],
  checked: CHECKED,
  rule: {
    summary:
      "Texas law gives commercials their own minimum: $100,000 in in-state spending for a commercial or a series of commercials",
    quote: { text: "$100,000 in in-state spending for a commercial or series of commercials", url: TX_BILL },
  },
  minimums: [
    {
      label: "Minimum Texas spending",
      dollars: 100_000,
      quote: { text: "Minimum eligible Texas spending of $100,000.", url: TX_COMMERCIAL },
    },
  ],
  rates: [
    { label: "Grant on spending of $100,000 to $1 million", percent: 5, forCommercials: true, quote: TX_RATES },
    { label: "Grant on spending of $1 million or more", percent: 10, forCommercials: true, quote: TX_RATES },
    {
      label: "Additional grant awards",
      percent: 2.5,
      from: 1,
      forCommercials: true,
      uplift: true,
      quote: { text: "Commercial Projects ... Additional Grant Awards 1 - 2.5%", url: TX_PROGRAM },
    },
  ],
  caps: [
    {
      label: "Pay counted per worker, per project",
      dollars: 5_000_000,
      quote: {
        text: "Total compensation (including wages, per diems and eligible fringes) is capped at $5 million per worker, per project.",
        url: TX_COMMERCIAL,
      },
    },
  ],
  noCap: {
    label: "Per-project cap",
    summary: "Texas sets no per-project cap for commercials",
    quote: { text: "Commercial Projects ... Per Project Cap None", url: TX_PROGRAM },
  },
  notes: [
    {
      summary: "A project that has already started principal photography cannot apply",
      quote: {
        text: "If you have already started principal photography, you cannot apply to the Texas Moving Image Industry Incentive Program.",
        url: TX_COMMERCIAL,
      },
    },
    {
      summary: "Commercials or advertising for the State of Texas or a state agency do not qualify",
      quote: {
        text: "Commercials or advertising for the State of Texas or any State Agency or Department;",
        url: TX_COMMERCIAL,
      },
    },
  ],
  labor: {
    summary:
      "At least 60% of the production must be done in Texas, and at least 35% of the paid crew, cast and extras combined must be Texas residents",
    quote: {
      text: "At least 60% of the production must be completed in Texas. At least 35% of the total number of paid crew, cast and extras combined must be Texas residents.",
      url: TX_COMMERCIAL,
    },
  },
  timing: {
    summary:
      "The application package has to reach the Texas Film Commission no earlier than 180 days before the first day of principal photography, and no later than 5 business days before it, by 5 p.m. Central Time. A project that has already started cannot apply",
    quote: {
      text: "An application package must be received by the Texas Film Commission no earlier than 180 days and no later than 5 PM Central Time 5 business days prior to the first day of principal photography",
      url: TX_COMMERCIAL,
    },
  },
  status: {
    summary:
      "Senate Bill 22, which set up the Texas moving image industry incentive fund, abolishes the fund on August 31, 2035",
    quote: {
      text: "On August 31, 2035, the Texas moving image industry incentive fund established under Section 485.0225, Government Code, as added by Article 2 of this Act, is abolished",
      url: TX_BILL,
    },
  },
  sources: [
    source(
      "Texas Moving Image Industry Incentive Program: Commercial Projects",
      "Texas Film Commission",
      TX_COMMERCIAL,
      NO_DATE_PAGE,
    ),
    source("Texas Moving Image Industry Incentive Program", "Texas Film Commission", TX_PROGRAM, NO_DATE_PAGE),
    source("89(R) SB 22, Enrolled version", "Texas Legislature", TX_BILL, "89(R) session, enrolled"),
  ],
  related: ["oklahoma", "georgia", "tennessee"],
};

// ─── Utah ──────────────────────────────────────────────────

const UT_SUMMARY = "https://film.utah.gov/wp-content/uploads/2025/04/IncentiveProgram_SummaryFAQ_April2025.pdf";
const UT_INCENTIVES = "https://film.utah.gov/incentives/";

const utah: StateIncentive = {
  slug: "utah",
  name: "Utah",
  commercials: "excluded",
  program: "Utah Motion Picture Incentive Program",
  agency: "Utah Film Commission",
  searchIntents: [
    "utah film incentive commercials",
    "does utah motion picture incentive cover commercials",
    "utah film commission commercial shoot",
  ],
  checked: CHECKED,
  rule: {
    summary:
      "Utah's two film incentives, the Motion Picture Incentive Program and the Community Film Incentive Program, are not available for commercials and print campaigns",
    quote: {
      text: "The CFIP and MPIP are not available for the following production types: ... Commercials and print campaigns",
      url: UT_SUMMARY,
    },
  },
  covers: {
    summary:
      "The Motion Picture Incentive Program is a 20% to 25% post-performance incentive for narrative, documentary and episodic series meant for commercial distribution",
    quote: {
      text: "The Motion Picture Incentive Program (MPIP) is a 20% - 25% post performance incentive ... The MPIP is available for narrative, documentary, and episodic series that intend to be distributed commercially.",
      url: UT_SUMMARY,
    },
  },
  notes: [
    {
      summary:
        "Utah also runs the Community Film Incentive Program, a 20% post-performance cash rebate, which the same rule closes to commercials",
      quote: { text: "The Community Film Incentive Program (CFIP) is a 20% post-performance cash rebate", url: UT_SUMMARY },
    },
    {
      summary: "The Utah Film Commission still supports commercial shoots in the state",
      quote: {
        text: "We provide support for multiple production types including motion pictures, television, and commercials, from student to studio productions, the Utah Film Commission can assist you when filming in the state.",
        url: UT_INCENTIVES,
      },
    },
  ],
  status: {
    summary: "Project approval depends on available funds",
    quote: { text: "Project approval is subject to available funds.", url: UT_SUMMARY },
  },
  sources: [
    source("Utah Film Incentive Programs: Summary and FAQ", "Utah Film Commission", UT_SUMMARY, NO_DATE_DOC),
    source("Incentives", "Utah Film Commission", UT_INCENTIVES, NO_DATE_PAGE),
  ],
  related: ["california", "oklahoma", "washington"],
};

// ─── Washington ────────────────────────────────────────────

const WA_GUIDELINES =
  "https://www.washingtonfilmworks.org/wp-content/uploads/2026/07/2026.06.23_WF-Production-Incentive-Program-PIP_GC.pdf";
const WA_RCW = "https://app.leg.wa.gov/RCW/default.aspx?cite=43.365.020";

const washington: StateIncentive = {
  slug: "washington",
  name: "Washington",
  commercials: "qualify with conditions",
  program: "Washington Filmworks Production Incentive Program",
  agency: "Washington Filmworks",
  incentiveType: "Cash payment",
  searchIntents: [
    "washington state film incentive commercials",
    "washington filmworks commercial funding assistance",
    "washington film incentive minimum spend commercial",
  ],
  checked: CHECKED,
  rule: {
    summary:
      "Washington Filmworks provides funding assistance to commercials, as well as feature films and episodic series, filmed anywhere in the state",
    quote: {
      text: "WF provides funding assistance (in the form of a cash payment) to feature films, episodic series, and commercials filmed anywhere in Washington State.",
      url: WA_GUIDELINES,
    },
  },
  minimums: [
    {
      label: "Minimum spend for a TV commercial tied to a national or regional campaign",
      dollars: 150_000,
      quote: {
        text: "One hundred fifty thousand dollars for a television commercial associated with a national or regional advertisement campaign produced in Washington state.",
        url: WA_RCW,
      },
    },
  ],
  rates: [
    {
      label: "Funding assistance on qualified in-state spending",
      percent: 30,
      forCommercials: true,
      upTo: true,
      quote: {
        text: "WF offers funding assistance for qualified in-state expenditures of up to 30% for commercials.",
        url: WA_GUIDELINES,
      },
    },
  ],
  caps: [],
  notes: [
    {
      summary: "A commercial's application must include live action",
      quote: {
        text: "Applications for commercial productions must include a live action component.",
        url: WA_GUIDELINES,
      },
    },
    {
      summary: "A production company or an advertising or creative agency applies for a commercial, not the brand",
      quote: {
        text: "The applicant of record for commercial productions must be a production company or advertising or creative agency. The brand or product company is not eligible to apply.",
        url: WA_GUIDELINES,
      },
    },
  ],
  labor: {
    summary:
      "Pay to Washington resident cast and crew qualifies for the full return. Nonresident pay counts only under narrower conditions set out in the guidelines",
    quote: {
      text: "For reference, all Washington resident cast and crew qualify for the full return on wages and benefits.",
      url: WA_GUIDELINES,
    },
  },
  timing: {
    summary:
      "Submit a completed application at least five business days before principal photography starts, or at least two weeks before if you are applying for an enhanced incentive",
    quote: {
      text: "Applicants must submit a completed application at least five (5) business days prior to the start of principal photography unless the applicant is applying for an enhanced incentive, in which case the completed application must be submitted at least two (2) weeks prior",
      url: WA_GUIDELINES,
    },
  },
  status: {
    summary: "Applications are considered only when the Washington Filmworks board says funds are available",
    quote: {
      text: "Applications will only be considered when funds are available as determined by WF Board of Directors.",
      url: WA_GUIDELINES,
    },
  },
  sources: [
    source("Production Incentive Program Guidelines", "Washington Filmworks", WA_GUIDELINES, "Revised 06.23.26"),
    source("RCW 43.365.020", "Washington State Legislature", WA_RCW, NO_DATE_PAGE),
  ],
  related: ["california", "utah", "hawaii"],
};

export const STATE_RECORDS: StateIncentive[] = [
  california,
  connecticut,
  georgia,
  hawaii,
  illinois,
  massachusetts,
  newYork,
  northCarolina,
  ohio,
  oklahoma,
  pennsylvania,
  tennessee,
  texas,
  utah,
  washington,
];
