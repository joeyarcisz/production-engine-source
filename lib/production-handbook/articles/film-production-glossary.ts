import type { HandbookArticle } from "../types";

const article: HandbookArticle = {
  slug: "film-production-glossary",
  stage: "Reference",
  metaTitle: "Film Production Terms: A Glossary for Commercial Sets",
  description:
    "Over 100 film production terms and set slang, grouped by department, with notes on how each one gets used on a commercial job. Plain definitions.",
  title: "Film production terms: a glossary of set slang and commercial vocabulary",
  dek: "These are the film set terms you will hear on a commercial job, grouped by area and defined in plain language: Abby Singer, martini shot, kit fee, buyout, triple bid, PPM, conform and more. Where commercial work uses a word differently from features or TV, the entry says so.",
  searchIntents: [
    "film production terms",
    "film set terminology",
    "commercial production glossary",
    "film crew slang",
    "what does martini shot mean",
  ],
  updated: "2026-12-02",
  sections: [
    {
      id: "on-set-and-schedule",
      heading: "What do the common set and schedule terms mean?",
      blocks: [
        {
          type: "paragraph",
          text: "Most of the slang you hear on a shoot day comes from the assistant director department, which runs the schedule and the floor. These are the words that decide when people arrive, where the unit goes and how the day winds down.",
        },
        {
          type: "definitions",
          items: [
            {
              term: "Call sheet",
              definition:
                "The one-page document that tells everyone where to be and when on a given shoot day. It lists call times, locations, scenes or setups, cast, crew, weather and the nearest hospital. On commercials it often goes to the agency and client too.",
            },
            {
              term: "Call time",
              definition:
                "The time a person is expected to be ready to work, not just arriving. Different departments and talent usually have different call times on the same day.",
            },
            {
              term: "Day out of days",
              definition:
                "A chart that shows which days each cast member or key item works across the whole shoot. Producers use it to book talent and rentals for the right days and to see where a gap would cost money.",
            },
            {
              term: "Stripboard",
              definition:
                "The shooting schedule laid out as a board of strips, one per scene or setup, ordered by shoot day. Most teams now keep it in software, but people still call it the board.",
            },
            {
              term: "Tech scout",
              definition:
                "A walk through the locations with the department heads, the director and the producer, held before the shoot. The goal is to settle camera positions, power, parking, grip needs and problems while there is still time to fix them.",
            },
            {
              term: "First team",
              definition:
                "The principal actors or talent who are in the shot. When the AD calls for first team, they come to set.",
            },
            {
              term: "Second team",
              definition:
                "The stand-ins who take the first team's places while the crew lights and rehearses the camera move. This keeps the talent fresh and out of the heat or cold until it is time to shoot.",
            },
            {
              term: "Stand-in",
              definition:
                "A person of similar height and coloring who holds the place of a performer during lighting. Stand-ins are not seen on screen.",
            },
            {
              term: "Abby Singer",
              definition:
                "The second-to-last setup of the day. The AD announces it so every department knows the end is close and can start thinking about wrap.",
            },
            {
              term: "Martini shot",
              definition:
                "The last setup of the day. The term is a joke, since the next shot is the one in the glass.",
            },
            {
              term: "Back to one",
              definition:
                "A call for everyone, talent included, to return to their starting positions so the scene can be shot again. Camera and props reset at the same time.",
            },
            {
              term: "Company move",
              definition:
                "Moving the whole unit, crew, gear and talent, from one location to another during the day. A company move costs real time, so a producer counts them when pricing and scheduling a job.",
            },
            {
              term: "Turnaround",
              definition:
                "The rest period between the end of one work day and the start of the next. Required lengths, and what happens if you cut into them, depend on the union contract or the deal you set, so check yours.",
            },
            {
              term: "Wrap report",
              definition:
                "The end-of-day record of call and wrap times, meal times, setups completed and any overtime or delays. Some productions call it the production report. It is the paper trail behind overtime pay and the daily cost picture.",
            },
          ],
        },
      ],
    },
    {
      id: "camera",
      heading: "What are the main camera department terms?",
      blocks: [
        {
          type: "paragraph",
          text: "The camera department speaks in short, fast phrases because the day moves on their readiness. A producer does not need to run a camera, but knowing these words helps in prep calls with the director of photography and in reading a gear list.",
        },
        {
          type: "definitions",
          items: [
            {
              term: "Sticks",
              definition:
                "A tripod. The name comes from the wooden legs used on older ones, and people use it for any tripod.",
            },
            {
              term: "Slate",
              definition:
                "The board, or its digital version, filmed at the start of a take to show job, scene, take number and date. It gives post a visual and audio marker to sync picture with sound. Calling the slate is the second assistant camera's job.",
            },
            {
              term: "A camera",
              definition:
                "The main camera on a multi-camera setup. B camera and C camera are the extras, which is why a job with two cameras needs a second operator and assistant on the crew list.",
            },
            {
              term: "DIT",
              definition:
                "Digital imaging technician. This person manages the camera data, checks image quality on set and often sets up the look files. On many commercial shoots the DIT also backs up the footage before cards are cleared.",
            },
            {
              term: "T-stop",
              definition:
                "The measure of how much light a lens actually passes. Cinematographers use it instead of the f-stop when exposing, since it accounts for light lost inside the glass.",
            },
            {
              term: "Frame rate",
              definition:
                "The number of frames captured per second. Higher rates are shot for slow motion, and the rate must match what post expects, so confirm it with the editor in prep.",
            },
            {
              term: "Shutter angle",
              definition:
                "A setting, given in degrees, that controls how long each frame is exposed. It changes how much motion blur shows in the picture.",
            },
            {
              term: "Matte box",
              definition:
                "The shade that mounts on the front of the lens. It blocks stray light and holds filters.",
            },
            {
              term: "Follow focus",
              definition:
                "The gear-and-knob device that lets the first assistant camera pull focus smoothly. On a moving shot, focus pulling is a full-time job.",
            },
            {
              term: "Coverage",
              definition:
                "The set of angles and sizes shot of a scene so the editor has choices. Commercials usually carry less coverage than features, since every shot is planned against the boards.",
            },
            {
              term: "Insert",
              definition:
                "A close shot of a detail, such as a product, a hand or a screen, usually picked up separate from the main action. Product inserts are a staple of commercial work.",
            },
            {
              term: "Plate",
              definition:
                "A clean shot of a background or element, meant to be combined with something else later by the visual effects artist.",
            },
            {
              term: "Checking the gate",
              definition:
                "A last look at the camera aperture or lens after a setup to make sure nothing is on it. When it is clear, the camera team tells the AD and the unit moves on.",
            },
          ],
        },
      ],
    },
    {
      id: "lighting-grip-electric",
      heading: "What are the lighting, grip and electric terms?",
      blocks: [
        {
          type: "paragraph",
          text: "Electric handles lights and power. Grip handles everything that holds, shapes or moves light and the camera. Their gear names are strange, and people look up these ones the most.",
        },
        {
          type: "definitions",
          items: [
            {
              term: "Apple box",
              definition:
                "A sturdy wooden box in a few standard sizes, used to raise a performer, a prop or a piece of gear. Crews stack them all day.",
            },
            {
              term: "C-stand",
              definition:
                "A heavy, three-legged stand with an adjustable arm and a gripping head. It holds flags, diffusion and small lights, and a set never has enough.",
            },
            {
              term: "Flag",
              definition:
                "A rectangle of black fabric on a frame, used to block light from hitting a lens or part of the frame. A smaller version is sometimes called a cutter.",
            },
            {
              term: "Gel",
              definition:
                "A thin colored or corrective plastic sheet placed on a light or window. It changes the color of the light or matches it to other sources.",
            },
            {
              term: "Practical",
              definition:
                "A working light that shows in the frame, such as a table lamp or a neon sign. Cinematographers often use practicals as part of the lighting and add bulbs or dimmers to control them.",
            },
            {
              term: "Stinger",
              definition:
                "An extension cord. Electricians run them from the power source to the lights.",
            },
            {
              term: "Sandbag",
              definition:
                "A bag of sand placed on the base of a stand to keep it from tipping. Safety on a set depends on these more than on anything fancy.",
            },
            {
              term: "Silk",
              definition:
                "A stretch of white diffusion fabric on a frame, set between a light or the sun and the subject to soften it.",
            },
            {
              term: "Negative fill",
              definition:
                "A black surface placed beside a subject to take light away from that side. It adds shape and contrast to a face.",
            },
            {
              term: "Key light",
              definition:
                "The main light on a subject. Other lights are set in relation to it.",
            },
            {
              term: "HMI",
              definition:
                "A powerful light that matches daylight in color. Crews use it to push light through windows or to compete with the sun.",
            },
            {
              term: "Generator",
              definition:
                "A portable power unit used when a location cannot supply enough power. On a producer's list it brings fuel, a driver or operator and noise considerations for sound.",
            },
            {
              term: "Distro",
              definition:
                "Short for power distribution box. It splits one feed into several outlets so the electric team can run many lights safely.",
            },
            {
              term: "Dolly",
              definition:
                "A wheeled platform, often on track, that carries the camera for smooth moves. A dolly grip pushes it.",
            },
          ],
        },
      ],
    },
    {
      id: "sound",
      heading: "What sound terms should a producer know?",
      blocks: [
        {
          type: "paragraph",
          text: "Even when a spot ends up with a music bed and voiceover, production sound often matters for interviews, dialogue spots and anything that needs to sync. These are the phrases you will hear from the sound mixer and in post.",
        },
        {
          type: "definitions",
          items: [
            {
              term: "Production sound mixer",
              definition:
                "The head of the sound department. They record on-set audio, manage the levels and tell the AD when a take is ruined by noise.",
            },
            {
              term: "Boom",
              definition:
                "A microphone on a long pole held over the performers, just out of frame. The person who holds it is the boom operator.",
            },
            {
              term: "Lav",
              definition:
                "A small lavalier microphone clipped or hidden on a performer's clothing. It gives clean voice even when the camera is wide.",
            },
            {
              term: "Room tone",
              definition:
                "About half a minute or more of the location's own quiet, recorded with everyone silent. Editors use it to fill gaps in the audio so cuts do not jump.",
            },
            {
              term: "Wild track",
              definition:
                "Audio recorded without the camera rolling, such as an extra line read or a sound effect from a prop.",
            },
            {
              term: "Playback",
              definition:
                "Music or a recorded track played on set so performers can move or sing in time. The sound team then removes it from the final audio.",
            },
            {
              term: "Scratch track",
              definition:
                "A rough placeholder track, often a temporary voiceover or music, used to cut against until the real one is ready. Commercial edits start on scratch voiceover most of the time.",
            },
            {
              term: "Timecode",
              definition:
                "A running clock of hours, minutes, seconds and frames stamped on picture and sound so they can be lined up in the edit.",
            },
            {
              term: "Sound report",
              definition:
                "The sound mixer's log of each take and any notes about it. Post uses it to find the good audio.",
            },
            {
              term: "VO",
              definition:
                "Voiceover, a narrator or character heard but not seen. On commercials it is usually recorded in a studio, after or during the edit, and often needs its own talent contract.",
            },
            {
              term: "ADR",
              definition:
                "Automated dialogue replacement, where a performer re-records lines in a studio to fix or replace the production audio. It is less common in commercials than in features.",
            },
          ],
        },
      ],
    },
    {
      id: "bidding-budgets-money",
      heading: "What do bidding, budget and money terms mean?",
      blocks: [
        {
          type: "paragraph",
          text: "Commercial work is bid, awarded and tracked in its own vocabulary. A structured bid lists assumptions as plainly as it lists lines, which is why a client comparing quotes can ask what each one includes.",
        },
        {
          type: "definitions",
          items: [
            {
              term: "Bid",
              definition:
                "A production company's detailed estimate for a job, submitted to win the work. Once awarded, it becomes the basis for the budget.",
            },
            {
              term: "Triple bid",
              definition:
                "A process in which an agency or client asks three production companies to price the same job. Some brands and agencies require it, often through procurement rules. For the numbers to compare, every bidder needs the same deliverables, usage and revision rounds.",
            },
            {
              term: "Assumptions",
              definition:
                "The facts a bid is built on: number of shoot days, locations, crew size, deliverables, usage and revisions. If an assumption changes, the price changes.",
            },
            {
              term: "Above the line",
              definition:
                "The creative and deal-driven costs, traditionally the director, producers and principal talent. Commercial bid forms may group them differently, so look at how each form defines the split.",
            },
            {
              term: "Below the line",
              definition:
                "The crew, equipment, locations and other costs of physically making the work. This is where most of a shoot's spending sits.",
            },
            {
              term: "Production fee",
              definition:
                "The amount a production company adds to cover its own overhead, risk and margin on top of direct costs. It is also called markup, and how it is shown varies by company.",
            },
            {
              term: "Contingency",
              definition:
                "A reserve inside the bid for unplanned costs, such as weather or a lost day. Some bids show it as its own line, and clients often ask whether unused contingency comes back.",
            },
            {
              term: "Kit fee",
              definition:
                "A payment to a crew member for using their own gear on the job, such as a camera, lights or a sound kit. It is agreed before the shoot and billed separately from the day rate.",
            },
            {
              term: "Hot cost report",
              definition:
                "A daily snapshot of what production has spent and committed so far against the budget. A line producer reads it each morning to catch overtime or vendor surprises before the final cost report.",
            },
            {
              term: "Actuals",
              definition:
                "What a job really cost, as recorded from invoices, payroll and receipts, as opposed to what was budgeted.",
            },
            {
              term: "Cost report",
              definition:
                "A comparison of budget, actuals and projected cost to finish for each line. It is the main tool for seeing where a job will land.",
            },
            {
              term: "Purchase order",
              definition:
                "A written commitment to a vendor for a set amount before the work happens. It lets production track spending it has promised but not yet paid.",
            },
            {
              term: "Petty cash",
              definition:
                "A small float of cash used for minor purchases on a shoot, with every receipt returned and logged.",
            },
            {
              term: "Per diem",
              definition:
                "A daily allowance for meals when crew travel or work away from home. Whether it applies and how it is paid depends on the deal and the contract.",
            },
            {
              term: "Fringes",
              definition:
                "The employer's added costs on top of wages, such as payroll taxes and benefit contributions. A bid has to include them, and a payroll company can tell you the current mix.",
            },
          ],
        },
        {
          type: "checklist",
          title: "Before you compare two bids",
          items: [
            "Confirm both cover the same deliverables, lengths and versions.",
            "Check that both assume the same usage term, media and territory.",
            "Confirm both include the same revision rounds and name who owns approvals.",
            "Check that payroll, insurance, permits, travel and post are in or out of both.",
            "Check that contingency, weather and rush risk are handled the same way.",
            "Make sure neither quote is labor only while the other is full service.",
          ],
        },
      ],
    },
    {
      id: "paperwork-contracts-legal",
      heading: "What do the paperwork, contract and legal terms mean?",
      blocks: [
        {
          type: "paragraph",
          text: "Paperwork protects the job and the people on it. Rules differ by state, by union contract and by deal, so treat these entries as the plain meaning of each term and take specifics to your attorney, broker or payroll company.",
        },
        {
          type: "definitions",
          items: [
            {
              term: "Certificate of insurance",
              definition:
                "A document from an insurance broker that shows a company carries certain coverage. Clients, venues and location owners ask for one before work starts.",
            },
            {
              term: "Additional insured",
              definition:
                "A party, often the client or a location owner, named on a policy so it is covered for claims that come out of the production. Ask your broker what a given request requires.",
            },
            {
              term: "Deal memo",
              definition:
                "A short agreement that sets the key terms of a hire, such as the role, the rate, the days and the kit fee, before the work begins.",
            },
            {
              term: "Start paperwork",
              definition:
                "The forms a crew member or performer signs when starting a job, covering payroll, tax and work eligibility. Many companies send them in advance so the first day is not spent on forms.",
            },
            {
              term: "Location release",
              definition:
                "A signed permission from the owner or manager of a place to film there, usually with the dates, conditions and fee. It is separate from a city permit.",
            },
            {
              term: "Talent release",
              definition:
                "A signed permission from a person to use their image, voice and performance. Production keeps one for every person who appears on camera.",
            },
            {
              term: "Permit",
              definition:
                "Official approval from a city, county or agency to film in a public place. Who issues it, how long it takes and what it covers vary by location.",
            },
            {
              term: "Usage",
              definition:
                "The rules for where, for how long and in which media a finished spot may run. It drives talent payments, music licenses and sometimes the bid itself.",
            },
            {
              term: "Buyout",
              definition:
                "A one-time payment that covers agreed use of a performance or asset instead of ongoing payments. What it covers, and for how long, is spelled out in the contract.",
            },
            {
              term: "Holding fee",
              definition:
                "A payment that keeps a performer's work in use, or the performer unavailable to a competitor, for a further period. The terms live in the performer's agreement.",
            },
            {
              term: "Session fee",
              definition:
                "The payment to a performer for the day of work itself, separate from usage or holding payments.",
            },
            {
              term: "Meal penalty",
              definition:
                "An extra payment owed when crew are not given a meal break within the time a contract or rule allows. The time limits and amounts depend on the agreement or the law, so confirm yours.",
            },
            {
              term: "Golden time",
              definition:
                "A higher pay rate that applies once a work day runs past a long point set by a union agreement. Where it starts and how it works depends on the contract.",
            },
            {
              term: "Work for hire",
              definition:
                "A legal concept under which the hiring party, not the creator, owns what is made. When it applies depends on the facts and sometimes the state, so have your attorney review it.",
            },
            {
              term: "Force majeure",
              definition:
                "A contract clause that covers events nobody controls, such as severe weather or a disaster, and says who bears the cost. Read it before you sign.",
            },
          ],
        },
        {
          type: "note",
          label: "Union rules vary",
          text: "Meal penalties, golden time and turnaround are creatures of the contract. SAG-AFTRA, IATSE and other guilds each set their own rules, and non-union jobs follow the deal and state or local law. Read the agreement that applies to your shoot instead of relying on how another job ran.",
        },
      ],
    },
    {
      id: "post-and-delivery",
      heading: "What do post and delivery terms mean?",
      blocks: [
        {
          type: "paragraph",
          text: "Post has its own language, and the handoff between the editor, the finishing house and the agency runs on it. A bid that is vague here is where the budget usually slips.",
        },
        {
          type: "definitions",
          items: [
            {
              term: "Dailies",
              definition:
                "The footage from each shoot day, made available for review. The director, the agency and the editor watch them to judge what was captured.",
            },
            {
              term: "Offline",
              definition:
                "The first stage of editing, done with lighter copies of the footage so the editor can cut quickly. The creative decisions are made here.",
            },
            {
              term: "Rough cut",
              definition:
                "An early assembly of the best takes in story order, before the timing and polish. It is shown to get reactions on structure.",
            },
            {
              term: "Picture lock",
              definition:
                "The point at which the cut is approved and no more changes to timing are made. Sound, color and graphics work depend on it, so changes after lock cost extra.",
            },
            {
              term: "Online",
              definition:
                "The finishing stage in which the approved cut is rebuilt from the original footage, then corrected, graded and polished. Some people use it for the finishing session as a whole.",
            },
            {
              term: "Conform",
              definition:
                "Rebuilding the offline edit from the full-quality original files so it matches the approved cut shot for shot.",
            },
            {
              term: "Color grade",
              definition:
                "The adjusting of color and contrast to set the final look and keep shots consistent. A colorist does it in a finishing suite.",
            },
            {
              term: "LUT",
              definition:
                "A lookup table, a file that maps one set of colors to another. It is used to preview a look on set or to start a grade.",
            },
            {
              term: "Stems",
              definition:
                "Separate audio groups, such as dialogue, music and effects, delivered so a mix can be rebuilt or versioned without starting over.",
            },
            {
              term: "Textless",
              definition:
                "A version of the spot with no titles, supers or graphics on screen. It lets a new market or language add its own text.",
            },
            {
              term: "Cutdown",
              definition:
                "A shorter version of a spot, such as a shorter cut of a longer spot. Agencies often ask for several lengths, and each one has to be priced.",
            },
            {
              term: "Closed captions",
              definition:
                "Text of the spoken words and key sounds that viewers can turn on. Broadcast and many platforms require them, so budget for the work and check the spec.",
            },
            {
              term: "Ad-ID",
              definition:
                "A unique identifier assigned to a commercial so media outlets can track it. It is required by many broadcasters, and it follows the spot and each version.",
            },
            {
              term: "Deliverables",
              definition:
                "Everything the client is owed at the end of a job: the finished spots, the versions, the file formats, captions, stems and any paperwork. The list belongs in the bid and in the delivery spec.",
            },
          ],
        },
      ],
    },
    {
      id: "agency-and-client",
      heading: "What are the agency and client side terms?",
      blocks: [
        {
          type: "paragraph",
          text: "Commercial work has a layer features lack: the agency and the brand. Their titles and rituals shape how a production company communicates, so these words show up long before the first call time.",
        },
        {
          type: "definitions",
          items: [
            {
              term: "Brief",
              definition:
                "The client's or agency's description of what the work must do, for whom and within what limits. A good production company asks questions about it before bidding.",
            },
            {
              term: "Creative director",
              definition:
                "The agency lead who sets the creative direction of a campaign and approves the idea. They are often on set or watching from video village.",
            },
            {
              term: "Agency producer",
              definition:
                "The agency's own producer, who manages the production company on the agency's behalf, handles the budget conversation and keeps the client informed.",
            },
            {
              term: "Account team",
              definition:
                "The agency people who manage the client relationship. They carry approvals, schedules and scope changes between the client and the creative team.",
            },
            {
              term: "Treatment",
              definition:
                "A director's written pitch for how they would shoot a spot, often with reference images. Agencies compare treatments when choosing who to award.",
            },
            {
              term: "Storyboard",
              definition:
                "A series of drawn or photographed frames that lay out the spot shot by shot. It is the main reference for planning and pricing.",
            },
            {
              term: "Animatic",
              definition:
                "A storyboard set to timing and sound so the spot can be watched like a rough film. Agencies use it to test the pacing.",
            },
            {
              term: "Director's rep",
              definition:
                "The agent or representative who handles a commercial director's work and availability, and brings their reel and treatment to bids.",
            },
            {
              term: "PPM",
              definition:
                "Pre-production meeting, the last full discussion before the shoot, with the agency, the client, the director and the production company. Every open point, such as wardrobe, casting, locations and the schedule, is settled and signed off there.",
            },
            {
              term: "Video village",
              definition:
                "The area on set where monitors let the director, agency and client watch the shot. Keeping it organized keeps the crew from being crowded.",
            },
            {
              term: "Hold",
              definition:
                "A reservation of a person, a place or a piece of gear for given dates without a firm booking. A first hold can be bumped by a second party if it is not confirmed.",
            },
            {
              term: "Clearance",
              definition:
                "A legal check that the music, logos, names, locations and other elements in a spot can be used. Agencies and clients often run it before air.",
            },
            {
              term: "Sign-off",
              definition:
                "Written approval from the client or agency at a stage, such as the script, the cast or the final cut. Production keeps sign-offs so scope and cost changes are traceable.",
            },
            {
              term: "Revision round",
              definition:
                "One cycle of consolidated feedback and changes in post. The bid says how many are included, and extra rounds are a change order.",
            },
          ],
        },
      ],
    },
  ],
  faqs: [
    {
      question: "What do PA, AD, DP and UPM stand for?",
      answer:
        "PA is production assistant, the entry-level crew role that does most of the running. AD is assistant director, who runs the schedule and the floor. DP is director of photography, the head of the camera and lighting look. UPM is unit production manager, who manages the budget and logistics on the ground. Our crew positions guide covers each role in more detail.",
    },
    {
      question: "What does the assistant director say before a take?",
      answer:
        "The order varies a little by set, but it usually runs: quiet on set, roll sound, sound says speed, roll camera, camera says rolling, the slate is called, and then the director says action. After the take the director says cut. As a new hire, stop talking and stop moving the moment you hear the AD call for quiet.",
    },
    {
      question: "Do meal penalties and golden time apply to non-union shoots?",
      answer:
        "Those two terms come from union agreements, so they apply when a union contract covers the crew or talent. A non-union job follows the deal you agreed and the wage and hour rules in the state where you shoot. Confirm with your payroll company or attorney which rules cover your job before you write them into a bid.",
    },
    {
      question: "What is the difference between a bid and an estimate?",
      answer:
        "People use the words loosely. An estimate is a working number built to see what a job might cost. A bid is the priced proposal a production company submits for award, with assumptions, exclusions and usage spelled out. On commercial work the bid is the version the agency compares against others and, once awarded, it becomes the budget.",
    },
    {
      question: "How should a new PA behave on set?",
      answer:
        "Arrive before your call, bring a notebook and a charged phone, and ask a supervisor when you are unsure. Do not walk through a shot, touch another department's gear, or talk during a take. Learn the names of the AD team and the department heads, and say what you are doing out loud when you move around the set.",
    },
  ],
  related: [
    "film-crew-positions",
    "how-to-make-a-call-sheet",
    "video-usage-rights-and-buyouts",
    "ad-id-and-commercial-delivery-specs",
  ],
};

export default article;
