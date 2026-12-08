import type { HandbookArticle } from "../types";

const article: HandbookArticle = {
  slug: "video-usage-rights-and-buyouts",
  stage: "Before the bid",
  metaTitle: "Video Usage Rights and Buyouts Explained",
  description:
    "Video usage rights explained for producers: media, term, territory and exclusivity, what a buyout covers, who owns raw footage, and how to write usage into a bid.",
  title: "Video usage rights and buyouts: what you are actually selling",
  dek: "Usage rights say where, how long and in what media a finished video can run. A buyout means those limits are removed or set very wide, usually for a higher price. Raw footage, talent, music and stock each carry their own rights, so each one needs its own line in the brief and the estimate.",
  searchIntents: [
    "video usage rights explained",
    "commercial usage rights buyout",
    "who owns the raw footage video production",
    "talent usage fees",
    "video buyout vs limited term license",
  ],
  updated: "2026-12-02",
  sections: [
    {
      id: "what-usage-means",
      heading: "What does usage mean in video production?",
      blocks: [
        {
          type: "paragraph",
          text: "Usage is the permission to show a finished piece in a defined way. It answers four questions: in what media, for how long, in what territory, and whether anyone else in the same category is shut out. The answers drive the price of nearly everything that is licensed rather than hired by the day, especially talent, music and stock.",
        },
        {
          type: "paragraph",
          text: "Production labor is usually priced on the work. Usage is priced on the value of the exposure. A spot that runs on a brand's own site for one season is a different purchase from the same spot running as paid media in every market for years, even though the shoot is identical.",
        },
        {
          type: "table",
          caption: "The four parts of a usage definition",
          columns: ["Part", "The question it answers", "Examples of how it gets written"],
          rows: [
            [
              "Media",
              "Where will the piece appear?",
              "Broadcast, cable, streaming and connected TV, paid social, organic social, brand website, cinema, out of home, in-store, trade show, internal only",
            ],
            [
              "Term",
              "For how long?",
              "A set number of weeks or months, a year, multiple years, or perpetual",
            ],
            [
              "Territory",
              "In which places?",
              "One market, national, a region, specific countries, worldwide",
            ],
            [
              "Exclusivity",
              "Who is blocked from doing similar work?",
              "A named category and a duration, such as talent who cannot appear for a competitor, or music a brand's competitors cannot license",
            ],
          ],
        },
        {
          type: "paragraph",
          text: "Paid versus organic matters inside the media line. Putting media spend behind a post that was cleared as organic is paid use, and it needs its own clearance. Say so in plain words in the brief.",
        },
      ],
    },
    {
      id: "separate-rights",
      heading: "Which rights are separate from the finished video?",
      blocks: [
        {
          type: "paragraph",
          text: "A client who buys the finished video has not bought everything inside it. Each ingredient is cleared on its own terms, and the narrowest one limits the whole piece. Before you promise broad use, check each row below.",
        },
        {
          type: "table",
          caption: "Rights that sit apart from the finished piece",
          columns: ["Right", "Who holds it", "What to confirm"],
          rows: [
            [
              "The footage and the production company's work",
              "Usually the production company until a contract transfers or licenses it",
              "Whether the client gets a license or ownership, and what is included beyond the final masters",
            ],
            [
              "On-camera talent",
              "The performer, through a release and an agreement tied to usage",
              "Media, term, territory and exclusivity in the talent agreement, and whether it matches the client's plan",
            ],
            [
              "Voiceover",
              "The performer, often with a separate session and use structure",
              "Same four parts, plus any cutdowns and versions",
            ],
            [
              "Music",
              "Publisher for the composition, label or owner for the recording, or a composer under a commission",
              "License scope for media, term and territory, and whether edits and cutdowns are allowed",
            ],
            [
              "Stock footage and imagery",
              "The stock provider or the original rights holder",
              "The license tier, the audience size it allows, and whether paid media is covered",
            ],
            [
              "Locations and property",
              "Owners and managers, plus the rights holders in any art, logos or architecture on screen",
              "Whether the location agreement allows commercial use of the images and for how long",
            ],
            [
              "Creator and influencer content",
              "The creator, usually through a contract with the brand or agency",
              "Posting rights, paid use, account permissions, edit rights and exclusivity",
            ],
          ],
        },
        {
          type: "note",
          label: "Rule of thumb",
          text: "The finished video can only be used as widely as its most limited ingredient allows. If the music license covers web and the client wants broadcast, the music is the problem, not the edit.",
        },
      ],
    },
    {
      id: "buyouts-terms-renewals",
      heading: "Buyout, limited term or renewal: how do they differ?",
      blocks: [
        {
          type: "paragraph",
          text: "A limited term grants use for a stated period, in stated media and places. A buyout removes the usage meter for the rights it covers. Usually that means the client does not owe further use payments for those rights. A buyout is not automatically everything, forever, everywhere. It covers what the agreement says it covers.",
        },
        {
          type: "list",
          items: [
            "Limited term: lower upfront cost, clear end date, and a renewal to negotiate if the piece keeps working. Best when the media plan is known and short.",
            "Buyout: higher upfront cost, no meter to track, no renewal calls. Best when the client truly needs open-ended use and wants cost certainty.",
            "Renewal or extension: the client keeps the piece running past the original term. Price it when you bid, or say that it will be quoted from the original terms, so it is not a surprise.",
            "Upgrade: the client adds media or territory later, such as moving from organic web to paid media. Treat it as a new purchase of rights, not a courtesy.",
          ],
        },
        {
          type: "paragraph",
          text: "When the client says they need all rights, everywhere, forever, do not refuse and do not just agree. Ask what the media plan actually is. Price the known channels now and offer a usage upgrade for the rest. That keeps the client from overpaying for rights they will never use, and keeps you from under-clearing the rights they will.",
        },
        {
          type: "paragraph",
          text: "Be careful with the word perpetual. It is a term, and it still has to be supported by every license underneath the piece. Many talent, music and stock agreements cannot give it, or cannot give it in every medium.",
        },
      ],
    },
    {
      id: "talent-usage-fees",
      heading: "How do talent usage fees work, including union talent?",
      blocks: [
        {
          type: "paragraph",
          text: "Talent in commercials is generally paid twice in concept: once for the session, and again for the use. Session payment covers the work on set. Use payment covers the right to run the piece in the agreed media, term and territory. A longer or wider plan means higher use payments, and an exclusivity request adds to the cost because the performer is giving up other work.",
        },
        {
          type: "paragraph",
          text: "For union performers, the SAG-AFTRA commercials contracts set the structure and the amounts for session payments and use payments, and they define how use is counted and renewed. The producer who signs as the signatory carries the obligation to pay correctly. Rates and rules change when contracts are renegotiated, so never quote from memory. Confirm current terms with a talent payroll company or the union before you bid.",
        },
        {
          type: "list",
          items: [
            "Get the client's media plan in writing before pricing talent.",
            "Ask the talent payroll company to price session and use against that plan.",
            "Write down when the use term starts. Contracts tie it to first air, first use or the session date, and union contracts set their own rule, so check which one applies.",
            "Keep a usage calendar. Using a performer after the term ends, or in media not cleared, creates claims.",
            "Non-union talent still works from a written agreement that states usage. Do not leave it to a handshake.",
          ],
        },
        {
          type: "note",
          label: "Not legal advice",
          text: "This page is general information for producers. It is not legal advice, and contracts vary by state, union and deal. Ask an entertainment attorney or your talent payroll company before you sign.",
        },
      ],
    },
    {
      id: "raw-footage-project-files",
      heading: "Who owns the raw footage and project files?",
      blocks: [
        {
          type: "paragraph",
          text: "It depends on the contract, and silence in the contract is the worst answer. The most common production company position is that the client receives the final masters, and raw footage and project files are excluded unless they are listed. Some clients, especially larger brands and agencies, require ownership of everything through a work-for-hire clause. Both positions are normal. What causes trouble is not stating which one applies.",
        },
        {
          type: "paragraph",
          text: "Raw footage is not a courtesy copy of the edit. It can hold unusable takes, scratch audio, licensed elements, talent and location material that was cleared only for the final, and your own creative work. Handing it over takes time, media, transfer and archive work, plus a rights review.",
        },
        {
          type: "table",
          caption: "Deliverables to name in the contract",
          columns: ["Item", "Common default", "What to settle in writing"],
          rows: [
            [
              "Final masters and approved versions",
              "Included",
              "Formats, lengths, cutdowns and captions",
            ],
            [
              "Selects or alternate takes",
              "Excluded unless listed",
              "Which ones, in what format, and whether they carry the same usage as the final",
            ],
            [
              "Camera originals and raw footage",
              "Excluded unless listed",
              "Whether delivered, for what fee, and what rights apply to material that was never in the final",
            ],
            [
              "Project and edit files",
              "Excluded unless listed",
              "Whether a hand-off is included, since they may contain licensed music, stock and plug-ins",
            ],
            [
              "Portfolio use by the production company",
              "Reserved after the piece is public",
              "Any confidentiality period or delayed release the client needs",
            ],
          ],
        },
      ],
    },
    {
      id: "creator-whitelisting",
      heading: "What is whitelisting, and how is creator content licensed?",
      blocks: [
        {
          type: "paragraph",
          text: "Whitelisting, sometimes called partnership or branded-content ads, is when a brand runs paid ads through a creator's own account, using their handle and audience trust. It is paid use and a separate purchase from the creator posting the content organically. A base creator fee usually covers making and posting the content. It does not automatically cover paid media, account access or the brand editing the piece.",
        },
        {
          type: "paragraph",
          text: "Do not price creator content without a usage matrix. Write down each of these before anyone agrees to a fee.",
        },
        {
          type: "list",
          items: [
            "Platforms and placements, including whether ads run from the brand's account or the creator's.",
            "Term and territory, and what happens when the term ends (takedown, renewal or archive).",
            "Edit rights: crops, captions, cutdowns, stills, translations and reshoots.",
            "Account permissions: who authorizes ad access, for how long, and how it is revoked.",
            "Exclusivity: the category, the named competitors, the length and the added fee.",
            "Disclosure: who writes it, who approves captions, and who is responsible for compliance. Check current FTC guidance on endorsements.",
            "Likeness and AI: name, image, voice or content used for synthetic media or AI training is outside any normal usage grant and needs separate written approval.",
          ],
        },
        {
          type: "paragraph",
          text: "If a production company scripts, directs and edits the piece with a creator as talent, the creator's simple posting agreement may no longer fit. Treat that job as a production with talent usage, not as a self-produced post.",
        },
      ],
    },
    {
      id: "write-usage-into-brief",
      heading: "How do you write usage into a brief and an estimate?",
      blocks: [
        {
          type: "paragraph",
          text: "Put usage in the brief as its own section, not inside a deliverables line. In the estimate, show usage and licensing as visible lines or labeled assumptions, so the client can see what the price assumes and what changing it would do.",
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Ask for the media plan. Get the channels, whether any are paid, the territories and the intended run length.",
            "State your assumption in the estimate: for example, organic web and social, one territory, one year.",
            "Itemize the rights that cost money: talent use, music, stock, locations, and any creator paid use.",
            "Mark anything unknown as an option with a usage upgrade price to follow, not as a quiet guess.",
            "Say what is not included: raw footage, project files, media beyond the plan, renewals.",
            "Note who tracks the term and who calls the renewal.",
          ],
        },
        {
          type: "paragraph",
          text: "A sentence that works in an estimate: the price covers the usage stated here. Any additional media, territory, term or exclusivity will be quoted as a separate change before it runs. That one line protects the client from an accidental overrun and protects you from an unpaid one.",
        },
      ],
    },
    {
      id: "usage-checklist",
      heading: "Usage rights checklist before you bid",
      blocks: [
        {
          type: "checklist",
          title: "Confirm before the estimate goes out",
          items: [
            "Write down the media, including whether any use is paid.",
            "Set the term with a start trigger and an end date, or state it as perpetual only if every license can support it.",
            "Name the territory.",
            "Set exclusivity as none, or define it by category, length and fee.",
            "Price talent use against the same plan, and use a talent payroll company for union work.",
            "Match voiceover, music and stock licenses to the media, term and territory.",
            "Confirm location and property agreements allow commercial use of the images.",
            "Include or exclude raw footage, selects and project files in writing.",
            "State portfolio rights and any confidentiality period.",
            "Add a usage matrix, a whitelisting decision and a likeness and AI line for creator content.",
            "Name the renewal and upgrade process, with an owner for the usage calendar.",
            "Have an attorney review the contract language that transfers ownership.",
          ],
        },
      ],
    },
  ],
  faqs: [
    {
      question: "What is the difference between a usage fee and a buyout?",
      answer:
        "A usage fee pays for use in stated media, term and territory, and is usually renewed or extended when the piece keeps running. A buyout pays once for the rights it covers, so the client does not owe more use payments for them. A buyout still has limits, so read what it actually names.",
    },
    {
      question: "Does paying for a video mean the client owns it?",
      answer:
        "Not automatically. Ownership depends on the contract. Some agreements assign copyright to the client, some license the finished video and keep ownership with the production company. Talent, music and stock inside the video are licensed separately either way, so ownership of the edit does not clear those.",
    },
    {
      question: "Can a client use a video on paid social if it was cleared for organic?",
      answer:
        "Not without clearing it. Paid media is paid use, even when it is just boosting a post. Talent, music, stock and any creator agreement may all need to be extended. Ask the client about paid plans at the brief stage and price the upgrade before it runs.",
    },
    {
      question: "Do I have to give the client the raw footage?",
      answer:
        "Only if your contract says so. Many production companies deliver final masters and approved versions and treat raw footage as an optional, separately priced hand-off. If a client requires it, settle the fee, the format and the rights in writing before the shoot, not at wrap.",
    },
    {
      question: "What happens if a commercial runs past its usage term?",
      answer:
        "Using talent or music beyond the cleared term creates a claim, and it can create penalties or additional payments. The signatory and the client can both be exposed. Track every term on a usage calendar, start renewal talks before the term ends, or take the piece down.",
    },
  ],
  related: [
    "video-production-brief-questions",
    "change-orders-and-revision-rounds",
    "ad-id-and-commercial-delivery-specs",
    "certificate-of-insurance-for-film-shoots",
  ],
};

export default article;
