import type { HandbookArticle } from "../types";

/**
 * The one handbook guide that quotes dollar figures. Every figure comes from
 * a public page listed in `sources`, and the text names that source beside
 * it. The totals are worked examples added up from those rates, never quotes,
 * and none of them comes from a production company's own rates or estimates.
 *
 * Union rates change on set dates. When a rate sheet is replaced, update the
 * figures, the worked totals, the source's `dated` and `checked`, and
 * `updated`, together.
 */
const article: HandbookArticle = {
  slug: "how-much-does-a-commercial-cost",
  stage: "Before the bid",
  metaTitle: "How Much Does a Commercial Cost to Make? (2026)",
  description:
    "What a commercial costs to make, worked from 2026 union rate sheets: crew, director, actors, permits and camera, with shoot-day totals and what moves them.",
  title: "How much does a commercial cost to make?",
  dek: "At DGA and IATSE-AICP minimums, a director and 16-person crew for one 10-hour shoot day in Los Angeles cost about $16,100, and a director with six crew about $8,400, before fringes, gear, locations, post and usage. Every figure below is worked from a public rate sheet, with the source named beside it.",
  searchIntents: [
    "how much does a commercial cost",
    "how much does a commercial cost to make",
    "how much does it cost to produce a tv commercial",
    "cost of a 30 second commercial",
    "commercial production cost breakdown",
    "union crew rates for a commercial shoot",
  ],
  updated: "2026-12-03",
  sections: [
    {
      id: "what-a-commercial-costs",
      heading: "What does a commercial cost to make?",
      blocks: [
        {
          type: "paragraph",
          text: "There is no single price. A commercial is a set of shoot days, a crew, talent, gear, locations, post and usage rights, and each one is priced on its own. What public sources do give you is the minimum the unions set for each job on set. Add those minimums up for a real crew and you have a floor for the labor on a union shoot.",
        },
        {
          type: "table",
          caption: "Worked examples at union minimums, Los Angeles",
          columns: ["Worked example", "What it adds up", "Total at scale"],
          rows: [
            [
              "Small crew, one 10-hour day",
              "Director, 1st assistant director, director of photography, 1st camera assistant, sound mixer, gaffer and key grip",
              "About $8,400",
            ],
            [
              "Full crew, one 10-hour day",
              "Director, 1st and 2nd assistant directors and 14 IATSE crew positions, listed in the worked example below",
              "About $16,100",
            ],
            [
              "Full crew plus the basics",
              "The full crew day, plus eight-hour session fees for two on-camera actors, a FilmLA permit application fee and one day of a camera kit",
              "About $20,500",
            ],
            [
              "Two shoot days",
              "Two full crew days, two days of session fees for both actors, one FilmLA permit and the camera kit for up to three days",
              "About $40,000",
            ],
          ],
        },
        {
          type: "paragraph",
          text: "Each total is labor at the minimums in the DGA, IATSE-AICP and SAG-AFTRA rate sheets, plus the listed fees, and nothing else. It is a floor, not a quote. Fringe benefits, payroll taxes, lenses, lighting and grip, locations, insurance, catering, prep and wrap days, post, the production company's fee and usage all sit on top. The sections below show how each of them moves the number.",
        },
        {
          type: "paragraph",
          text: "For a sense of the other end, the DGA's commercial rate sheet counts a commercial made by an AICP company as low budget only when its production costs, leaving out editorial, finishing and talent, stay at or under $150,000 per shoot day and $700,000 in total.",
        },
      ],
    },
    {
      id: "worked-example",
      heading: "Worked example: one union shoot day in Los Angeles",
      blocks: [
        {
          type: "paragraph",
          text: "This example prices one 10-hour shoot day at the minimums for Los Angeles County. IATSE crew rates come from the Los Angeles County wage chart in the IATSE-AICP Commercial Production Agreement, effective October 1, 2026: eight hours at the hourly rate, then two hours at the chart's time-and-a-half rate.",
        },
        {
          type: "paragraph",
          text: "DGA rates come from the DGA commercial rate sheet effective December 1, 2025 to November 30, 2026. When this guide was checked, it was still the sheet the guild's rate page linked as its Commercial Rate Card 2026, so check with the DGA for any newer card. The DGA sheet sets an assistant director's hourly rate at 1/14 of the daily rate, with time and a half for the 9th through 12th hours, so the daily minimum already pays for a 12-hour day and a 10-hour day adds no overtime to those lines.",
        },
        {
          type: "table",
          caption: "One 10-hour shoot day at union minimums, Los Angeles County",
          columns: ["Position", "Rate sheet and rate", "Minimum for the day"],
          rows: [
            ["Director", "DGA, daily minimum", "$1,841.00"],
            ["1st assistant director", "DGA, daily minimum", "$1,280.00"],
            ["2nd assistant director", "DGA, daily minimum", "$750.00"],
            ["Director of photography", "IATSE-AICP, $159.68 an hour", "$1,756.48"],
            ["1st camera assistant", "IATSE-AICP, $70.72 an hour", "$777.92"],
            ["2nd camera assistant", "IATSE-AICP, $64.94 an hour", "$714.34"],
            ["Digital imaging technician", "IATSE-AICP, $93.15 an hour", "$1,024.66"],
            ["Sound mixer", "IATSE-AICP, $109.07 an hour", "$1,199.78"],
            ["Boom operator", "IATSE-AICP, $73.64 an hour", "$810.04"],
            ["Gaffer (chief lighting technician)", "IATSE-AICP, $68.43 an hour", "$752.74"],
            [
              "Best boy electric (assistant chief lighting technician)",
              "IATSE-AICP, $61.29 an hour",
              "$674.20",
            ],
            ["Key grip", "IATSE-AICP, $68.43 an hour", "$752.74"],
            ["Best boy grip (2nd grip)", "IATSE-AICP, $61.29 an hour", "$674.20"],
            ["Department head makeup artist", "IATSE-AICP, $77.93 an hour", "$857.24"],
            ["Key costumer", "IATSE-AICP, $68.43 an hour", "$752.74"],
            ["Property master", "IATSE-AICP, $68.43 an hour", "$752.74"],
            ["Script supervisor", "IATSE-AICP, $68.43 an hour", "$752.74"],
            ["Total, 17 people", "DGA and IATSE-AICP minimums", "$16,123.56"],
          ],
        },
        {
          type: "paragraph",
          text: "Add two on-camera principal actors for eight hours each at the SAG-AFTRA session fee of $855.20, which is $1,710.40. Add the FilmLA permit application fee of $931, and one day of an ALEXA Mini LF camera kit at MKE Production Rental's list price of $1,695. The day comes to $20,459.96, the third row of the table at the top of this guide.",
        },
        {
          type: "paragraph",
          text: "Over two shoot days the crew and actor lines double. The single FilmLA application still covers up to five locations over seven consecutive days, and MKE lists the same camera kit at $3,390 for up to three days. That brings two days to $39,988.92.",
        },
        {
          type: "note",
          label: "What the totals leave out",
          text: "Fringes and payroll costs. The DGA sheet sets pension, health and CQL contributions at 20.5% of salary, and the SAG-AFTRA cheat sheet sets pension and health at 23.5%. IATSE benefits, employer payroll taxes and the payroll company's fee come on top. Get current figures from the union or a payroll company before you bid, because they change and depend on where the crew works.",
        },
      ],
    },
    {
      id: "what-moves-the-number",
      heading: "What moves the cost of a commercial?",
      blocks: [
        {
          type: "paragraph",
          text: "The worked example holds everything still except labor and a few fees. On a real bid, these are the lines that move the total.",
        },
        {
          type: "list",
          items: [
            "Shoot days. Every added day repeats the crew, gear and talent lines. Prep, tech scout and wrap days add crew days the example leaves out.",
            "Length of the day. Under the IATSE-AICP wage chart, crew earn time and a half for the 9th through 12th hours and double time for the 13th through 15th, so long days add up fast.",
            "Union or non-union. A union job pays at least scale for every covered position. A non-union job sets its rates job by job.",
            "Crew size. Art department, special effects, hair, wardrobe, stunts, drivers and extra grip and electric crew each add lines.",
            "Talent and usage. The session fee is only the start. Use fees, holding fees and buyouts can cost more than the session.",
            "Locations and permits. Location fees, permits, police, fire and parking are each priced by the city and the property.",
            "Equipment. The camera is one line. Lenses, lighting, grip, sound and support are priced separately.",
            "Post and finishing. Editorial, color, sound mix, music, graphics and a version for each deliverable.",
            "The production company's fee and insurance, which sit on top of the costs above.",
          ],
        },
      ],
    },
    {
      id: "talent-and-usage",
      heading: "How much do actors cost in a commercial?",
      blocks: [
        {
          type: "paragraph",
          text: "The SAG-AFTRA Commercials Contract cheat sheet for April 1, 2026 to March 31, 2027 lists an on-camera principal at $855.20 for an eight-hour day. The 9th and 10th hours are time and a half at $160.35 an hour, and every hour from the 11th is double time at $213.80. An off-camera principal, such as a voiceover, is $643.00 for two hours. Pension and health add 23.5%.",
        },
        {
          type: "paragraph",
          text: "That session fee pays for the work, not for the spot running. Use fees, holding fees and residuals depend on where the spot runs, for how long and in how many markets, and they keep coming after the shoot. Price them from the client's media plan with a talent payroll company, and read the usage rights guide in this handbook before you promise a buyout.",
        },
      ],
    },
    {
      id: "permits-and-locations",
      heading: "How much is a film permit for a commercial?",
      blocks: [
        {
          type: "paragraph",
          text: "In Los Angeles, the FilmLA Basic Fees List, last published November 11, 2025, sets the permit application fee at $931 for up to five locations over seven consecutive days. Each permit rider is $148.75 during business hours and $208 after hours. A FilmLA monitor bills $44.50 an hour, with a minimum, plus overtime and double time on long days. Any fee FilmLA does not collect through the permit is paid to the service provider directly.",
        },
        {
          type: "paragraph",
          text: "In New York City, the Mayor's Office of Media and Entertainment charges a non-refundable $500 for each consecutive 14-day period of a project's permits, and a partial period counts as a full one. Its own example, a commercial shooting April 2 to 5, pays $500.",
        },
        {
          type: "paragraph",
          text: "Location fees, parking, police and fire officers and neighborhood notices vary by city and by property. Ask the local film office for its current fee list before you bid.",
        },
      ],
    },
    {
      id: "equipment",
      heading: "How much does camera gear add?",
      blocks: [
        {
          type: "paragraph",
          text: "Rental houses set their own prices and change them often, so treat these as examples, not rates. MKE Production Rental lists an ARRI ALEXA Mini LF camera kit at $1,695 for one day, $3,390 for up to three days and $5,085 for up to seven. Its kit includes the body, mount, media, viewfinder and batteries, and no lenses. Lensrentals lists the ALEXA Mini LF body at $2,270 for a seven-day rental.",
        },
        {
          type: "paragraph",
          text: "Lenses, lighting, grip, sound, monitors and camera support are separate lines, and so is the truck that carries them. Ask each house for a package quote for your exact days.",
        },
      ],
    },
    {
      id: "non-union-shoots",
      heading: "What about a non-union or smaller shoot?",
      blocks: [
        {
          type: "paragraph",
          text: "Union scale does not bind a non-union job, and freelance day rates there are set job by job. For a sense of what people in these roles earn over a year, the U.S. Bureau of Labor Statistics reports May 2025 median annual wages of $74,990 for camera operators, $75,420 for film and video editors and $90,360 for producers and directors.",
        },
        {
          type: "paragraph",
          text: "Those are yearly wages for employed workers, not freelance day rates, so do not divide them into a day rate for a bid. Union scale is still a useful reference for a non-union bid, because it is public, current and broken out by position.",
        },
      ],
    },
    {
      id: "production-vs-media",
      heading: "Is airtime part of what a commercial costs?",
      blocks: [
        {
          type: "paragraph",
          text: "No. Production cost is what it takes to make the spot. Media is what it costs to run it, and it is bought separately, usually by the client or its media agency. The two get mixed up because the biggest numbers in the news are media prices.",
        },
        {
          type: "paragraph",
          text: "FOX Sports reported in February 2025 that demand pushed 30-second spots in that year's Super Bowl to a record $8 million, and in some cases more. None of that is production cost.",
        },
      ],
    },
    {
      id: "before-you-quote",
      heading: "Checklist before you put a number on a commercial",
      blocks: [
        {
          type: "checklist",
          title: "Confirm before the estimate goes out",
          items: [
            "Count shoot, prep, scout and wrap days separately.",
            "Set the expected length of each shoot day and price the overtime past eight hours.",
            "Decide union or non-union for crew, director and talent, and pull the current rate sheets.",
            "List every crew position, not only department heads.",
            "Price talent sessions, then use fees from the client's media plan.",
            "Get permit, location and city service fees from the local film office.",
            "Get package quotes for camera, lenses, lighting and grip for the exact days.",
            "Add fringes, payroll taxes and the payroll company's fee from your payroll provider.",
            "Add insurance, post, music and every deliverable.",
            "Keep media buying out of the production estimate.",
          ],
        },
      ],
    },
  ],
  faqs: [
    {
      question: "How much does a 30-second commercial cost to make?",
      answer:
        "It depends on days, crew, talent and post more than on the length of the spot. As a floor, a director and 16-person union crew for one 10-hour day in Los Angeles cost about $16,100 at DGA and IATSE-AICP minimums, before fringes, gear, locations, post and usage. The DGA rate sheet counts a commercial from an AICP company as low budget at or under $150,000 in production costs per shoot day.",
    },
    {
      question: "Is union scale what crew actually get paid?",
      answer:
        "Scale is the minimum. Crew can negotiate more, and the DGA rate sheet reminds members that no one may waive or defer any part of the minimum. Use scale as the floor of a union bid, not as the rate a crew you have not booked will accept.",
    },
    {
      question: "Does the cost of a commercial include airtime?",
      answer:
        "No. Production cost covers making the spot. Media, the cost of running it on TV, streaming or social, is bought separately, usually by the client or its media agency.",
    },
    {
      question: "Why do actor costs continue after the shoot?",
      answer:
        "A SAG-AFTRA session fee pays for the day's work. Use fees, holding fees and residuals pay for the spot running, so they depend on the media plan and keep coming while the spot airs. A talent payroll company can price them from the plan.",
    },
    {
      question: "Can I use these numbers as a quote?",
      answer:
        "No. They are public minimums and list prices, added up as worked examples. A quote needs the real crew, days, gear, locations, talent plan and post for one job. Rates also change on set dates, so check each source before you bid.",
    },
  ],
  related: [
    "video-usage-rights-and-buyouts",
    "video-production-brief-questions",
    "film-crew-positions",
    "commercial-pre-production-timeline",
  ],
  productNote:
    "Production Engine turns a brief into estimate line items priced on your own rate card, saves the assumptions with the estimate, and turns the option a client approves into the project budget.",
  featureSlug: "production-estimating-software",
  estimatorPrompt:
    "These are public minimums, not a price for your job. See how the estimator prices a whole shoot: sample estimates from real briefs, each with three line-itemed versions of the budget, Minimum, Right and Premium.",
  sources: [
    {
      title: "Commercial Agreement Minimum Salary Schedule",
      publisher: "Directors Guild of America",
      url: "https://edge.sitecorecloud.io/directorsguf4d4-dga2c79-dgaprod1615-f6e3/media/Files/Contracts/Commercial/DGACommercialRates2026_251111.pdf",
      dated: "Effective December 1, 2025 to November 30, 2026",
      checked: "2026-12-03",
    },
    {
      title: "DGA Rate Cards 2026 to 2027",
      publisher: "Directors Guild of America",
      url: "https://www.dga.org/Contracts/Rates-2026-to-2027",
      dated: "Links the Commercial Rate Card 2026 cited above",
      checked: "2026-12-03",
    },
    {
      title: "2025 IATSE-AICP Commercial Production Agreement and NEC Appendix Wage Charts",
      publisher: "IATSE and AICP, posted by ICG Local 600",
      url: "https://www.icg600.com/sites/default/files/2025-12/2025-2028-IATSE-AICP-Commerical-Production-Agreement-%5BWAGE-CHARTS%5D.pdf",
      dated: "Los Angeles County rates effective October 1, 2026",
      checked: "2026-12-03",
    },
    {
      title: "Member Cheat Sheet: Commercials Contract",
      publisher: "SAG-AFTRA",
      url: "https://www.sagaftra.org/sites/default/files/2026-05/Member%20Tips%20and%20Tools%20-%20Commercials%20Cheat%20Sheet%202026-2027.pdf",
      dated: "April 1, 2026 to March 31, 2027",
      checked: "2026-12-03",
    },
    {
      title: "FilmLA Basic Fees List",
      publisher: "FilmLA",
      url: "https://info.filmla.com/filming-related-fees/filmla-basic-fees-list",
      dated: "Last published November 11, 2025",
      checked: "2026-12-03",
    },
    {
      title: "When a Permit is Required and Fee Info",
      publisher: "NYC Mayor's Office of Media and Entertainment",
      url: "https://www.nyc.gov/site/mome/permits/when-permit-required.page",
      dated: "No date shown on the page",
      checked: "2026-12-03",
    },
    {
      title: "ARRI ALEXA Mini LF Camera Kit",
      publisher: "MKE Production Rental",
      url: "https://www.mkeproductionrental.com/alexa-mini-lf/",
      dated: "Live price list, no date shown",
      checked: "2026-12-03",
    },
    {
      title: "ARRI ALEXA Mini LF Body",
      publisher: "Lensrentals",
      url: "https://www.lensrentals.com/rent/arri-alexa-mini-lf-body",
      dated: "Live price list, no date shown",
      checked: "2026-12-03",
    },
    {
      title: "Film and Video Editors and Camera Operators, Occupational Outlook Handbook",
      publisher: "U.S. Bureau of Labor Statistics",
      url: "https://www.bls.gov/ooh/media-and-communication/film-and-video-editors-and-camera-operators.htm",
      dated: "May 2025 wage data",
      checked: "2026-12-03",
    },
    {
      title: "Producers and Directors, Occupational Outlook Handbook",
      publisher: "U.S. Bureau of Labor Statistics",
      url: "https://www.bls.gov/ooh/entertainment-and-sports/producers-and-directors.htm",
      dated: "May 2025 wage data",
      checked: "2026-12-03",
    },
    {
      title: "How much do Super Bowl TV ads cost?",
      publisher: "FOX Sports",
      url: "https://www.foxsports.com/stories/nfl/how-much-do-super-bowl-tv-ads-cost",
      dated: "Updated February 6, 2025",
      checked: "2026-12-03",
    },
  ],
};

export default article;
