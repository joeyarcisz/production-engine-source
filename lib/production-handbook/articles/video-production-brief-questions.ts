import type { HandbookArticle } from "../types";

const article: HandbookArticle = {
  slug: "video-production-brief-questions",
  stage: "Before the bid",
  metaTitle: "Video Production Brief Questions and Template",
  description:
    "The questions a video production brief should answer, which answers move the quote most, the red flags to catch, and a one-page brief checklist.",
  title: "Video production brief questions: what to ask and what to write down",
  dek: "A good video brief answers seven things: the goal and audience, the deliverables, where the video will run, the creative direction, the talent and locations, the dates, and the budget and approvals. Whoever writes the brief and whoever runs the first call can use the same list.",
  searchIntents: [
    "video production questions to ask",
    "video production brief template",
    "what to include in a video brief",
    "questions to ask a video production company",
    "video brief checklist",
  ],
  updated: "2026-12-02",
  sections: [
    {
      id: "why-the-brief-decides-the-quote",
      heading: "Why does the brief decide the quote?",
      blocks: [
        {
          type: "paragraph",
          text: "A quote is a set of assumptions with a total at the bottom. The brief supplies the assumptions. If the brief says one hero film and two cutdowns, the producer prices one edit and two versions. If it says nothing about versions, the producer either guesses or asks. Guessing is how a quote lands far from what you expected, in either direction.",
        },
        {
          type: "paragraph",
          text: "Clients feel this from the outside as quotes that do not compare. Three companies get the same two-line request and return three different scopes, and nobody can say which one is cheapest because they are pricing different jobs. A brief that fixes the scope makes the numbers comparable and makes the first call shorter.",
        },
        {
          type: "paragraph",
          text: "Producers feel it from the inside. Every unanswered question is either a line item padded for safety or a risk you carry into the job. A producer who can ask the questions below in the first 30 minutes can usually tell whether the brief is ready to price or still open. When a brief is open, ask the production company for a range with its assumptions written down instead of a single number.",
        },
        {
          type: "note",
          label: "Rule of thumb",
          text: "You do not need every answer before you talk. You need to know which answers you are missing and say so in writing. An honest 'we do not know yet' is more useful than a confident guess.",
        },
      ],
    },
    {
      id: "goal-audience-and-deliverables",
      heading: "What should a video brief say about the goal, the audience and the deliverables?",
      blocks: [
        {
          type: "paragraph",
          text: "Start with why the video exists and who has to act on it. Then list every file you expect back. Deliverables are where most scope hides, so be specific: a producer reading 'a few cutdowns' cannot price it.",
        },
        {
          type: "table",
          caption: "Goal and audience",
          columns: ["Question", "Why the producer asks"],
          rows: [
            [
              "What should the viewer think, feel or do after watching?",
              "Sets the story and decides what the edit has to prove.",
            ],
            [
              "Who is the audience, and where are they when they watch?",
              "A lobby screen, a phone feed and a sales call call for different pacing and framing.",
            ],
            [
              "How will you judge whether it worked?",
              "Keeps the review rounds tied to the goal instead of to taste.",
            ],
            [
              "Is there a single message, or several that compete?",
              "Competing messages usually mean more than one video.",
            ],
          ],
        },
        {
          type: "table",
          caption: "Deliverables, lengths, formats and versions",
          columns: ["Question", "Why the producer asks"],
          rows: [
            [
              "What is the main film, and how long should it run?",
              "Length drives edit time, music and sound work.",
            ],
            [
              "How many cutdowns, and at what lengths?",
              "Each cutdown is an edit, a review and a delivery, not a free export.",
            ],
            [
              "Which aspect ratios do you need (for example 16:9, 9:16, 1:1 or 4:5)?",
              "Several ratios change how the shoot is framed, not only how the edit is exported.",
            ],
            [
              "Do you need captions, subtitles or other languages?",
              "Adds transcription, timing, translation review and approvals.",
            ],
            [
              "Are the versions simple trims, or do they swap products, markets or legal text?",
              "Real variants are editorial and finishing work.",
            ],
            [
              "Do you want stills, behind-the-scenes clips or raw footage as well?",
              "Each is a separate shoot task or a separate rights conversation.",
            ],
            [
              "How many rounds of review do you expect?",
              "Sets the revision allowance the quote can state.",
            ],
          ],
        },
      ],
    },
    {
      id: "where-it-will-run-and-creative-direction",
      heading: "Where will it run, and how locked is the creative?",
      blocks: [
        {
          type: "paragraph",
          text: "Where the video runs decides who has to be paid and cleared for it, and how long. Creative status decides whether the producer can price a defined job or has to help you define it first.",
        },
        {
          type: "checklist",
          title: "Where it runs and for how long",
          items: [
            "Channels: your own website and organic social, paid social, broadcast or streaming ads, in-store or out-of-home screens, events, internal use only.",
            "Paid media: will money be spent to push it, and is that decided or only possible?",
            "Term: how long you need to run it, and what happens when that ends.",
            "Geography: local, regional, national or international.",
            "Exclusivity: any category or competitor restrictions you need, or that talent will ask for.",
            "Raw footage and project files: do you expect to own or receive them, and for what use.",
          ],
        },
        {
          type: "paragraph",
          text: "These answers feed usage and buyout conversations for talent, music and other licensed material. Ask for them early, because a plan to run the video as a paid ad later is much cheaper to clear at the start than after the shoot.",
        },
        {
          type: "checklist",
          title: "Creative direction and references",
          items: [
            "Status: finished script or storyboard, outline or treatment, direction only, or nothing written yet.",
            "Two or three references, and what you like about each (the casting, the camera work, the pacing, the music, the graphics).",
            "Anything the video must say, show or avoid, including product claims that need sign-off.",
            "Tone and look in plain words, plus one thing it should not feel like.",
            "Whether the idea can still change, and who can change it.",
            "Brand guidelines, logos, fonts and any existing footage or assets to work from.",
          ],
        },
        {
          type: "note",
          label: "Watch the references",
          text: "A reference film shot with a large crew, a built set and heavy visual effects tells the producer what you want it to feel like. It also tells them what it may cost. Say which parts of the reference matter and which are only inspiration.",
        },
      ],
    },
    {
      id: "talent-locations-schedule-and-budget",
      heading: "What should it say about talent, locations, dates, budget and approvals?",
      blocks: [
        {
          type: "paragraph",
          text: "These three groups turn an idea into a production plan: talent and locations, schedule, and budget and approvals. They are also where a brief most often goes quiet.",
        },
        {
          type: "table",
          caption: "Talent, locations and logistics",
          columns: ["Question", "Why it matters"],
          rows: [
            [
              "Who appears on camera: actors, your employees, customers, creators, public figures, children, animals?",
              "Each group has its own casting, release, payment and safety needs.",
            ],
            [
              "Does anyone supply their own talent, or does the production company cast?",
              "Changes casting time, fees and who holds the releases.",
            ],
            [
              "How many locations, in which city or market?",
              "Moves between locations cost time, and travel changes crew and equipment sourcing.",
            ],
            [
              "Are locations chosen, controlled and permitted, or only assumed?",
              "A free location still needs access, insurance, permits where required, power, parking and sound control.",
            ],
            [
              "Any restrictions on hours, noise, signage, drones, vehicles or public space?",
              "These add permits, safety planning and sometimes insurance requirements.",
            ],
          ],
        },
        {
          type: "table",
          caption: "Schedule and decision dates",
          columns: ["Question", "Why it matters"],
          rows: [
            [
              "What is the delivery date, and what is behind it?",
              "A date tied to an event or media buy is fixed. A date that is a preference can move.",
            ],
            [
              "When can you shoot, and which days are fixed?",
              "Crew, talent and locations book against real dates.",
            ],
            [
              "When will you approve the script, casting and locations?",
              "Late decisions compress prep and cost more.",
            ],
            [
              "How long will each review take on your side?",
              "Review time belongs in the schedule, or the post schedule fails first.",
            ],
          ],
        },
        {
          type: "table",
          caption: "Budget range and approvals",
          columns: ["Question", "Why it matters"],
          rows: [
            [
              "Is there a set budget or a range, and is it approved?",
              "Tells the producer whether to design to a number or explore options, and lets them say what fits instead of pitching what does not.",
            ],
            [
              "Who approves spend, and who can approve a change in cost?",
              "A buyer who cannot approve a change stalls the job when one comes up.",
            ],
            [
              "Is usage already budgeted, such as paid media, a longer term or more territories?",
              "Wider usage adds talent and music costs. If it is not in the budget, the plan has to change.",
            ],
            [
              "Are there cost rules, such as a required triple bid or an approved vendor list?",
              "These decide who can bid and how long the quote takes.",
            ],
            [
              "Who approves the creative and the final delivery?",
              "Unnamed approvers are the main source of late changes.",
            ],
            [
              "Who owns legal and rights review?",
              "Claims, releases and music clearance need a named owner.",
            ],
            [
              "Are there vendor onboarding, purchase order or payment terms the producer should know?",
              "Affects deposits, cash flow and start dates.",
            ],
          ],
        },
      ],
    },
    {
      id: "answers-that-change-the-price-most",
      heading: "Which answers change the price the most?",
      blocks: [
        {
          type: "paragraph",
          text: "Not every answer moves the quote equally. Most of the cost swing comes from a short list. If you are the client, spend your time on these. If you are the producer, confirm these first.",
        },
        {
          type: "table",
          caption: "Answers that move the quote, and why",
          columns: ["Answer", "What it changes"],
          rows: [
            [
              "Number of versions, ratios, languages and caption sets",
              "Every one multiplies edit, finishing, review and delivery work. 'Just cutdowns' is the most common underestimate.",
            ],
            [
              "Where it runs, for how long and in which territories",
              "Paid media, broadcast and national or longer use change talent and music costs and the legal review.",
            ],
            [
              "Who is on camera",
              "Professional actors, public figures, minors and animals each bring casting, payment, usage and safety requirements.",
            ],
            [
              "Number of shoot days and locations",
              "Days and company moves drive crew, equipment, travel and overtime exposure.",
            ],
            [
              "Locked creative versus open concept",
              "A locked script can be priced firmly. An open concept needs development time first or a range with assumptions.",
            ],
            [
              "Post complexity",
              "Plain editing, motion graphics, visual effects and a full sound mix are very different jobs.",
            ],
            [
              "Schedule compression",
              "Short prep and rush post limit crew availability and can add premium labor.",
            ],
            [
              "Approval chain",
              "More approvers and unconsolidated feedback mean more revision rounds.",
            ],
          ],
        },
        {
          type: "paragraph",
          text: "If one of these is unknown, the honest response is a range that names the assumption, not a single number. A producer who quotes a firm price against an unknown is either padding it or planning to change it later.",
        },
      ],
    },
    {
      id: "red-flags-in-a-brief",
      heading: "What are the red flags in a video brief?",
      blocks: [
        {
          type: "paragraph",
          text: "A red flag is not a reason to walk away. It is a question to ask before a number goes out. These are the ones working producers catch.",
        },
        {
          type: "list",
          items: [
            "Many deliverables described as 'just cutdowns' or 'quick versions' with no count, lengths or ratios.",
            "A premium reference with no budget, or a request for a price with no budget conversation.",
            "A free or 'friend of the company' location with no word on who controls it, what it needs for permits and insurance, or when it is available.",
            "No named approvers, or a buyer who cannot approve the budget or a change in cost.",
            "Usage described late or vaguely, such as 'wherever we need it' or 'forever'.",
            "A rush date set before the creative is locked.",
            "A request for a fixed price while the concept is still undefined.",
            "Extensive unpaid creative work requested as part of the quote, such as a full treatment, storyboards or production design.",
            "Feedback from many people with no one consolidating it.",
          ],
        },
        {
          type: "paragraph",
          text: "When you see two or three of these together, say so. Ask for a range with the assumptions written down instead of a single number. On a large or unclear job, some production companies charge for a short scoping phase before they quote, and that is normal. Either way, it protects both sides from a quote that cannot hold.",
        },
      ],
    },
    {
      id: "what-the-production-company-should-send-back",
      heading: "What should the production company send back after the first call?",
      blocks: [
        {
          type: "paragraph",
          text: "Send a written scope summary within a day or two of the call, before the full quote. It is short, it is in plain language, and the client can correct it in minutes. It stops two people from walking away with different jobs in their heads.",
        },
        {
          type: "checklist",
          title: "A written scope summary includes",
          items: [
            "The goal and audience, in one or two sentences, as you understood them.",
            "The deliverables as a list: main film, cutdowns, lengths, ratios, captions, languages.",
            "Where and for how long it will run, as stated.",
            "Shoot days, locations, who is on camera and where the footage will be captured.",
            "The schedule: shoot window, review windows, delivery date.",
            "Who approves what, as named on the call.",
            "Assumptions: what you are pricing as if true, such as a locked script, one location or two review rounds.",
            "Exclusions: what is not included, so no one assumes it is.",
            "Open questions, each with an owner and a date the answer is needed.",
            "What comes next: a quote, or a range with its assumptions written down.",
          ],
        },
        {
          type: "note",
          label: "Why assumptions matter",
          text: "If a client changes an assumption later, such as adding a version or a location, the summary shows exactly what changed and gives you a clear basis to discuss cost. That works only if the client saw it and agreed before the quote.",
        },
      ],
    },
    {
      id: "one-page-brief-template",
      heading: "What does a one-page video brief template look like?",
      blocks: [
        {
          type: "paragraph",
          text: "Copy this into a document and fill in what you know. Write 'unknown' next to anything you cannot answer yet. That one word is useful to a producer.",
        },
        {
          type: "checklist",
          title: "One-page video brief",
          items: [
            "Project name, company and a named contact.",
            "Goal: what the viewer should think, feel or do.",
            "Audience: who they are and where they will watch.",
            "Main deliverable: format and length.",
            "Cutdowns and versions: count, lengths, ratios.",
            "Captions and languages: which, and who approves the text.",
            "Where it will run: channels, paid or organic, term, geography, exclusivity.",
            "Creative status: script, outline, direction only or open.",
            "References: two or three links, with what you like in each.",
            "Must say, must show, must avoid, including claims needing sign-off.",
            "On camera: who appears, and who supplies them.",
            "Locations: how many, which market, and who controls each.",
            "Key dates: shoot window, review windows, delivery date and what drives it.",
            "Budget: approved, estimated, capped or unknown, with a range if you can share one.",
            "Approvers: creative, budget and cost changes, legal and rights, final delivery.",
            "Existing assets: logos, brand guidelines, footage, music, scripts.",
            "Note anything unusual, such as a public figure on camera, a hard out time, a location with restrictions, or someone who must approve on set.",
          ],
        },
      ],
    },
  ],
  faqs: [
    {
      question: "How long should a video brief be?",
      answer:
        "One page is enough to start a real conversation. A short brief that is specific beats a long one that is vague. Add attachments for references and brand assets, and put the open questions on the page so the producer knows what you have not decided yet.",
    },
    {
      question: "Do I have to share my budget with a production company?",
      answer:
        "You do not have to share a figure, but a range or a cap lets the producer design to what you can spend and tell you quickly if the idea does not fit. Without it, you get proposals at several levels of ambition that are hard to compare. Even a rough range helps.",
    },
    {
      question: "What if I do not know the answers yet?",
      answer:
        "Write 'unknown' and say who will decide and by when. A producer can work with a range based on stated assumptions, or, on a large or unclear job, charge for a short scoping phase to settle the open points. That is normal. Pretending to know usually costs more later than admitting you do not.",
    },
    {
      question: "Should I send a brief or just have a call?",
      answer:
        "Do both when you can. A short brief makes the call productive, and the call fills the gaps. If you start with a call, ask the producer to send back a written scope summary and correct it before any pricing.",
    },
    {
      question: "What questions should I ask a video production company?",
      answer:
        "Ask who will produce and direct your job, what the quote assumes about versions, review rounds and usage, what is not included, how changes are priced, and what they need from you and by when. Also ask to see work similar in scale to yours.",
    },
  ],
  related: [
    "video-usage-rights-and-buyouts",
    "change-orders-and-revision-rounds",
    "commercial-pre-production-timeline",
    "how-much-does-a-commercial-cost",
  ],
  productNote:
    "Production Engine's estimator turns a written job description into draft line items, assumptions and a total for each option, priced on your own rate card, for a producer to check before anything goes to the client.",
  featureSlug: "production-estimating-software",
};

export default article;
