import type { HandbookArticle } from "../types";

const article: HandbookArticle = {
  slug: "how-to-make-a-call-sheet",
  stage: "Shoot day",
  metaTitle: "How to Make a Call Sheet: What Goes On It",
  description:
    "How to make a call sheet for a commercial shoot: every field, the call times that matter, when to send it and how to mark revisions, plus a checklist.",
  title: "How to make a call sheet, and what goes on it",
  dek: "A call sheet is the one-page plan for a shoot day: who reports where and when, what you shoot in what order, and who to call when something goes wrong. Build it from the schedule, send it the evening before, and confirm that every person got it.",
  searchIntents: [
    "how to make a call sheet",
    "call sheet template",
    "what goes on a call sheet",
    "film call sheet example",
    "commercial call sheet",
  ],
  updated: "2026-12-02",
  sections: [
    {
      id: "what-a-call-sheet-is",
      heading: "What is a call sheet, and who makes it?",
      blocks: [
        {
          type: "paragraph",
          text: "A call sheet is a one-day document that tells everyone on the shoot where to be, when to be there, and what the day looks like. It is not the shooting schedule. The schedule covers the whole job. The call sheet takes one day of that schedule and adds the people, places and phone numbers a crew member needs to show up ready to work.",
        },
        {
          type: "paragraph",
          text: "The 2nd assistant director (AD) usually builds it from the 1st AD's schedule. On jobs without a 2nd AD, the production coordinator or the producer builds it. The producer signs off on it before it goes out.",
        },
        {
          type: "paragraph",
          text: "Whoever builds it, the 1st AD owns the times and the producer owns the accuracy of everything else. A call sheet with a wrong address or a missing contact is a production problem, not a typo. Treat it like any other document the whole crew will act on without questions.",
        },
        {
          type: "note",
          label: "Rule of thumb",
          text: "If a crew member could read your call sheet and still need to text someone to ask where to park, what time to arrive or who to call from the gate, the sheet is not finished.",
        },
      ],
    },
    {
      id: "what-goes-on-a-call-sheet",
      heading: "What goes on a call sheet?",
      blocks: [
        {
          type: "paragraph",
          text: "Every call sheet carries the same core blocks, whether it is one page for a two-person interview or four pages for a multi-location spot. The table below lists each field, what to put in it and why it earns its space.",
        },
        {
          type: "table",
          caption: "Call sheet fields, what to enter and why",
          columns: ["Field", "What to put", "Why it matters"],
          rows: [
            [
              "Job title and day count",
              "Project name, shoot date with the day of the week, and the day number (day 2 of 3, for example)",
              "Crew working several jobs need to know which one this is. The day count tells vendors and talent where they are in the shoot.",
            ],
            [
              "General crew call",
              "The time most of the crew reports, set in a prominent spot at the top",
              "It is the single most-read time on the page. Everything else is measured from it.",
            ],
            [
              "Key contacts",
              "Director, producer, 1st AD, production coordinator, with cell numbers",
              "Anyone who is lost, late or blocked needs one number to call. Say who to call, not just who is on the job.",
            ],
            [
              "Location and address",
              "Full street address, a map pin if you can, and a contact name and phone at the location",
              "A vague address costs the crew their first hour. The contact lets the crew in when the owner is not there.",
            ],
            [
              "Parking and load-in",
              "Where trucks and cars go, where to unload, any permit or garage rules, and the basecamp location",
              "Parking is the most common reason a crew arrives late and angry.",
            ],
            [
              "Schedule block",
              "Times, scene or setup numbers, a short description, cast and location for each line",
              "It shows the order of the day and lets each department plan what to prep and when.",
            ],
            [
              "Cast and talent calls",
              "Each performer, pickup time, hair and makeup call, wardrobe and on-set time",
              "Talent calls are earlier than crew call for hair, makeup and wardrobe, so they get their own lines.",
            ],
            [
              "Crew list with call times",
              "Name, position, individual call time and phone, grouped by department",
              "Not everyone arrives at the same time, and the sheet is where each person finds their own.",
            ],
            [
              "Weather, sunrise and sunset",
              "Forecast by part of the day, plus sunrise, sunset and first light times",
              "Exterior work depends on light. Weather drives clothing, cover and the backup plan.",
            ],
            [
              "Nearest hospital and urgent care",
              "Name, address, phone and drive time from set",
              "If someone is hurt, no one should be looking it up on a phone.",
            ],
            [
              "Safety notes",
              "Known hazards, restricted areas, special activities such as drones or stunts, and who runs the safety briefing",
              "It puts the hazards in front of the crew before they arrive.",
            ],
            [
              "Meals",
              "Meal times, location and any dietary needs on record",
              "Crew plan the day around lunch. A late or missing meal turns into a morale and cost problem.",
            ],
            [
              "Special requirements",
              "Rental pickups and deliveries, vehicles, props, wardrobe changes, minors on set, clearances",
              "Anything that needs advance action goes here, so it is not discovered at call time.",
            ],
            [
              "Advance schedule",
              "Next day's date, location, general call and scenes",
              "Crew will ask what is next anyway. It saves a round of texts.",
            ],
          ],
        },
      ],
    },
    {
      id: "types-of-call-times",
      heading: "General call, individual call, talent call and shooting call: what is the difference?",
      blocks: [
        {
          type: "paragraph",
          text: "These four times get confused on every job, and the confusion costs real minutes. Put them in separate places on the sheet and label each one.",
        },
        {
          type: "definitions",
          items: [
            {
              term: "General crew call",
              definition:
                "The time the bulk of the crew reports, ready to work at their department. It is the headline time at the top of the page.",
            },
            {
              term: "Individual call",
              definition:
                "A time that differs from general call for a specific person or department. A grip and electric lead might come in before everyone else to start the rig. A department head who is only needed for the second setup might come in later. Each person finds theirs in the crew list.",
            },
            {
              term: "Talent call",
              definition:
                "When a performer reports, usually for pickup, hair, makeup or wardrobe. It is often earlier than general call, and the performer's on-set time is listed separately.",
            },
            {
              term: "Shooting call",
              definition:
                "The time the first shot is planned to roll. It comes after general call and any setup time. When people say 'call' without specifying, they usually mean general call, so say shooting call out loud and write it on the page.",
            },
          ],
        },
        {
          type: "paragraph",
          text: "Check the gap between general call and shooting call against what the first setup needs. If the first shot is a lit interior with a dolly move, a short gap on paper means the crew starts the day late and the 1st AD starts the day behind.",
        },
        {
          type: "paragraph",
          text: "Check the end of the day too. Before you finalize individual calls, look at wrap on the previous day and the rest period your crew agreements or your state's rules require between wrap and the next call. A call that breaks that rest period can trigger extra pay or an unsafe day. Ask your production manager or the relevant union business agent when you are not sure which rule applies.",
        },
      ],
    },
    {
      id: "schedule-block",
      heading: "How do you write the schedule block?",
      blocks: [
        {
          type: "paragraph",
          text: "The schedule block is the center of the sheet. It lists the day's work in the order you plan to shoot it, with a start time for each setup. Build it from the shooting schedule, then adjust for what the crew will actually face on the day.",
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Start with what has to happen at a fixed time: light that you need at sunrise or sunset, a location that is only available for a window, talent who must leave at a set hour, a permit that expires.",
            "Place the rest around those fixed points, grouping by location first, then by lighting setup, then by cast, so company moves and relights are as few as possible.",
            "Give each line a start time, a scene or setup number, a one-line description, the cast involved and the location. Keep descriptions short. The crew has the script and the shot list.",
            "Mark company moves as their own lines with a drive time, so the move is not hidden inside a setup.",
            "Show lunch as a line at a realistic time. Do not leave it as a vague window. A meal that slides late costs money and attention.",
            "End with an estimated wrap, and make sure the times add up. A schedule that totals more hours than the day allows will be wrong by lunch.",
          ],
        },
        {
          type: "paragraph",
          text: "On commercial work the schedule is often a shot list rather than numbered scenes. Use setup numbers or short names from the board, and be consistent with the shot list you shared in prep. If the first shot in the schedule block is called Hero Pour on the shot list, call it that on the sheet, too.",
        },
        {
          type: "note",
          label: "Be honest about time",
          text: "A schedule built to look tight and impressive produces a bad day. Build it on what the crew can really do, including the time a change of lens, a relight or a move across the location takes. The 1st AD will hold the crew to it.",
        },
      ],
    },
    {
      id: "locations-and-safety",
      heading: "What location, parking, safety and weather details belong on it?",
      blocks: [
        {
          type: "paragraph",
          text: "Location details get the crew to the right place. Safety details get help to the right place. Both belong on the sheet, in plain sight, because nobody reads a separate email on the morning of the shoot.",
        },
        {
          type: "checklist",
          title: "Location block",
          items: [
            "List the full street address, and the exact entrance or gate if the building has several",
            "Add a contact name and cell number for the location owner or manager",
            "Show where the trucks go and where cars park, with any permit, validation or garage height limit",
            "Mark the basecamp location, bathrooms and where crew can eat",
            "Name the load-in door or route, plus elevator or stair notes",
            "State what power is available on site, and whether a generator is coming",
            "Note restrictions: quiet hours, no-go areas, access codes, neighbors, insurance rules",
          ],
        },
        {
          type: "checklist",
          title: "Safety block",
          items: [
            "List the nearest hospital with address, phone and drive time from the set, plus the nearest urgent care",
            "Add a line that says to call 911 for any emergency and then the first AD or producer",
            "Name who runs the safety briefing and when, usually at general call before work starts",
            "Flag known hazards for the location: traffic, heights, water, electrical, overhead work",
            "Name special activities: drone flights, stunts, weapons, special effects, minors on set, animals",
            "Include heat, cold, storm and lightning plans if the shoot is outdoors",
          ],
        },
        {
          type: "paragraph",
          text: "Look up the hospital and the drive time before the sheet goes out. Do not copy the entry from last week's sheet if the job moved. A hospital that was close to the last location can be twenty minutes from this one. If a licensed professional is required for an activity on your shoot, such as a drone pilot, a stunt coordinator or a pyrotechnician, check the requirement for your state and your insurance policy before you list it. The sheet announces the activity. It does not replace the permits, the insurance or the safety plan behind it.",
        },
        {
          type: "paragraph",
          text: "Weather and light. Put the forecast and the light times on the sheet even for interior shoots. Crew who load in outdoors, park a long way off or work near a window want to know what they are walking into.",
        },
        {
          type: "table",
          caption: "Weather and light block",
          columns: ["Item", "What to write", "How it changes the day"],
          rows: [
            [
              "Forecast",
              "Temperature, conditions, wind and chance of rain for morning, afternoon and evening",
              "Crew choose clothing, cover and sun protection. The AD decides whether the backup plan is live.",
            ],
            [
              "Sunrise and sunset",
              "Local times for the shoot date and the shoot location",
              "These set the outer limits of natural light. Exterior setups get placed inside them.",
            ],
            [
              "First light and last light",
              "The times the light is usable for your look, which are not the same as sunrise and sunset",
              "Golden light and blue hour windows are short. The schedule must put the right shot at the right minute.",
            ],
            [
              "Cover plan",
              "Where the crew goes if it rains, storms or blows hard",
              "A named cover set or interior removes an argument at the worst time.",
            ],
            [
              "Lightning and wind rule",
              "Who calls the stop, and what the crew does when it happens",
              "Outdoor work with flags, silks or tall stands needs a decision rule before the wind picks up.",
            ],
          ],
        },
        {
          type: "paragraph",
          text: "Check the forecast again the night you send the sheet and once more in the morning. If the forecast changes the plan, send a revision. Do not rely on the crew to watch the weather and guess what you decided.",
        },
      ],
    },
    {
      id: "when-to-send",
      heading: "When do you send a call sheet, and how do you handle revisions?",
      blocks: [
        {
          type: "paragraph",
          text: "The final call sheet goes out the evening before each shoot day. For the first shoot day, send it by the end of the last prep day. For later days, send it once that day has wrapped and the 1st AD has set the next day's times. A draft can go to department heads two or three days ahead, marked as a draft.",
        },
        {
          type: "paragraph",
          text: "Send does not mean received. Most call sheet failures are not wrong information. They are right information that one person never saw. Build confirmation into the process.",
        },
        {
          type: "list",
          items: [
            "Send by email or text link to the full list, including talent, agency, client and vendors who need the times.",
            "Ask for a reply to confirm. A thumbs-up is fine. A silent recipient is not a confirmed recipient.",
            "Keep a list of who has confirmed. Whoever built the sheet works down it the same night.",
            "Call or text anyone who has not replied by a set time, and keep going until you reach them. Ask for the crew member's confirmation, not just the agent's.",
            "Check that talent and any minors' guardians have their own pickup and arrival times.",
            "Bring a few printed copies to set for people with dead phones and for the safety briefing.",
          ],
        },
        {
          type: "note",
          label: "Why the evening before",
          text: "Sending earlier gives the crew more time to plan, but it makes the sheet more likely to go out of date. Sending too late leaves no time to resolve a question. The evening before is the usual balance.",
        },
        {
          type: "paragraph",
          text: "Changes happen after the sheet goes out. A talent call moves, a location owner changes the load-in door, the forecast shifts. The rule is the same each time: send a new full sheet, mark it as revised, and make the changes easy to see.",
        },
        {
          type: "list",
          items: [
            "Label the revision in the header, for example 'Revised 2' with the time it was issued, so no one acts on an older version.",
            "Highlight or flag the lines that changed. Crew should find the change in seconds without rereading the page.",
            "Send the full revised sheet, not just a note about the change. People forward and print whole sheets.",
            "Name the reason in a line at the top if it affects more than one person, such as a weather move or a location change.",
            "Ask for fresh confirmation from everyone the change touches, and track it like the first send.",
            "Keep every version. If a dispute comes up about who was told what and when, the record settles it.",
          ],
        },
        {
          type: "paragraph",
          text: "Revisions on the morning of the shoot should be rare and short. If you have to send one while the crew is traveling, call the people it affects directly and send the sheet to follow.",
        },
      ],
    },
    {
      id: "common-mistakes",
      heading: "What call sheet mistakes cost the most time?",
      blocks: [
        {
          type: "list",
          items: [
            "A wrong or incomplete address, or the front door of a building where the load-in is around the back.",
            "No parking instructions, or instructions that ignore the size of the truck.",
            "Using one call time for everyone, so early people wait and late people are not there when they are needed.",
            "A schedule that does not add up, with more work than the hours available.",
            "The hospital copied from a previous job.",
            "Phone numbers that are missing, outdated or belong to someone who is not on set.",
            "Sending a revision without marking it, so half the crew works from the old one.",
            "No confirmation process, so the sheet goes out and nobody checks who read it.",
            "Talent calls missing from the sheet, or buried inside the crew list.",
            "Leaving out a special activity such as a drone, a minor or an animal, then discovering the requirement on set.",
          ],
        },
        {
          type: "paragraph",
          text: "Most of these come down to the same habit. Someone built the sheet from last week's file and did not check each field against this job. Read the finished sheet as a crew member would, from the point of view of someone who has never seen the location, and see whether you could get to set and start work using only the page.",
        },
      ],
    },
    {
      id: "checklist",
      heading: "Call sheet checklist for a commercial shoot",
      blocks: [
        {
          type: "checklist",
          title: "Blocks a commercial call sheet needs",
          items: [
            "List the job title, date, day of the week and shoot day number",
            "Label the general crew call, shooting call and estimated wrap",
            "Add key contacts with cell numbers: director, producer, 1st AD, coordinator",
            "List client and agency attendees, so the crew knows who is on set",
            "Add the weather forecast, sunrise, sunset and the cover plan",
            "Give the location address, location contact, parking, basecamp and load-in",
            "Add the nearest hospital and urgent care with address, phone and drive time",
            "Add safety notes, special activities and the briefing time",
            "Build the schedule block with times, setups, cast and locations",
            "Add a talent block with pickup, hair and makeup, wardrobe and on-set times",
            "List the crew by department with individual call times and phones",
            "Add meals with times and place, plus known dietary needs",
            "List equipment, vehicle and rental deliveries or pickups with times",
            "Note special requirements: props, wardrobe, minors, clearances, permits",
            "Add the advance schedule for the next shoot day",
            "Put the revision label and time in the header",
            "Start the confirmation list before the sheet goes out",
          ],
        },
      ],
    },
  ],
  faqs: [
    {
      question: "How long should a call sheet be?",
      answer:
        "As short as it can be while still answering every question a crew member would ask. A simple one-location shoot fits on a single page. A multi-location job with a large cast and crew runs to two or three pages. If it is longer because of padding or duplicated information, cut it. The crew will not read what is not useful.",
    },
    {
      question: "What is the difference between a call sheet and a shooting schedule?",
      answer:
        "The shooting schedule plans the whole job: every day, location and setup, usually made in prep. The call sheet is one day pulled from that schedule, with the people, calls, contacts, weather and safety details added. The schedule is for planning. The call sheet is for execution, and it goes to the people on set.",
    },
    {
      question: "Do crew need to confirm a call sheet?",
      answer:
        "Yes, ask for it. Sending a sheet does not prove anyone saw it, and a missed call time costs the whole crew. A short reply is enough. Track who has confirmed, and follow up by phone with anyone who has not. Do the same for talent and any guardian who accompanies a minor.",
    },
    {
      question: "Can you use a free call sheet template?",
      answer:
        "Yes, as a starting point. Any template works if it includes the blocks listed above and you fill every field for the actual job. The risk is leftover information from a previous shoot, such as the wrong hospital or the wrong parking note. Clear the template completely before each job, and read the finished sheet from top to bottom.",
    },
    {
      question: "Who should be on the call sheet distribution list?",
      answer:
        "Everyone who has to act on it: the crew, the talent and their representatives, the client and agency attendees, and the vendors who deliver or pick up on the day. Review who should see crew phone numbers and personal details before you send it widely, and send a trimmed version if some recipients do not need the full list.",
    },
  ],
  related: [
    "commercial-pre-production-timeline",
    "film-crew-positions",
    "certificate-of-insurance-for-film-shoots",
    "film-production-glossary",
  ],
  productNote:
    "In Production Engine, a call sheet pulls in the crew and cast already on the project, gives crew calls, run of day, meals, vehicles, contacts and the nearest hospital their own sections, and fills in weather and sun times for the sheet's own date and location.",
  featureSlug: "call-sheet-software",
};

export default article;
