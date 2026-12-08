import type { HandbookArticle } from "../types";

const article: HandbookArticle = {
  slug: "certificate-of-insurance-for-film-shoots",
  stage: "Prep",
  metaTitle: "Certificate of Insurance for Film Shoots: COI Guide",
  description:
    "What a film production COI says, who asks for one, how to read it, how to request it from your broker, and why locations and permit offices reject them.",
  title: "Certificate of insurance for film shoots: what a COI says and who needs one",
  dek: "A certificate of insurance (COI) is a one-page document your broker issues to show that a production carries coverage. Locations, permit offices, rental houses and stages ask for it before you shoot, and they check the names, the policy dates and the additional insured wording.",
  searchIntents: [
    "certificate of insurance for film shoot",
    "film production COI",
    "additional insured certificate for filming location",
    "production insurance for commercial shoot",
    "what is a COI in film",
  ],
  updated: "2026-12-02",
  sections: [
    {
      id: "what-is-a-coi-for-a-film-shoot",
      heading: "What is a certificate of insurance for a film shoot?",
      blocks: [
        {
          type: "paragraph",
          text: "A COI is proof that a policy exists. Your broker or carrier issues it, and you hand it to whoever needs comfort before you roll: a property owner, a city permit office, a rental house, a stage. It lists who is insured, what kind of coverage you carry, the policy dates and the limits, and it names the person or company receiving it.",
        },
        {
          type: "paragraph",
          text: "In the US, liability certificates are most often issued on a standard form published by ACORD, the insurance industry's standards body. You will usually see it called an ACORD 25. Brokers fill it in from their own systems, so you never type one up yourself.",
        },
        {
          type: "note",
          label: "What a COI is not",
          text: "A COI is evidence of coverage, not the policy. It does not add coverage, change coverage or extend coverage. If the certificate says one thing and the policy says another, the policy wins. That is why requesters care about endorsements, and why a certificate alone does not fix a coverage gap.",
        },
        {
          type: "paragraph",
          text: "Treat the COI as a prep deliverable, like a permit or a location release. It has a lead time, an owner and a deadline, and it belongs in the job folder before anyone asks where it is.",
        },
      ],
    },
    {
      id: "who-asks-for-a-film-production-coi",
      heading: "Who asks for a COI on a shoot, and when?",
      blocks: [
        {
          type: "paragraph",
          text: "Almost everyone who lends you a space, a vehicle or a piece of gear. The request usually arrives late in prep, so ask early and collect the requirements from each party in one pass.",
        },
        {
          type: "table",
          caption: "Common COI requesters and what they usually want",
          columns: ["Who asks", "Why they ask", "When it is usually due"],
          rows: [
            [
              "Location owner or manager",
              "To be protected if someone is hurt or the property is damaged. Often wants to be named as an additional insured.",
              "Before the location agreement is signed or before access",
            ],
            [
              "City, county or film office",
              "A permit condition. Many permit offices name the city as an additional insured.",
              "With the permit application or before the permit is issued",
            ],
            [
              "Rental house",
              "To release equipment against your coverage for rented gear.",
              "Before pickup, and often before the first rental of a new account",
            ],
            [
              "Stage or studio",
              "Liability for the building, the crew and the build.",
              "Before the booking is confirmed or before load in",
            ],
            [
              "Client or agency",
              "Contract requirement, often listing their own entities as additional insureds.",
              "At contract signing or before the first shoot day",
            ],
            [
              "Vendors such as vehicle, drone or specialty operators",
              "To confirm who covers what when their people or equipment work under your production.",
              "Before the day they work",
            ],
          ],
        },
        {
          type: "paragraph",
          text: "The contract, permit or location agreement states what each requester needs. Read those requirements yourself. Do not assume the last job's certificate will satisfy this one.",
        },
      ],
    },
    {
      id: "what-goes-on-a-coi",
      heading: "What goes on a production COI, and what do they check?",
      blocks: [
        {
          type: "paragraph",
          text: "Requesters scan a certificate for a short list of fields. Most rejections come from a mismatch in one of them. Use this table when you review a certificate before you forward it.",
        },
        {
          type: "table",
          caption: "Fields on a production COI and what the requester checks",
          columns: ["Field", "What it says", "What the requester checks"],
          rows: [
            [
              "Named insured",
              "The company or entity that holds the policy.",
              "That it matches the production company on your contract or permit, spelled the same way.",
            ],
            [
              "Certificate holder",
              "The person or company receiving the certificate.",
              "That it names them correctly. A holder is not automatically an additional insured.",
            ],
            [
              "Additional insured wording",
              "The parties added to the liability policy by endorsement, often with the shoot or location described.",
              "That their exact legal name appears and that it ties to your operations or the shoot location.",
            ],
            [
              "General liability",
              "Coverage for injury to other people and damage to their property.",
              "That it is in force and meets the limits the contract or permit names.",
            ],
            [
              "Hired and non-owned auto",
              "Liability when the production uses rented, borrowed or crew-owned vehicles.",
              "That it appears if vehicles are involved, and meets the limits named.",
            ],
            [
              "Rented or owned equipment",
              "Coverage for the gear on the shoot, including rented gear.",
              "That the coverage exists and that the rental house is named where it requires it.",
            ],
            [
              "Workers compensation",
              "Coverage for employees injured on the job, set by each state.",
              "That the state and the entity match who is paying the crew.",
            ],
            [
              "Policy dates",
              "The effective and expiration dates for each policy.",
              "That every shoot day, and any prep or load out day on the property, falls inside them.",
            ],
            [
              "Waiver of subrogation",
              "The insurer gives up the right to recover its payout from the requester.",
              "That it is shown if the contract asks for it.",
            ],
          ],
        },
        {
          type: "note",
          label: "Limits",
          text: "Do not guess at limits. Use the limits the contract or permit names, and give that number to your broker in writing. If a requester's limits are higher than your policy carries, tell your broker early, because that can change the policy and the lead time.",
        },
      ],
    },
    {
      id: "short-term-package-vs-annual-policy",
      heading: "Short-term production package or annual policy: what is the difference?",
      blocks: [
        {
          type: "paragraph",
          text: "Both can produce a COI. The difference is how the coverage is bought and what it covers.",
        },
        {
          type: "list",
          items: [
            "A short-term production package is written for one job or a short run of jobs. It carries the dates of the shoot, and the certificate shows those dates. It is common for a one-off commercial or when the production company has no standing policy.",
            "An annual policy covers the company's work across a full year. It suits a company that shoots often. You can request a certificate for each job, naming that job's location or client as additional insured.",
            "Some companies carry an annual policy and buy extra coverage for a specific job, such as a larger limit a client requires, or an endorsement for aerial or special effects work.",
          ],
        },
        {
          type: "paragraph",
          text: "Annual policies and packages differ in exclusions, in what they require you to report, and in how they handle things like drones, stunts, firearms, special effects and animals. Ask your broker to confirm in writing that your actual scope is covered, not just that a certificate can be issued. A clean certificate for a policy that excludes your shoot day activity helps nobody.",
        },
      ],
    },
    {
      id: "how-to-request-a-coi-from-your-broker",
      heading: "How do you request a COI, and how much lead time does it take?",
      blocks: [
        {
          type: "paragraph",
          text: "Send the request to your broker, not to the carrier. Brokers issue the certificate from the policy and can add the endorsement a requester asks for. The more complete your request, the fewer rounds it takes.",
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Collect the written insurance requirements from the contract, permit or location agreement.",
            "Send the broker the exact legal name and mailing address of each certificate holder and each additional insured.",
            "Give the broker the production name, shoot dates, shoot address and any prep or strike days.",
            "List anything unusual: drones, stunts, firearms, special effects, water, animals, minors, rigging, or work above ground.",
            "Ask for the certificate and, where the requester demands it, a copy of the additional insured endorsement.",
            "Read the certificate against the table above before you forward it.",
          ],
        },
        {
          type: "paragraph",
          text: "A basic certificate for an existing policy can often come back the same day or the next business day. A certificate with custom wording or a new endorsement takes longer, and a specialty endorsement can take more than a week. Hazardous work can take longer still, because the carrier has to review it. Your broker sets the real timeline, so ask on the first call and build it into the schedule.",
        },
        {
          type: "paragraph",
          text: "Send requests during prep, not the night before. Permit offices and locations often need days to review a certificate, and a rejection on shoot week costs you the time you would have used to fix it.",
        },
      ],
    },
    {
      id: "why-cois-get-rejected",
      heading: "Why do locations and permit offices reject COIs?",
      blocks: [
        {
          type: "paragraph",
          text: "The common causes are small, and almost all of them are avoidable. Check for these before you send.",
        },
        {
          type: "list",
          items: [
            "The additional insured name is wrong or missing. A trade name or an old company name will not pass.",
            "The named insured does not match the entity on the contract or permit.",
            "The certificate holder is wrong or blank.",
            "The limits fall short of what the contract or permit names.",
            "A policy expires before, or during, the shoot or the permit window.",
            "The certificate lists the coverage but not the endorsement, so the requester cannot see that they are an additional insured.",
            "A required coverage is missing, such as hired and non-owned auto when you are renting vehicles, or workers compensation for a state where you are paying crew.",
            "The certificate is for the wrong location, wrong job, or wrong dates.",
            "A requested waiver of subrogation is not shown.",
          ],
        },
        {
          type: "paragraph",
          text: "When a certificate gets rejected, ask the requester for the exact reason in writing, then send that to your broker. Do not edit a certificate yourself. Only the broker or carrier may reissue it.",
        },
      ],
    },
    {
      id: "coi-checklist-before-every-shoot",
      heading: "What should you check on the COI before every shoot?",
      blocks: [
        {
          type: "paragraph",
          text: "Run this list for every job, even when you shot for the same client last month. Requirements change from job to job, and so do policy dates.",
        },
        {
          type: "checklist",
          title: "COI checklist",
          items: [
            "Pulled the insurance requirements from the contract, permit and each location agreement.",
            "Written down the limits each document names, and told the broker.",
            "Confirmed the exact legal names and addresses of every certificate holder and additional insured.",
            "Told the broker about drones, stunts, firearms, special effects, animals, minors and rigging.",
            "Requested the certificates with enough lead time for the broker and the requester.",
            "Checked the named insured matches the production company on the contract.",
            "Confirmed the policy dates cover every prep, shoot and strike day.",
            "Confirmed general liability, hired and non-owned auto, equipment and workers compensation are shown where required.",
            "Confirmed any additional insured endorsement or waiver of subrogation was added, not just promised.",
            "Sent each certificate to the right person and got a reply saying they received it.",
            "Filed every certificate in the job folder and logged the requester, the date sent and the expiry.",
            "Brought a copy to set in case the location or permit contact asks for it.",
          ],
        },
        {
          type: "note",
          label: "General information only",
          text: "This page is general information, not insurance or legal advice. Requirements differ by state, city, carrier and contract. Confirm what your production needs with a licensed insurance broker.",
        },
      ],
    },
  ],
  faqs: [
    {
      question: "Is a certificate holder the same as an additional insured?",
      answer:
        "No. A certificate holder is the party the certificate is addressed to. An additional insured is a party added to the liability policy by endorsement. A requester who needs to be an additional insured must see that wording on the certificate and, often, a copy of the endorsement itself.",
    },
    {
      question: "Does a one-day shoot need a COI?",
      answer:
        "Usually yes, if you use a location, a permit, rented gear or a stage. The length of the shoot does not matter much. The requester decides, and the contract, location agreement or permit will say. Ask early in prep so you are not chasing a certificate the night before.",
    },
    {
      question: "Can I use my own COI from last year?",
      answer:
        "Only if the policy dates still cover the shoot and the names, locations and requirements still match. Most requesters want a certificate issued for the specific job and holder. Ask your broker to issue a fresh one rather than forwarding an old file.",
    },
    {
      question: "Who pays for the insurance on a commercial shoot?",
      answer:
        "That depends on the contract. Some clients require the production company to carry coverage and name the client. Others supply their own coverage or add requirements to the bid. Read the agreement, ask in the bid stage who carries what, and confirm with your broker before the job is awarded.",
    },
    {
      question: "What if the location wants coverage my policy does not have?",
      answer:
        "Tell your broker right away. They can often add an endorsement or raise a limit, but it takes time and the carrier may say no. If the answer is no, you may need to change the location, the scope of work or the requirement in writing with the owner.",
    },
  ],
  related: [
    "commercial-pre-production-timeline",
    "video-production-brief-questions",
    "how-to-make-a-call-sheet",
  ],
  productNote:
    "Production Engine tracks COI requests and COI records for each production, so a missing certificate shows up before the shoot day instead of on it.",
  featureSlug: "crew-management-software",
};

export default article;
