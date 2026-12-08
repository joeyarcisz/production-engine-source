import type { HandbookArticle } from "../types";

const article: HandbookArticle = {
  slug: "commercial-pre-production-timeline",
  stage: "Prep",
  metaTitle: "Commercial Pre-Production Timeline and Checklist",
  description:
    "How long commercial pre-production takes by job size, what happens from award to shoot day, what a PPM covers, and a week-by-week prep checklist.",
  title: "Commercial pre-production timeline: from award to the first shoot day",
  dek: "Prep for a commercial usually runs 3 to 30 business days: 3 to 10 for a simple one-day shoot, 10 to 15 (2 to 3 weeks) for a mid-size job, and 15 to 30 (3 to 6 weeks) for a large one. Stunts, drones and heavy casting can push it longer. Order matters more than length: holds, casting and locations first, then the PPM, then the final week.",
  searchIntents: [
    "commercial pre-production timeline",
    "how long does pre-production take for a commercial",
    "pre-production checklist for a commercial",
    "what is a PPM",
    "commercial prep schedule",
  ],
  updated: "2026-12-02",
  sections: [
    {
      id: "how-long-does-prep-take",
      heading: "How long does pre-production take for a commercial?",
      blocks: [
        {
          type: "paragraph",
          text: "Prep runs from award (or the green light) to the first shoot day. For a small commercial it is 3 to 10 business days. For a mid-size job it is 10 to 15 business days, or 2 to 3 weeks. For a large multi-day or multi-location job it is 15 to 30 business days, or 3 to 6 weeks. Anything with a long outside lead time, such as aerial work, stunts, large casts, minors or animals, sets its own clock, and the rest of prep bends around it.",
        },
        {
          type: "paragraph",
          text: "The table below repeats those ranges and adds the meetings and documents each job size needs. The ranges are in business days. They assume the client approves things at a normal pace. Use them to sanity-check a schedule, then replace them with what your actual critical path says.",
        },
        {
          type: "table",
          caption: "Typical prep length by job size, with the meetings and documents each one needs",
          columns: ["Job size", "Typical prep", "Meetings", "Documents"],
          rows: [
            [
              "Small: one shoot day, one location or a stage, simple cast",
              "3 to 10 business days",
              "Kickoff, casting review if there is talent, one scout or prelight check, a short PPM",
              "Prep calendar, call sheet, crew list, insurance certificate if the venue asks, releases",
            ],
            [
              "Mid-size: 1 to 2 days, a few locations, principal cast, agency and client on set",
              "10 to 15 business days (2 to 3 weeks)",
              "Kickoff, casting session and callbacks, tech scout, PPM, client approval brief",
              "Master prep calendar, cast log, location agreements, permit packet if needed, PPM book, call sheet",
            ],
            [
              "Large: multi-day or multi-location, public streets, vehicles, stunts, drones, minors or animals",
              "15 to 30 business days (3 to 6 weeks), longer if airspace or special-risk approvals are involved",
              "Kickoff, permits review, casting, tech scout (often two), safety and special-risk reviews, transport and base-camp review, PPM",
              "Permit packet, notices to neighbors, parking and base-camp map, safety plan, special insurance paperwork, welfare plan, PPM book, call sheets",
            ],
          ],
        },
        {
          type: "note",
          label: "Rule of thumb",
          text: "Count back from the shoot day, not forward from the award. Put the longest outside lead time on the calendar first (permits, airspace authorization, talent availability, a location that books out), then fit everything else around it.",
        },
      ],
    },
    {
      id: "what-happens-in-order",
      heading: "What happens between award and the first shoot day, in order?",
      blocks: [
        {
          type: "paragraph",
          text: "Every commercial prep follows the same order, whether it takes five days or five weeks. Some steps overlap. Nothing in the later steps can lock until the earlier ones are real.",
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Award and kickoff: confirm the approved scope, shoot dates, deliverables and who at the agency and client can approve what.",
            "Holds: place holds on the director of photography, key crew, gear and the stage or location, so the dates stay protected while the rest comes together.",
            "Casting: run sessions, get callbacks and approvals, then confirm talent and any minors or animals.",
            "Locations: find, scout and secure them, then walk them with the department heads.",
            "Approvals: wardrobe, props, art direction, boards and any legal copy review.",
            "Paperwork: permits, insurance certificates, location agreements and releases.",
            "The pre-production meeting (PPM), where everyone signs off on the plan.",
            "The final week: confirm crew, lock transport, catering and the weather plan, and send the final call sheet the evening before each shoot day.",
          ],
        },
        {
          type: "checklist",
          title: "Prep by week (for a mid-size job; stretch or squeeze to fit)",
          items: [
            "Week 1: hold the kickoff, confirm shoot dates in writing, place holds on key crew, gear and the location, send the casting brief and share the prep calendar with the client.",
            "Week 1: take a first look at locations, identify permit needs and collect the insurance requirements for each venue.",
            "Week 2: run casting sessions, get talent selected and approved, choose the location, finish the tech scout and get wardrobe and props moving.",
            "Week 2: file permit applications, turn crew holds into confirmations and approve vendor quotes.",
            "Week 3: draft and send the PPM book, hold the PPM and give every open question an owner and a deadline.",
            "Final 2 to 3 days: confirm crew and cast, lock transport and catering, agree the weather plan, and put certificates and releases in the shoot-day folder.",
            "Evening before each shoot day: send the final call sheet. For the first shoot day, send it by the end of the last prep day. For later days, send it once that day has wrapped and the 1st AD has set the next day's times. A draft can go to department heads two or three days ahead, marked as a draft.",
          ],
        },
      ],
    },
    {
      id: "crew-holds-and-casting",
      heading: "How do crew holds, confirmations and casting fit in?",
      blocks: [
        {
          type: "paragraph",
          text: "Crew holds go on the calendar on day one. A hold says you may need this person on these dates. It protects the shoot date, but it is not a booking. Confirmations come when the client has approved the budget and the dates, and they should go out in writing with the call time, the location, the day's terms and who to ask if something changes.",
        },
        {
          type: "paragraph",
          text: "Hire in order of how hard a person is to replace. The director of photography, gaffer, key grip, production designer or stylist, and any specialty operator go first. Day-of roles such as production assistants and drivers go last. When the client compresses prep, the senior people you want are the first to book out, so hold them before you have final approvals and release the holds the moment dates move.",
        },
        {
          type: "paragraph",
          text: "Casting takes longer than most producers expect, because it needs client approval at two stages: the selects from the session, then the final choice. Send the casting brief in week one. Run sessions in the first half of prep. Leave a few days after approval for availability checks, wardrobe fittings, any talent contract steps and, for minors, the paperwork your state requires.",
        },
        {
          type: "note",
          label: "Union talent",
          text: "If principal cast is union, the casting and paperwork steps can run on a different timetable than non-union talent. Ask your casting director or the union's local office what the agreement requires before you promise a date.",
        },
      ],
    },
    {
      id: "location-scouting-and-tech-scout",
      heading: "What is a location scout, and what is a tech scout?",
      blocks: [
        {
          type: "paragraph",
          text: "A location scout is how you find and compare places to shoot. The location manager or producer visits candidates, shoots photos, checks power, parking, sound, access hours and neighbors, and shows the options to the director and client. The output is a shortlist with a recommendation.",
        },
        {
          type: "paragraph",
          text: "A tech scout comes after the location is chosen. The director, director of photography, first AD, gaffer, key grip, production designer and producer walk the actual space together, usually with the client or agency creative. They decide where the camera goes, where lights and power run, where base camp and parking sit, which doors and elevators the crew will use and what needs to be built, moved or covered.",
        },
        {
          type: "checklist",
          title: "Questions to answer on the tech scout",
          items: [
            "Where does the crew park, load in and set up base camp?",
            "What power is available, and who has to be present to use it?",
            "What are the access hours, the sound issues and the neighbors' restrictions?",
            "Where do talent changing, hair and makeup and client video village go?",
            "What does the location owner need before the shoot: certificate of insurance, a signed agreement, a contact on the day?",
            "What is the plan if it rains or the light changes?",
          ],
        },
        {
          type: "paragraph",
          text: "On a multi-location job, scout in the order of the shoot day and time the company moves. Drive them. The drive time you measure on the scout is the number the first AD builds the schedule around.",
        },
      ],
    },
    {
      id: "pre-production-meeting",
      heading: "What is a PPM, and what goes in the PPM book?",
      blocks: [
        {
          type: "paragraph",
          text: "A PPM (pre-production meeting) is the meeting where the agency, client, director, producer and department heads go through the whole shoot and approve it, in person or on a call. The usual setting is a few days before the shoot. At the end of the PPM, everyone has seen the same plan and has said yes to it, or has a named task and deadline to get to yes.",
        },
        {
          type: "paragraph",
          text: "The PPM book is the document you walk through in the meeting. It gets sent ahead so people arrive having read it. A good one is short, and it contains:",
        },
        {
          type: "list",
          items: [
            "Approved boards or the shot list, and the director's treatment or notes.",
            "The shooting schedule: order of scenes, company moves and timing for each day.",
            "Cast and crew lists, with roles.",
            "Location details: address, map, parking, base camp, access hours and any restrictions.",
            "Wardrobe, props and art direction selections.",
            "Technical notes: camera, lighting, special rigs and effects.",
            "Product handling, legal copy or supers where the category requires review.",
            "Permit, insurance and safety information.",
            "Open items, each with an owner and a deadline.",
          ],
        },
        {
          type: "note",
          label: "Practical tip",
          text: "Write the open-items page last and read it aloud at the end of the meeting. Whatever the client approves in the room is what you shoot, so get it in writing the same day.",
        },
      ],
    },
    {
      id: "permits-insurance-releases",
      heading: "What permits, insurance certificates and releases do you need?",
      blocks: [
        {
          type: "paragraph",
          text: "Three kinds of paperwork gate a shoot day: permission to be somewhere, proof you are insured, and permission to use people and property in the finished spot. Start all three early, because each has a lead time you do not control.",
        },
        {
          type: "paragraph",
          text: "Permits depend on where you shoot. A private stage or a business that signs your location agreement may need none. Public streets, parks, government buildings, road closures and parking holds usually need permission from a city, county or state film office, and the lead time and rules differ by place. Call the local film office in week one and ask what they require and how long they take. Aerial work needs its own federal authorization steps when it involves restricted airspace, and that lead time can be the longest on the whole job.",
        },
        {
          type: "paragraph",
          text: "Insurance certificates (a certificate of insurance, or COI) are the proof of coverage that venues, landlords, cities and rental houses ask for. Each wants its own wording, often naming them as an additional insured. Ask each one for their requirements in writing and send them to your broker early. Brokers can turn a routine certificate quickly, but unusual wording takes longer.",
        },
        {
          type: "paragraph",
          text: "Releases cover people and property. Get a signed talent release or contract from every person on camera, a location agreement from every property, and clearance on art, logos or music that appear. Minors need parent or guardian signatures, and your state may require work permits or on-set guardians. Ask your attorney or your state labor office what applies. Keep all of it in one folder you can open on the shoot day.",
        },
      ],
    },
    {
      id: "the-final-week",
      heading: "What happens in the final week before the shoot?",
      blocks: [
        {
          type: "paragraph",
          text: "The final week is for confirming, not deciding. If a decision is still open on Monday, it is already late. Aim to have everything locked two days before the shoot, so the last day is for logistics and calming nerves.",
        },
        {
          type: "checklist",
          title: "Final-week checklist",
          items: [
            "Hold the PPM and close or assign every open item.",
            "Reconfirm cast, crew and vendors in writing, with call times.",
            "Build the call sheet and check it against the PPM book. Send the final the evening before each shoot day, and send a marked draft to department heads two or three days ahead.",
            "Confirm transport for the day: truck, vans, cars, parking and base camp.",
            "Send the catering headcount, collect dietary needs and agree the delivery time and place.",
            "Schedule gear pick-ups, check equipment lists and finish any prelight.",
            "Print or save insurance certificates and permits where the first AD and location manager can reach them.",
            "Decide who makes the weather call, when, and what the fallback is for each location.",
            "Check that emergency contacts, the nearest hospital and the safety plan are on the call sheet the day before.",
          ],
        },
        {
          type: "paragraph",
          text: "For an exterior or location with a weather risk, set the weather call time ahead. Most producers make it the afternoon before, with the director, the first AD and the client. If you wait until the morning, crew and talent are already traveling.",
        },
      ],
    },
    {
      id: "longer-or-compressed",
      heading: "What makes prep longer, and what do you do when the client compresses it?",
      blocks: [
        {
          type: "paragraph",
          text: "Prep runs long when it depends on someone outside your control. The usual causes:",
        },
        {
          type: "list",
          items: [
            "Slow client or legal approvals on boards, copy, talent or product.",
            "Casting that needs a second round, or talent who are hard to schedule.",
            "Public locations that need permits, road closures or neighborhood notices.",
            "Aerial work, stunts, vehicles, minors, animals or any special-risk activity.",
            "Custom builds, specialty props or hero product that has to be sourced.",
            "Regulated categories, where legal reviews shape what you can shoot.",
            "Travel, which adds booking and permit steps in more than one place.",
          ],
        },
        {
          type: "paragraph",
          text: "When the client compresses prep, protect the critical path first. Ask which date is truly fixed and which approvals can happen in parallel. Then cut scope before you cut safety or insurance steps. Four moves usually help:",
        },
        {
          type: "list",
          items: [
            "Run steps at the same time: casting, scouting and crew booking in the first days, not in sequence.",
            "Pick locations you can secure fast, such as stages or private venues, over public ones that need permits.",
            "Shrink the PPM to a short call with a one-page plan, and send boards and schedule the same day.",
            "Put the trade-offs in writing: shorter prep means fewer options, less time to fix problems and a higher chance of rush fees from vendors, so confirm what the client accepts.",
          ],
        },
        {
          type: "note",
          label: "Do not skip",
          text: "Permits, insurance and releases cannot be compressed away. If a step cannot be finished in time, move the shoot date or the location, not the paperwork.",
        },
      ],
    },
  ],
  faqs: [
    {
      question: "Can you do commercial pre-production in a week?",
      answer:
        "Yes, for a small job at the short end of the 3 to 10 business day range: one day, one stage or private location, a small cast and no permits. It works when the client approves quickly and you hold crew on day one. For anything with public locations, many cast members, special-risk action or aerial work, a week is not realistic. Cut scope or move the date.",
    },
    {
      question: "Who runs the pre-production meeting?",
      answer:
        "The producer usually runs it, with the director leading the creative walk-through and the first AD walking the schedule. The agency and client attend to approve boards, casting, wardrobe and schedule. Department heads join to raise problems. Someone should take notes and send the open items afterward, with owners and dates.",
    },
    {
      question: "How far ahead should you hold crew?",
      answer:
        "Hold key crew as soon as you have the dates, even before the budget is final. A director of photography or gaffer with a good reputation can book out weeks ahead. Day-of crew can wait until later in prep. Release holds quickly if the date changes, because crew plan their income around them.",
    },
    {
      question: "When should the call sheet go out?",
      answer:
        "Send the final call sheet the evening before each shoot day. For the first shoot day, send it by the end of the last prep day. For later days, send it once that day has wrapped and the 1st AD has set the next day's times. A draft can go to department heads two or three days ahead, marked as a draft. Check it against the PPM book before it goes. If something changes afterward, send a revised version and make sure each person actually received and confirmed the latest one.",
    },
    {
      question: "Do small commercials still need a PPM?",
      answer:
        "Yes, but it can be short. A 20 minute call with the director, the client, the producer and the first AD, working from a one-page plan, covers it. The goal is to get every approval on record and to find the problems before the crew shows up, not to fill a conference room.",
    },
  ],
  related: [
    "how-to-make-a-call-sheet",
    "certificate-of-insurance-for-film-shoots",
    "film-crew-positions",
    "change-orders-and-revision-rounds",
  ],
  productNote:
    "In Production Engine, each shoot day is one entry that call sheets, hotels and day numbering follow, and holds are tracked and confirmed one by one, so a pencilled date looks different from a booked one.",
  featureSlug: "production-scheduling-software",
};

export default article;
