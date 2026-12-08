import type { HandbookArticle } from "../types";

const article: HandbookArticle = {
  slug: "film-crew-positions",
  stage: "Prep",
  metaTitle: "Film Crew Positions: Every Department and Role",
  description:
    "Film crew positions on a commercial, department by department: what each role does, who they report to, and when a shoot actually needs one.",
  title: "Film crew positions on a commercial, department by department",
  dek: "A commercial crew is a set of departments, each run by a head who builds the team under them. This page lists every common position by department, who each one reports to, and when a job needs that role and when someone can double up.",
  searchIntents: [
    "film crew positions",
    "commercial film crew roles",
    "what does a gaffer do",
    "key grip vs gaffer",
    "film crew departments",
  ],
  updated: "2026-12-02",
  sections: [
    {
      id: "producing-directing",
      heading: "Producing, the production office, directing and the AD department",
      blocks: [
        {
          type: "paragraph",
          text: "Every crew is organized into departments. Each department has a head (the DP, gaffer, key grip, production designer and so on), and that head picks or approves the people underneath. You hire the heads. They bring the team. The tables below name each position, say what it does, who it answers to, and when a commercial needs it. Titles shift from company to company, so read the job description, not just the title.",
        },
        {
          type: "table",
          caption: "Producing and the production office",
          columns: ["Position", "What they do", "Reports to", "When a commercial needs one"],
          rows: [
            [
              "Executive producer",
              "Holds the top-level relationship with the agency or client and signs off on the big calls: scope, risk, who runs the job.",
              "The company owner, or the client side if the EP is the owner",
              "When a company runs several jobs at once or the client wants a senior name on it. On a small job the owner covers it.",
            ],
            [
              "Producer",
              "Owns the job from award to delivery: the bid, hiring, the schedule, and every conversation with the client.",
              "Executive producer or company owner",
              "Every commercial. One person has to own it.",
            ],
            [
              "Line producer",
              "Builds the budget and schedule, hires crew, and controls spend while the job runs. Usually hired for the job.",
              "Producer or executive producer",
              "Multi-day shoots, several locations, or when the producer is tied up with the client.",
            ],
            [
              "Production manager",
              "Runs day-to-day operations: vendors, crew bookings, equipment, permits and deal terms.",
              "Line producer, or the producer if there is no line producer",
              "Multi-day shoots and any job with a lot of vendors. On a lean job the line producer or coordinator covers it.",
            ],
            [
              "Production coordinator",
              "Runs the office: crew paperwork, logistics, vendor and crew communication, sending the call sheet out, and building it on jobs without a 2nd AD.",
              "Production manager or producer",
              "Once the crew passes a handful of people or a job has more than a couple of vendors.",
            ],
            [
              "Production accountant",
              "Tracks costs against the budget, pays vendors and crew, and keeps the paperwork for the final cost report.",
              "Line producer or producer",
              "Larger jobs with many vendors and crew on payroll. On a small job the producer or a bookkeeper does it.",
            ],
            [
              "Casting director",
              "Finds, auditions and books on-camera talent, and collects the paperwork that goes with it.",
              "Producer, working with the director and agency",
              "Any spot with speaking roles or a specific look. Skip it when you are using real customers or staff.",
            ],
            [
              "Production assistant (PA)",
              "Handles errands, crowd and traffic control, set cleanup, and anything the department heads need moved.",
              "Production coordinator, or the 2nd AD on set",
              "Almost every shoot. Even a small day needs one person who is not tied to a department.",
            ],
          ],
        },
        {
          type: "table",
          caption: "Directing and the AD department",
          columns: ["Position", "What they do", "Reports to", "When a commercial needs one"],
          rows: [
            [
              "Director",
              "Leads the creative on set: performance, framing, and how the script turns into shots. Works closely with the agency creative team.",
              "The producer and, creatively, the agency and client",
              "Every spot. On a small job the director may also be the DP or the producer.",
            ],
            [
              "1st assistant director (1st AD)",
              "Runs the set and the shooting schedule, calls the pace, and keeps the day on track and safe.",
              "Director and producer",
              "Any shoot with talent, more than a few setups, or more than a few crew. This is the first AD-department hire.",
            ],
            [
              "2nd assistant director (2nd AD)",
              "Moves cast through hair, makeup and wardrobe, builds the call sheet from the 1st AD's schedule, and handles paperwork and set logistics.",
              "1st AD",
              "Larger casts, several locations or longer days. On a small job the 1st AD or coordinator covers it.",
            ],
            [
              "Script supervisor",
              "Tracks continuity, takes, and what was said or done in each take, so the editor can cut it together.",
              "Director, working alongside the 1st AD",
              "Dialogue spots and anything shot in many small pieces. Often skipped on a product day.",
            ],
          ],
        },
        {
          type: "note",
          label: "On set but not crew",
          text: "The agency creative team, agency producer and client reps usually sit at the monitor. They approve what you shoot. Plan their food, seating and a viewing area, but they are not on your crew list.",
        },
      ],
    },
    {
      id: "camera",
      heading: "Who is in the camera department?",
      blocks: [
        {
          type: "paragraph",
          text: "The director of photography (DP, also called the cinematographer) leads the camera department and decides the look with the director. Everything below the DP exists to keep the camera shooting clean, in focus and backed up.",
        },
        {
          type: "table",
          caption: "The camera department",
          columns: ["Position", "What they do", "Reports to", "When a commercial needs one"],
          rows: [
            [
              "Director of photography",
              "Sets the look: lenses, framing and lighting plan. Leads the camera, grip and electric departments.",
              "Director",
              "Every shoot with a crew. On a very small job the DP also operates.",
            ],
            [
              "Camera operator",
              "Runs the camera, frames the shot and follows the action while the DP watches the whole picture.",
              "DP",
              "Multi-camera setups, moving shots, or jobs where the DP is busy lighting. Otherwise the DP operates.",
            ],
            [
              "1st assistant camera (1st AC, focus puller)",
              "Keeps focus, builds and maintains the camera, and manages lenses and accessories.",
              "DP",
              "Any shot at a wide aperture, on a moving subject, or with a cinema camera. Hard to skip on a scripted spot.",
            ],
            [
              "2nd assistant camera (2nd AC)",
              "Slates each take, handles media cards and camera reports, and supports the 1st AC.",
              "1st AC",
              "Multi-day or multi-camera shoots. On a small job the 1st AC covers it.",
            ],
            [
              "DIT or media manager",
              "Copies and verifies footage, manages backups, and sets up look and color checks on set.",
              "DP",
              "Usually brought on when the camera shoots log or raw, when there is a lot of footage to manage, or when the client wants to see a graded image on set. On smaller shoots a camera assistant or data wrangler often handles the backups.",
            ],
            [
              "Steadicam or specialty operator",
              "Flies a stabilized rig, or runs a specialty camera such as a drone or underwater housing.",
              "DP",
              "Only when the board calls for that kind of move. Book them for the shots that need them, not the whole day.",
            ],
            [
              "Still photographer",
              "Shoots stills on set for the campaign, social, or behind-the-scenes use.",
              "Producer, working with the DP and director",
              "When the deliverables include stills. Settle who owns the images before the day.",
            ],
          ],
        },
      ],
    },
    {
      id: "grip-electric",
      heading: "Key grip vs gaffer: what does a gaffer do?",
      blocks: [
        {
          type: "paragraph",
          text: "The gaffer is the head of the electric department. The gaffer runs the lights and the power that feeds them, and carries out the DP's lighting plan. The key grip is the head of the grip department. The key grip builds everything that holds, shapes or moves things: stands, flags and frames that block or soften light, camera dollies, tracks and rigs. Short version: electric makes the light, grip controls it and supports the camera. Both report to the DP on set, and the two heads work side by side all day.",
        },
        {
          type: "table",
          caption: "Grip and electric",
          columns: ["Position", "What they do", "Reports to", "When a commercial needs one"],
          rows: [
            [
              "Gaffer",
              "Leads the electric department. Chooses and places lights, plans the power, and turns the DP's lighting plan into a rig.",
              "DP",
              "Any shoot with lighting beyond a single light. Even a two-person electric team needs a lead.",
            ],
            [
              "Best boy electric",
              "The gaffer's second in command: manages the electric crew, orders equipment and keeps the paperwork. Also called the best electric.",
              "Gaffer",
              "Larger electric crews or multi-day jobs. On small crews the gaffer covers it.",
            ],
            [
              "Electrician",
              "Sets, powers and adjusts lights, runs cable, and keeps the power safe.",
              "Gaffer or best boy electric",
              "Whenever the lighting plan has more lights than the gaffer can place alone.",
            ],
            [
              "Key grip",
              "Leads the grip department. Plans the rigging, camera support, and light control, and keeps the set safe for the equipment on it.",
              "DP, working with the gaffer",
              "Any shoot with camera movement, a dolly or crane, or large light shaping. On a small job one person may handle both grip and electric.",
            ],
            [
              "Best boy grip",
              "The key grip's second in command: manages crew, equipment loads and paperwork.",
              "Key grip",
              "Larger grip crews and multi-day jobs.",
            ],
            [
              "Grip and dolly grip",
              "Set stands and flags, lay track, push the dolly and move camera support.",
              "Key grip or best boy grip",
              "Whenever the camera moves on a dolly, track or crane.",
            ],
            [
              "Rigging crew",
              "Pre-rigs lights and gear on a location before the shoot day so the crew can start shooting sooner.",
              "Rigging gaffer or rigging key grip",
              "Big or complicated locations where the shoot day cannot afford the setup time.",
            ],
          ],
        },
        {
          type: "paragraph",
          text: "Most crews rent a truck of equipment from the gaffer or key grip, or from a rental house with their sign-off. Ask what the day rate covers and what does not before you book.",
        },
      ],
    },
    {
      id: "sound",
      heading: "Do you need a sound crew on a commercial?",
      blocks: [
        {
          type: "paragraph",
          text: "Yes, whenever the final spot uses sound recorded on set: dialogue, interviews, or sync music. A camera microphone does not replace a mixer. A dedicated sound person is almost always the cheapest insurance on a day with talent. If the spot is voice-over only, or all b-roll with music added later, you can skip on-set sound. Say so in the bid.",
        },
        {
          type: "table",
          caption: "The sound department",
          columns: ["Position", "What they do", "Reports to", "When a commercial needs one"],
          rows: [
            [
              "Production sound mixer",
              "Leads sound on set. Places and monitors microphones, sets levels, records the audio and delivers it with notes for the editor.",
              "Director and producer; works closely with the DP and 1st AD",
              "Any spot with dialogue, interviews or sync sound.",
            ],
            [
              "Boom operator",
              "Holds the boom microphone over the action and keeps it out of the frame.",
              "Production sound mixer",
              "Two or more people talking on camera, or talent who move. Plan a boom and wireless microphones together on scripted dialogue.",
            ],
            [
              "Sound utility",
              "Wires talent with wireless microphones, manages batteries and radio channels, and supports the mixer.",
              "Production sound mixer",
              "Many wireless microphones at once, large ensemble scenes, or live events with several zones.",
            ],
          ],
        },
        {
          type: "paragraph",
          text: "Do not bundle sound into the DP's job. A single person trying to light, shoot and monitor audio usually costs you more in the edit than a mixer would have cost on set. The post sound roles (sound designer, mixer, dialogue editor) appear in the post table further down.",
        },
      ],
    },
    {
      id: "art-wardrobe-hmu",
      heading: "Art department, wardrobe, hair and makeup",
      blocks: [
        {
          type: "paragraph",
          text: "These departments shape what the camera sees in front of the lens. On a small commercial, one stylist or one art director covers several of these jobs. Decide that on purpose, in prep, so the hair, wardrobe and set decisions do not land on the DP or the producer by default.",
        },
        {
          type: "table",
          caption: "The art department",
          columns: ["Position", "What they do", "Reports to", "When a commercial needs one"],
          rows: [
            [
              "Production designer",
              "Owns the overall look of the environment: color, style, built sets and how the brand shows up in the space.",
              "Director",
              "Built sets, period or stylized spots, or any job where the space is the creative idea. Skip it when the location is the look.",
            ],
            [
              "Art director",
              "Carries out the design plan: sourcing, set dressing, scenic work and on-set art continuity.",
              "Production designer, or the director on smaller jobs",
              "Any spot with planned set dressing or a built space. On a lean job the art director is the whole department.",
            ],
            [
              "Set decorator and set dresser",
              "Choose and place furniture, decor and dressing, and keep it matched from shot to shot.",
              "Art director or production designer",
              "Rooms that have to be dressed or transformed.",
            ],
            [
              "Prop master",
              "Sources and manages the items talent touch or use, and returns them afterward.",
              "Art director",
              "Several talent and prop interactions, or any hero product handled on camera. On a lean job the art director covers it.",
            ],
            [
              "Food stylist",
              "Prepares and styles food and drink so it looks right on camera and holds up through repeated takes.",
              "Art director, or the director for a food-led spot",
              "Every food and beverage spot where food is the subject.",
            ],
            [
              "Construction crew",
              "Builds and paints sets, walls and custom set pieces, often through a scenic shop.",
              "Art director or construction coordinator",
              "Built sets and custom set pieces only.",
            ],
          ],
        },
        {
          type: "table",
          caption: "Wardrobe, hair and makeup",
          columns: ["Position", "What they do", "Reports to", "When a commercial needs one"],
          rows: [
            [
              "Wardrobe stylist or costume designer",
              "Chooses, sources and fits the clothes for talent and keeps the look consistent with the brand and script.",
              "Director and agency creative; works with the production designer",
              "Any spot with hired talent. Real customers or staff in their own clothes may not need one.",
            ],
            [
              "Set costumer",
              "Dresses talent on set, tracks changes and keeps costumes matched between takes.",
              "Wardrobe stylist",
              "Several costume changes or a large cast.",
            ],
            [
              "Key hair and makeup artist",
              "Leads hair and makeup, designs the looks and touches up talent on set.",
              "Director; coordinates with the DP and wardrobe",
              "Any spot with talent on camera, and always for beauty and lifestyle work.",
            ],
            [
              "Hair and makeup artist or groomer",
              "Adds hands to the team, or handles grooming and touch-ups, for male talent and interviews.",
              "Key hair and makeup artist",
              "Large casts, fast changes, or interviews where talent need a consistent look.",
            ],
          ],
        },
      ],
    },
    {
      id: "locations-post",
      heading: "Locations and post-production roles",
      blocks: [
        {
          type: "table",
          caption: "The locations department",
          columns: ["Position", "What they do", "Reports to", "When a commercial needs one"],
          rows: [
            [
              "Location manager",
              "Finds and secures locations, handles permits and property owner agreements, and manages neighbors and site rules.",
              "Producer or production manager",
              "Any shoot outside your own space or a studio, and every job where permits or public property are involved.",
            ],
            [
              "Assistant location manager",
              "Runs individual locations or shoot days, and handles parking, access and cleanup.",
              "Location manager",
              "Multi-location jobs or a large unit.",
            ],
            [
              "Location scout",
              "Looks for and photographs candidate locations, and reports on access, power and sound.",
              "Location manager or producer",
              "Whenever the location is not already chosen. Often hired for a few prep days only.",
            ],
          ],
        },
        {
          type: "table",
          caption: "Post-production",
          columns: ["Position", "What they do", "Reports to", "When a commercial needs one"],
          rows: [
            [
              "Post producer",
              "Runs the post schedule, vendors and client review rounds.",
              "Producer",
              "Jobs with several versions or vendors. On a small job the producer covers it.",
            ],
            [
              "Editor",
              "Cuts the footage into the spot and its versions.",
              "Post producer, or the director and producer",
              "Every commercial.",
            ],
            [
              "Assistant editor",
              "Syncs and organizes footage, prepares exports and supports the editor.",
              "Editor",
              "Large footage volume, many versions, or tight deadlines.",
            ],
            [
              "Colorist",
              "Sets the final color and look of the picture.",
              "Director and DP; coordinates with the post producer",
              "Any spot that goes on air or online at a polished level.",
            ],
            [
              "Online or finishing editor",
              "Conforms the final cut, checks quality and builds the master and delivery files.",
              "Post producer",
              "Spots with many deliverables, versions or broadcast delivery requirements.",
            ],
            [
              "Motion designer and VFX artist",
              "Build graphics, titles, composites and effects.",
              "Post producer or editor",
              "Anything with animated graphics or effects shots.",
            ],
            [
              "Sound designer and re-recording mixer",
              "Clean and edit dialogue, add effects and music, and mix the final audio to the delivery spec.",
              "Post producer",
              "Spots with dialogue or a designed soundtrack. A voice-over and music spot may still need a mixer for the final.",
            ],
          ],
        },
      ],
    },
    {
      id: "crew-size",
      heading: "How crew size scales from a small shoot to a large commercial",
      blocks: [
        {
          type: "paragraph",
          text: "Crew size grows in a predictable order. A department that looks like a person on a small job becomes a head plus helpers on a larger one. Roles rarely disappear. They get combined. The rule is that every job in the tables above has to land on a named person, even if one person holds several.",
        },
        {
          type: "table",
          caption: "Crew by shoot size",
          columns: ["Shoot size", "Who is on it", "What gets combined"],
          rows: [
            [
              "Small, one day, a few setups",
              "Producer, director, DP, a sound person, one electric and grip person, a hair and makeup artist, and a PA.",
              "The producer also coordinates. The DP also operates and runs focus. One person covers both grip and electric. One stylist covers wardrobe.",
            ],
            [
              "Mid-size, one to two days, talent and a location",
              "Add a 1st AD, a 1st AC, a gaffer and key grip with a helper each, a mixer and boom, a wardrobe stylist, an art director, and a production coordinator.",
              "The line producer and production manager are one person. The art director also handles props. The DIT and 2nd AC are combined.",
            ],
            [
              "Large, multi-day, several locations or built sets",
              "Every department has a head and a second: line producer, production manager, coordinator and accountant; 1st and 2nd AD; operator, ACs and DIT; gaffer and key grip crews; sound with utility; production designer, art director and builders; full hair, makeup and wardrobe; location manager.",
              "Very little. Most positions are separate, and the question becomes how to schedule people across prep, shoot and strike.",
            ],
          ],
        },
        {
          type: "note",
          label: "Rule of thumb",
          text: "Cut roles by combining them, never by assuming the work disappears. If nobody owns wardrobe, the producer is buying clothes the night before.",
        },
      ],
    },
    {
      id: "hiring-order",
      heading: "In what order do you hire crew during prep?",
      blocks: [
        {
          type: "paragraph",
          text: "Hire the people who make decisions first, then the people who carry them out. Department heads each know people they trust, so book the head and ask them to recommend the team. The exact timing depends on the job and who is available, so check each person's calendar before you promise a date.",
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Producer, line producer and production coordinator. Someone has to build the schedule and make the bookings.",
            "Director and DP. They decide the look, which sets what the rest of the crew needs.",
            "1st AD. Bring them in as soon as the shooting days and locations are firm.",
            "Location manager and production designer or art director. Locations and sets take the longest to lock.",
            "Casting director, if the spot has talent. Casting runs alongside the location search.",
            "Gaffer and key grip. They need the DP's plan and the location details to order equipment.",
            "Sound mixer, wardrobe stylist, and hair and makeup. Book them once talent is cast so fittings can be scheduled.",
            "Camera assistants, DIT, boom and the electric and grip crews. The department heads usually book these.",
            "Production assistants. Last to book, first to start work.",
            "Post producer and editor. Bring them in before the shoot so they can talk through formats and delivery.",
          ],
        },
        {
          type: "checklist",
          title: "Before you confirm a booking",
          items: [
            "Dates, call time and location are in writing.",
            "You know what the day rate includes and what is billed separately.",
            "You know whether the person is hired as an employee or an independent contractor and who handles their paperwork. Check your state's rules or ask your accountant or attorney.",
            "Overtime, meal and travel terms are agreed in writing.",
            "If a union agreement applies to the job, you know which one and what it requires.",
          ],
        },
      ],
    },
  ],
  faqs: [
    {
      question: "What is the difference between above the line and below the line?",
      answer:
        "Above the line usually means the people who shape the creative and the deal: producers, the director, writers and principal talent. Below the line is the technical and production crew who make it: camera, grip, electric, sound, art, wardrobe, locations and the production office. Budgets are often split along that line, so ask how your client or company defines it.",
    },
    {
      question: "What does a best boy do?",
      answer:
        "A best boy is the second in command of the grip or electric department. The best boy electric works for the gaffer and the best boy grip works for the key grip. They manage the crew, order equipment, plan loads and keep the paperwork. The title stays the same whoever holds it.",
    },
    {
      question: "Do I need a union crew for a commercial?",
      answer:
        "It depends. The answer turns on whether the production company or the agency is bound to a union agreement, on what the client requires, and on your market. Ask your production company, agency and payroll service early, and ask an attorney if the answer affects talent or crew you have already booked. IATSE and SAG-AFTRA are the main bodies to ask about.",
    },
    {
      question: "How many people are on a commercial crew?",
      answer:
        "It ranges widely. A lean one-day shoot can run with fewer than ten people, while a large multi-location commercial can put dozens on set, plus a larger crew in prep and strike. The number follows the creative: talent count, camera movement, lighting needs and how much has to be built.",
    },
    {
      question: "What is the difference between a producer and a director?",
      answer:
        "The director is responsible for the creative on set: performance, framing and the final cut's feel. The producer is responsible for the job: the money, the schedule, the people and the client. On small jobs one person sometimes does both, but each job still needs an owner.",
    },
  ],
  related: [
    "commercial-pre-production-timeline",
    "how-to-make-a-call-sheet",
    "film-production-glossary",
    "how-much-does-a-commercial-cost",
  ],
  productNote:
    "In Production Engine, you book a crew member once and the agreed rate carries into the job's budget, while deal memos, start paperwork and COI records stay with the production. Call sheets leave rates off.",
  featureSlug: "crew-management-software",
};

export default article;
