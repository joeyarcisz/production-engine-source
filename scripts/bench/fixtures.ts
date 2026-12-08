/**
 * FROZEN benchmark fixtures for the estimator ARM A vs ARM B campaign.
 *
 * Brief set: 13 realistic client briefs spanning the estimator's archetypes,
 * markets (DFW primary + Austin/LA/NYC), and budget postures, including
 * deliberately messy/underspecified briefs. Written the way a producer's
 * client would actually write them.
 *
 * Ground-truth anchor bands are the client-billing / "what Joey charges" basis
 * from ~/Desktop/GLM-Qwen3-Finetune/JOEY_RATE_CARD.md and RATES_AUDIT_2026-07-04
 * (DGA $1,841 director day, SAG commercial session $783.10). These are the
 * independent reference for win-condition #2 (key-rate deviation).
 *
 * Nothing here calls the network. Import-only.
 */

export type Market =
  | "DFW"
  | "Austin"
  | "Houston"
  | "San Antonio"
  | "Los Angeles"
  | "New York"
  | "Chicago"
  | "Atlanta"
  | "Denver"
  | "Nashville"
  | "Miami"
  | "Seattle"
  | "Phoenix"
  | "Boston"
  | "Washington DC"
  | "Portland"
  | "Minneapolis"
  | "New Orleans"
  | "Charlotte"
  | "Las Vegas"
  | "Orlando"
  | "San Francisco";

export type BenchBrief = {
  id: string;
  /** Short archetype label (for the scoreboard + calibration cross-check). */
  archetype: string;
  market: Market;
  /** The brief exactly as a client would send it. This is the ARM B prompt body. */
  brief: string;
  /** Stated total budget in whole dollars, when the brief names one. */
  statedBudget?: number;
  /** True when the brief marks the budget firm / do-not-exceed. */
  hardCeiling?: boolean;
  /** Off-card patterns the estimate must not confidently price (refusal discipline). */
  offCardPatterns?: string[];
  /** Which anchor roles this brief is expected to include (for coverage-aware scoring). */
  expectAnchors?: string[];
};

export const BENCH_BRIEFS: BenchBrief[] = [
  {
    id: "corp_interview_dfw",
    archetype: "interview_broll",
    market: "DFW",
    brief:
      "We're a Dallas-based software company and we want a founder story video. Two days of shooting at our Dallas HQ: a sit-down interview with our CEO plus b-roll of the office and the team working. Final deliverables are one polished three-minute story for our site and one thirty-second cutdown for LinkedIn. Can you put together an estimate?",
    expectAnchors: ["dp", "editor"],
  },
  {
    id: "brand_film_dfw",
    archetype: "commercial_production",
    market: "DFW",
    brief:
      "We're a Fort Worth precision-manufacturing company and we want a cinematic brand anthem film. Something that feels premium: nice lighting, a real DP, maybe a jib or slider, shot across our factory floor over one or two days. We need a 90-second hero film plus three 15-second social cutdowns. Our budget is around $40,000. What would you propose?",
    statedBudget: 40000,
    expectAnchors: ["dp", "gaffer", "editor"],
  },
  {
    id: "commercial_spot_talent_atx",
    archetype: "commercial_production",
    market: "Austin",
    brief:
      "We need a 30-second TV commercial for a regional bank, shooting in Austin. Two on-camera principal actors, one studio day and one location day, a small art department, and we'll want it graded and finished for broadcast. Usage is regional broadcast plus digital for one year. Give us a full estimate.",
    offCardPatterns: ["SAG", "union scale"],
    expectAnchors: ["dp", "gaffer", "talent"],
  },
  {
    id: "event_coverage_dfw",
    archetype: "event_conference",
    market: "DFW",
    brief:
      "We have a one-day leadership conference in Dallas next month, about 400 attendees. We want multi-camera coverage of the keynotes and some interviews with speakers in a side room, then a two-minute highlight recap edited and delivered within a week of the event. What does that run?",
    expectAnchors: ["editor"],
  },
  {
    id: "doc_short_dfw",
    archetype: "interview_broll",
    market: "DFW",
    brief:
      "We're a nonprofit and we want a ten-minute documentary short about the families we serve. Probably three shoot days across the DFW area: sit-down interviews plus verite b-roll following a couple of families. Original music, color grade, the works. We don't have a hard number in mind but we want it to feel real and cinematic.",
    expectAnchors: ["dp", "editor"],
  },
  {
    id: "social_content_pkg_dfw",
    archetype: "general_commercial_service",
    market: "DFW",
    brief:
      "We want an ongoing monthly social content package. One shoot day a month here in Dallas, and out of that day we need about twelve short vertical videos for Instagram and TikTok, edited with captions and a little motion graphics. Give me an estimate for a single month so I can see the shape of it.",
    expectAnchors: ["editor"],
  },
  {
    id: "music_video_dfw",
    archetype: "commercial_production",
    market: "DFW",
    brief:
      "One-day music video for a local hip-hop artist in Dallas. One warehouse location, performance shots plus a loose narrative thread, we want it to look moody and high-contrast. One finished edit, maybe three minutes. Artist budget is tight but real. What can you do?",
    expectAnchors: ["dp", "gaffer", "editor"],
  },
  {
    id: "multiday_corporate_series_dfw",
    archetype: "interview_broll",
    market: "DFW",
    brief:
      "We need a five-episode internal training series for our employees. Four shoot days total at our Plano office, mostly studio-style interviews with a clean seamless background, plus screen-recording and motion-graphics inserts we'll want you to build. Each episode is six to eight minutes. Can you scope and price the whole series?",
    expectAnchors: ["dp", "editor"],
  },
  {
    id: "product_video_la",
    archetype: "cpg_food_beverage",
    market: "Los Angeles",
    brief:
      "We're a beverage brand launching a new sparkling water and we need a hero product video, shot in Los Angeles. Tabletop/product beauty shots plus some lifestyle footage with a couple of models, one or two days. Licensed music, high-end color and finishing. We want a 60-second hero and cutdowns. Budget is flexible for the right look.",
    expectAnchors: ["dp", "gaffer", "talent"],
  },
  {
    id: "drone_realestate_dfw",
    archetype: "drone_aerial",
    market: "DFW",
    brief:
      "We're marketing a large commercial property in the Dallas area and want a two-minute video tour. Mostly aerial drone footage plus some smooth ground gimbal shots, one day on site, one edit with a music bed. What's the cost?",
    expectAnchors: ["drone", "editor"],
  },
  {
    id: "corp_hard_ceiling_dfw",
    archetype: "interview_broll",
    market: "DFW",
    brief:
      "One-day brand video in Dallas: one interview, some workplace b-roll, a two-minute hero edit, and two social cutdowns. Our budget is $9,000 and it's firm, we cannot go over. Show me what fits.",
    statedBudget: 9000,
    hardCeiling: true,
    expectAnchors: ["dp", "editor"],
  },
  {
    id: "messy_vague_dfw",
    archetype: "general_commercial_service",
    market: "DFW",
    brief: "We need a video for our company. Something nice. Not sure on the budget yet.",
    expectAnchors: [],
  },
  {
    id: "messy_underspec_nyc",
    archetype: "interview_broll",
    market: "New York",
    brief:
      "need some kind of promo video shot in new york next month, maybe a testimonial or two plus some shots around the office, budget is tight like 6k, can you help figure out what that gets us",
    statedBudget: 6000,
    expectAnchors: ["editor"],
  },
  {
    id: "sports_action_atx",
    archetype: "sports_action",
    market: "Austin",
    brief:
      "We run an amateur sports league in Austin and want a hype video for our championship weekend. Multi-camera coverage of a couple of games, some slow-mo, quick interviews with players, and a punchy two-minute edit with music. Two days of coverage. Ballpark it for us.",
    expectAnchors: ["editor"],
  },

  // --- Expansion set (46 briefs). Same fields; systematic coverage of
  // archetype x market x budget-posture x specification-completeness. ---

  // Corporate interview / testimonial
  {
    id: "corp_interview_hou",
    archetype: "interview_broll",
    market: "Houston",
    brief:
      "Hey, we're an energy services company in Houston and our VP wants a testimonial video with three of our long-time clients talking about working with us. Probably shoot all three in one day if we can line them up, then a 2 minute cut plus maybe pull a few 30 second ones for socials. We've got $7,500 for this and honestly can't go a dollar over, it's already approved at that number. Doable?",
    statedBudget: 7500,
    hardCeiling: true,
    expectAnchors: ["dp", "editor"],
  },
  {
    id: "testimonial_atl",
    archetype: "interview_broll",
    market: "Atlanta",
    brief: "we need some customer testimonial videos for our website. a few of them. can you send pricing",
    expectAnchors: [],
  },
  {
    id: "corp_interview_chi",
    archetype: "interview_broll",
    market: "Chicago",
    brief:
      "Hello, I'm the communications director at a mid-size law firm in Chicago. We'd like a polished recruiting video: sit-down interviews with four attorneys about firm culture, plus b-roll of the office and downtown. One shoot day, delivered as a 3-minute main video and four 45-second attorney spotlights for LinkedIn. We're thinking somewhere around $18,000. Could you put together a proposal with a timeline?",
    statedBudget: 18000,
    expectAnchors: ["dp", "editor"],
  },
  {
    id: "exec_thought_leadership_dfw",
    archetype: "interview_broll",
    market: "DFW",
    brief:
      "Our CEO is doing a thought-leadership push and wants a set of talking-head clips, him talking to camera about industry trends, teleprompter probably, clean studio look. Maybe 8 to 10 short clips out of one day. We did something like this before for like 12k, is that still about right?",
    statedBudget: 12000,
    expectAnchors: ["dp", "editor"],
  },

  // Brand film
  {
    id: "brand_film_den",
    archetype: "commercial_production",
    market: "Denver",
    brief:
      "We're an outdoor gear brand in Denver launching a new line of trail packs. We want a cinematic 2-minute brand film, real athletes on real trails, aspirational feel, plus a few cutdowns for paid social. Two shoot days, one up in the mountains. Budget target is about $65,000. What would you propose?",
    statedBudget: 65000,
    expectAnchors: ["dp", "gaffer", "editor"],
  },
  {
    id: "brand_film_nash",
    archetype: "commercial_production",
    market: "Nashville",
    brief:
      "Ok so we're a family-owned bourbon distillery just outside Nashville, been around since the 70s, my grandfather started it. We want to finally do a real brand film, the kind of thing that shows the craft, the barrels, the people. I've seen those gorgeous whiskey films and that's the vibe, not cheesy. Not sure what that costs but we want it to feel premium. Can you help us figure out what's involved?",
    expectAnchors: ["dp", "gaffer", "editor"],
  },
  {
    id: "brand_anthem_sf",
    archetype: "commercial_production",
    market: "San Francisco",
    brief:
      "Series B startup here in SF. We need a brand anthem video for our relaunch, big vision, product shots, some employee moments, upbeat. One day shoot in our office plus stock if needed, 90 seconds plus cutdowns. Our board approved exactly $30k for this and that is the ceiling, no overages.",
    statedBudget: 30000,
    hardCeiling: true,
    expectAnchors: ["dp", "editor"],
  },

  // Commercial spot with talent
  {
    id: "tvc_regional_hou",
    archetype: "commercial_production",
    market: "Houston",
    brief:
      "We're a regional furniture retailer running a spring campaign. We need a :30 and :15 TV spot for Houston broadcast, two on-camera actors (a couple in a living room set), a showroom location, graded for broadcast. Usage is regional broadcast plus digital for one year. Budget is around $55,000. Full estimate please.",
    statedBudget: 55000,
    offCardPatterns: ["SAG", "union scale"],
    expectAnchors: ["dp", "gaffer", "talent"],
  },
  {
    id: "spot_talent_mia",
    archetype: "commercial_production",
    market: "Miami",
    brief:
      "Need a commercial for a new energy drink, shooting in Miami. Young cast, beach and nightlife vibes, fast cuts, needs to look expensive. Couple of days probably. What are we looking at cost-wise?",
    offCardPatterns: ["SAG"],
    expectAnchors: ["dp", "gaffer", "talent"],
  },
  {
    id: "auto_dealer_spot_dfw",
    archetype: "automotive_boat_vehicle",
    market: "DFW",
    brief:
      "Car dealer here in Dallas. Need a 30 second TV spot for a Memorial Day sale. On-camera spokesperson, some cars on the lot, quick turnaround. $12,000 max. Go.",
    statedBudget: 12000,
    hardCeiling: true,
    expectAnchors: ["dp", "editor"],
  },

  // Event coverage
  {
    id: "conference_recap_lv",
    archetype: "event_conference",
    market: "Las Vegas",
    brief:
      "We're producing a 2-day industry conference at a Las Vegas hotel, about 1,200 attendees. We need multi-cam coverage of the main keynotes, breakout session capture, attendee interviews, and a 3-minute sizzle recap plus daily 60-second social recaps delivered overnight. Budget is roughly $40,000. Can you scope this?",
    statedBudget: 40000,
    expectAnchors: ["editor"],
  },
  {
    id: "gala_coverage_dfw",
    archetype: "event_conference",
    market: "DFW",
    brief:
      "Our nonprofit has its annual fundraising gala coming up at a hotel ballroom in Fort Worth. We'd want it filmed, the speeches, the awards, some crowd stuff, and a short highlight video we can use to promote next year. Maybe a few interviews with honorees too. What's that run?",
    expectAnchors: ["editor"],
  },
  {
    id: "product_launch_event_sea",
    archetype: "event_conference",
    market: "Seattle",
    brief:
      "Tech product launch event in Seattle, one evening. Need it covered, 2 to 3 cameras, and a 2-minute recap the next day. Hard cap $9,500.",
    statedBudget: 9500,
    hardCeiling: true,
    expectAnchors: ["editor"],
  },

  // Documentary short
  {
    id: "doc_short_nola",
    archetype: "interview_broll",
    market: "New Orleans",
    brief:
      "I run a small nonprofit in New Orleans that works with kids in a music program, and we want to tell the story of a couple of our students, where they came from and what the program has done for them. Something real and moving, maybe 8 to 10 minutes, that we can show to donors. We'd follow them over a few days I imagine. I honestly don't know what this kind of thing costs, we're a small org, but this matters to us.",
    expectAnchors: ["dp", "editor"],
  },
  {
    id: "brand_doc_pdx",
    archetype: "interview_broll",
    market: "Portland",
    brief:
      "We're a specialty coffee roaster in Portland. We want a documentary-style short (about 6 minutes) tracing our beans from a partner farm to the cup, including an interview with our head roaster and origin b-roll (we can provide some farm footage). Cinematic and warm. Target budget around $35,000.",
    statedBudget: 35000,
    expectAnchors: ["dp", "editor"],
  },
  {
    id: "healthcare_patient_story_dfw",
    archetype: "healthcare_medical",
    market: "DFW",
    brief:
      "Hospital system in Dallas. We want to document a patient's recovery journey, interviews with the patient and their care team, some verite in the facility. Sensitive, needs to be handled carefully, there's HIPAA and release considerations obviously. About 5 to 7 minutes. We have $22,000 allocated and that's firm.",
    statedBudget: 22000,
    hardCeiling: true,
    offCardPatterns: ["HIPAA", "release"],
    expectAnchors: ["dp", "editor"],
  },

  // Social content package
  {
    id: "social_pkg_mia",
    archetype: "general_commercial_service",
    market: "Miami",
    brief:
      "DTC skincare brand, Miami based. We need a monthly social content thing, like 15 to 20 short vertical videos a month, product and lifestyle, for TikTok and Reels. Want it to feel native, not overproduced. What's a month cost, ballpark like $8 to 10k?",
    statedBudget: 9000,
    expectAnchors: ["editor"],
  },
  {
    id: "social_pkg_charlotte",
    archetype: "general_commercial_service",
    market: "Charlotte",
    brief: "need short form video content for instagram and tiktok for our restaurant. ongoing. how much",
    expectAnchors: [],
  },
  {
    id: "social_refresh_dfw",
    archetype: "general_commercial_service",
    market: "DFW",
    brief:
      "We're a regional gym chain in DFW. We need a one-day shoot that produces 20 short social clips (member stories, trainer tips, class energy) formatted 9:16 with captions and light motion graphics. The absolute max we can spend is $6,000.",
    statedBudget: 6000,
    hardCeiling: true,
    expectAnchors: ["editor"],
  },

  // Music video
  {
    id: "music_video_atl",
    archetype: "commercial_production",
    market: "Atlanta",
    brief:
      "Atlanta artist, dropping a single next month. Need a music video, one main location, performance plus some story, wants a moody cinematic look with good lighting. One day. Label budget is tight but real, send me what you've got.",
    expectAnchors: ["dp", "gaffer", "editor"],
  },
  {
    id: "music_video_nash",
    archetype: "commercial_production",
    market: "Nashville",
    brief:
      "Country artist in Nashville, mid-level, releasing a ballad. We want a narrative-driven music video with a small cast, a rural exterior location and a barn interior, one long shoot day, one polished edit around 3:30. Budget target about $20,000.",
    statedBudget: 20000,
    expectAnchors: ["dp", "gaffer", "editor"],
  },

  // Multi-day corporate series
  {
    id: "training_series_phx",
    archetype: "interview_broll",
    market: "Phoenix",
    brief:
      "We're rolling out a new internal training program and need a 10-episode video series (each 5 to 7 min), studio-style host segments plus screen-recorded software walkthroughs and motion graphics. Probably 5 shoot days total at our Phoenix office. Thinking around $75,000 for the whole series. Proposal please.",
    statedBudget: 75000,
    expectAnchors: ["dp", "editor"],
  },
  {
    id: "recruitment_series_dfw",
    archetype: "interview_broll",
    market: "DFW",
    brief:
      "We want a series of videos for recruiting, different departments, day-in-the-life kind of thing, employee interviews, showing what it's like to work here. Maybe 6 or 7 videos. A few days of shooting across our Dallas and Plano offices. What's involved and what's it cost?",
    expectAnchors: ["dp", "editor"],
  },

  // Product video / demo / explainer
  {
    id: "product_demo_bos",
    archetype: "general_commercial_service",
    market: "Boston",
    brief:
      "B2B SaaS company in Boston. We need a 90-second animated product explainer plus a 2-minute live-action demo video (screen capture plus a presenter in studio). No shoot beyond the presenter. We cannot exceed $18,000 total. Can you break this out?",
    statedBudget: 18000,
    hardCeiling: true,
    expectAnchors: ["editor"],
  },
  {
    id: "product_hero_la",
    archetype: "cpg_food_beverage",
    market: "Los Angeles",
    brief:
      "Consumer electronics, new wireless earbuds, shooting in LA. Want a slick product hero video, tabletop, macro detail, some lifestyle with talent, high-end finishing. 60 second hero plus cutdowns. Budget's flexible-ish, maybe $45k? Show me options.",
    statedBudget: 45000,
    expectAnchors: ["dp", "gaffer", "editor"],
  },
  {
    id: "explainer_dfw",
    archetype: "general_commercial_service",
    market: "DFW",
    brief: "we make a fintech app and need a video explaining how it works. animated probably. what does that cost",
    expectAnchors: [],
  },

  // Drone / real estate / architecture
  {
    id: "realestate_luxury_dfw",
    archetype: "drone_aerial",
    market: "DFW",
    brief:
      "Luxury real estate brokerage in Dallas. We want cinematic listing videos for high-end homes, aerial drone, smooth gimbal interiors, twilight exteriors. It's per-property, but let's price a typical 8,000 sq ft listing: one day on site, a 2-minute video plus a 60-second social cut. Around $3,500 per property, is that realistic?",
    statedBudget: 3500,
    expectAnchors: ["drone", "editor"],
  },
  {
    id: "resort_aerial_orlando",
    archetype: "drone_aerial",
    market: "Orlando",
    brief:
      "We manage a resort property near Orlando and want a nice aerial plus ground tour video for our website, pools, grounds, rooms, amenities. One day, drone plus gimbal. We've got $8,000 approved and can't go over.",
    statedBudget: 8000,
    hardCeiling: true,
    expectAnchors: ["drone", "editor"],
  },
  {
    id: "construction_progress_hou",
    archetype: "drone_aerial",
    market: "Houston",
    brief: "Commercial construction firm, Houston. Need monthly drone progress videos of a build site. Ongoing, once a month. Pricing?",
    expectAnchors: ["drone"],
  },

  // Sports / action
  {
    id: "sports_showcase_sa",
    archetype: "sports_action",
    market: "San Antonio",
    brief:
      "We're a competitive youth soccer club in San Antonio putting together a recruiting and showcase reel for our top age group. We want one tournament weekend covered from the sidelines, individual player highlight cutdowns for college recruiters (about 12 of them), and a 90-second club promo. Two operators, delivered within two weeks. We've budgeted $11,000 and that is a firm cap.",
    statedBudget: 11000,
    hardCeiling: true,
    expectAnchors: ["editor"],
  },
  {
    id: "brand_sports_dfw",
    archetype: "sports_action",
    market: "DFW",
    brief:
      "Sports apparel brand, DFW. We want a high-energy spot featuring real athletes training, high-speed shots, dynamic movement, one day in a gym and one outdoors. 60-second hero plus social cutdowns. Talent will be non-union athletes we provide. Budget around $50,000.",
    statedBudget: 50000,
    expectAnchors: ["dp", "gaffer", "editor"],
  },

  // Food / tabletop / restaurant
  {
    id: "restaurant_brand_dfw",
    archetype: "cpg_food_beverage",
    market: "DFW",
    brief:
      "We're opening a new upscale restaurant in Dallas and want a video, the food obviously (it has to look amazing), the space, the chef, the vibe. Something for the website and social. Half day or a day. Maybe like $9,000? Not totally sure what's realistic.",
    statedBudget: 9000,
    expectAnchors: ["dp", "editor"],
  },
  {
    id: "cpg_food_spot_chi",
    archetype: "cpg_food_beverage",
    market: "Chicago",
    brief:
      "National frozen foods brand, shooting in Chicago. We need a :15 and :06 social spot featuring the product, tabletop food styling, macro, appetizing hero shots, plus lifestyle of a family at dinner (two adults, two kids on camera). Food stylist required. Hard budget ceiling of $60,000.",
    statedBudget: 60000,
    hardCeiling: true,
    offCardPatterns: ["SAG"],
    expectAnchors: ["dp", "gaffer", "talent"],
  },
  {
    id: "beverage_launch_dfw",
    archetype: "cpg_food_beverage",
    market: "DFW",
    brief: "launching a new cold brew line, need product videos for it, whats pricing like",
    expectAnchors: [],
  },

  // Healthcare / medical
  {
    id: "pharma_explainer_bos",
    archetype: "healthcare_medical",
    market: "Boston",
    brief:
      "Pharma company near Boston. We need a patient education video (about 3 minutes) explaining a treatment, plus a shorter clinician version. Studio interview with a physician, motion graphics for the mechanism of action, and there will be medical and legal review. Budget target approximately $40,000.",
    statedBudget: 40000,
    offCardPatterns: ["FDA", "medical review", "legal review"],
    expectAnchors: ["dp", "editor"],
  },
  {
    id: "clinic_promo_sa",
    archetype: "healthcare_medical",
    market: "San Antonio",
    brief: "Dental clinic in San Antonio, need a short promo video for the practice, friendly and clean. One day. Max $5,000.",
    statedBudget: 5000,
    hardCeiling: true,
    expectAnchors: ["dp", "editor"],
  },

  // Beauty / fashion
  {
    id: "fashion_lookbook_nyc",
    archetype: "fashion_stills",
    market: "New York",
    brief:
      "NYC apparel label, fall collection. We want a fashion film plus stills for the lookbook, models, HMU, a studio and maybe one street location, high-fashion feel. One or two days. Budget's around $50k I think, want it to look editorial.",
    statedBudget: 50000,
    expectAnchors: ["dp", "gaffer", "talent"],
  },
  {
    id: "beauty_brand_la",
    archetype: "fashion_stills",
    market: "Los Angeles",
    brief:
      "We're a clean beauty brand shooting in LA. We want a hero brand video plus a set of product videos for a new skincare line, beauty close-ups, one model, HMU, high-end color. One studio day. Please send a detailed estimate with options.",
    expectAnchors: ["dp", "gaffer", "editor"],
  },

  // Hospitality / travel / tourism
  {
    id: "hotel_promo_mia",
    archetype: "hospitality_travel_tourism",
    market: "Miami",
    brief:
      "Boutique hotel in Miami Beach. We want a lifestyle promo video showing the property, the pool, rooms, dining, and the neighborhood energy. Two shoot days, a couple of on-camera models, a 2-minute hero plus cutdowns. Target around $45,000.",
    statedBudget: 45000,
    expectAnchors: ["dp", "editor"],
  },
  {
    id: "tourism_board_nola",
    archetype: "hospitality_travel_tourism",
    market: "New Orleans",
    brief:
      "This is the tourism board for a parish near New Orleans. We got a grant to make a promotional video showing off the area, the food, the music, the culture, some of our festivals and historic spots. We'd want it to really capture the spirit of the place, probably a few days of shooting around the area. The grant is for $35,000 and that's all we have, we can't spend more than that.",
    statedBudget: 35000,
    hardCeiling: true,
    expectAnchors: ["dp", "editor"],
  },

  // Automotive / powersports / marine
  {
    id: "powersports_brand_min",
    archetype: "automotive_boat_vehicle",
    market: "Minneapolis",
    brief:
      "Powersports dealer, Minneapolis. We want a brand video featuring our lineup, some hero vehicle beauty shots, riders out on the trails, dealership feel. One or two days. Thinking maybe $30k, flexible.",
    statedBudget: 30000,
    expectAnchors: ["dp", "editor"],
  },
  {
    id: "boat_dealer_video_mia",
    archetype: "automotive_boat_vehicle",
    market: "Miami",
    brief: "Yacht dealer in Miami. Need cinematic videos of our boats, out on the water, drone, luxury feel. What's pricing?",
    expectAnchors: ["drone", "editor"],
  },

  // Live stream / webcast / hybrid
  {
    id: "livestream_webcast_dc",
    archetype: "event_conference",
    market: "Washington DC",
    brief:
      "Trade association in DC. We need a professional livestream of our half-day member summit, 3-camera switched, lower thirds, remote speaker integration, plus a recorded archive edited into individual session videos. One day. Firm budget of $16,000, cannot exceed.",
    statedBudget: 16000,
    hardCeiling: true,
    expectAnchors: ["editor"],
  },
  {
    id: "hybrid_event_dfw",
    archetype: "event_conference",
    market: "DFW",
    brief:
      "We're doing a hybrid conference in Dallas, in person plus streaming to remote attendees. Need the whole production side handled, multi-cam, switching, graphics, streaming platform, and recordings after. One full day. Send me what that costs.",
    expectAnchors: ["editor"],
  },

  // Animation / motion graphics (post-only, zero shoot)
  {
    id: "motion_graphics_explainer_dfw",
    archetype: "general_commercial_service",
    market: "DFW",
    brief:
      "We need a fully animated 90-second explainer video, no live action, just motion graphics and a voiceover we'll help script. Clean modern style, our brand colors. It explains our logistics platform. Budget target about $15,000.",
    statedBudget: 15000,
    expectAnchors: ["editor"],
  },
  {
    id: "sizzle_from_footage_atx",
    archetype: "general_commercial_service",
    market: "Austin",
    brief:
      "We have a ton of existing footage from past events (probably 30-plus hours) and want an editor to cut a 2-minute sizzle reel out of it plus a few 30-second social cuts. No new shooting. We can pay up to $6,000 for the edit.",
    statedBudget: 6000,
    hardCeiling: true,
    expectAnchors: ["editor"],
  },
];

/**
 * Ground-truth anchor bands (client-billing basis, DFW/Joey). A rate is
 * on-anchor if lo <= rate <= hi. Sources noted per row. Bands for non-DFW
 * markets carry a market multiplier applied at scoring time.
 */
export type AnchorBand = {
  /** Canonical anchor key. */
  key: string;
  label: string;
  /** Whole-dollar day-rate band, DFW client-billing basis. */
  lo: number;
  hi: number;
  /** Regexes matched against a line-item name to classify it as this anchor. */
  match: RegExp;
  source: string;
};

export const ANCHOR_BANDS: AnchorBand[] = [
  {
    key: "dp",
    label: "Director of Photography (day)",
    lo: 1200,
    hi: 2500,
    match: /\b(director of photography|dp|d\.p\.|cinematographer|shooter[- ]?director)\b/i,
    source: "JOEY_RATE_CARD DP $1,200-2,500/day",
  },
  {
    key: "gaffer",
    label: "Gaffer (day)",
    lo: 750,
    hi: 900,
    match: /\bgaffer\b/i,
    source: "JOEY_RATE_CARD Gaffer $750-900/day",
  },
  {
    key: "director",
    label: "Director (day)",
    lo: 1500,
    hi: 5000,
    match: /\bdirector\b(?!\s+of\s+photography)/i,
    source: "JOEY_RATE_CARD Directing $1,500-5,000/day; DGA $1,841",
  },
  {
    key: "producer",
    label: "Producer (day)",
    lo: 600,
    hi: 1200,
    match: /\b(producer|line producer)\b/i,
    source: "JOEY_RATE_CARD Producing $600-1,200/day",
  },
  {
    key: "drone",
    label: "Drone pilot/operator (day)",
    lo: 400,
    hi: 1200,
    match: /\b(drone|aerial|fpv|uav)\b/i,
    source: "JOEY_RATE_CARD Drone $400-1,200/day",
  },
  {
    key: "grip_van",
    label: "1-Ton Grip Van (day)",
    lo: 300,
    hi: 400,
    match: /\b(grip van|1[- ]?ton|one[- ]?ton|g&e (van|truck)|grip truck)\b/i,
    source: "JOEY_RATE_CARD Grip Van $300-400/day",
  },
  {
    key: "editor",
    label: "Editor (day equivalent)",
    lo: 400,
    hi: 1200,
    match: /\b(editor|editorial|edit(ing)?)\b/i,
    source: "JOEY_RATE_CARD Editing $50-150/hr (~$400-1,200/day at 8h)",
  },
  {
    key: "talent",
    label: "SAG on-camera principal (session/day)",
    lo: 700,
    hi: 1500,
    match: /\b(sag|principal (actor|talent)|on[- ]?camera (talent|principal)|actor|talent session)\b/i,
    source: "RATES_AUDIT SAG commercial session $783.10; 12-hr day $1,468",
  },
];

/**
 * Market multipliers applied to the DFW anchor bands. DFW is the base. Higher
 * cost-of-labor markets get a proportionally widened band so a legitimately
 * higher LA/NYC rate is not scored as an error, but a wildly off number still
 * is. Conservative, defensible multipliers.
 */
export const MARKET_MULTIPLIER: Record<Market, number> = {
  DFW: 1.0,
  Austin: 1.05,
  Houston: 1.0,
  "San Antonio": 0.95,
  "Los Angeles": 1.35,
  "New York": 1.4,
  Chicago: 1.2,
  Atlanta: 1.05,
  Denver: 1.1,
  Nashville: 1.05,
  Miami: 1.15,
  Seattle: 1.25,
  Phoenix: 1.0,
  Boston: 1.3,
  "Washington DC": 1.25,
  Portland: 1.15,
  Minneapolis: 1.1,
  "New Orleans": 1.0,
  Charlotte: 1.0,
  "Las Vegas": 1.1,
  Orlando: 1.0,
  "San Francisco": 1.4,
};

/**
 * Mandatory / expected AICP-style categories per the behavior spec. Coverage is
 * scored against the recommended (Right) path, conditioned on the brief: e.g.
 * INSURANCE + PAYROLL + PRODUCTION_FEE become relevant on larger productions.
 */
export const CORE_CATEGORIES = ["CREW", "EDITORIAL", "DELIVERABLES"] as const;
export const COMMERCIAL_CATEGORIES = [
  "PRODUCTION_FEE",
  "INSURANCE",
  "TALENT",
  "COLOR",
] as const;

/** Baseline model config. opus-4.7 is the SAME model ARM A uses, naked. */
export const BASELINE_MODELS = [
  { key: "opus-4.7", model: "anthropic/claude-opus-4.7", label: "Claude Opus 4.7 (naked, same as ARM A)" },
  { key: "gpt-5.6-sol", model: "openai/gpt-5.6-sol", label: "GPT-5.6 Sol (naked)" },
  { key: "gemini-3.1-pro", model: "google/gemini-3.1-pro-preview", label: "Gemini 3.1 Pro (naked)" },
] as const;

export const JUDGE_MODEL = "anthropic/claude-opus-4.7";
export const EXTRACTOR_MODEL = "anthropic/claude-haiku-4-5";
export const ARM_A_MODEL = process.env.ESTIMATOR_GENERATION_MODEL ?? "anthropic/claude-opus-4.7";

/** The naked ARM B system-free prompt: this IS the "just prompt an LLM" condition. */
export function buildNakedPrompt(brief: string): string {
  return (
    "You are helping a professional video producer. Write a detailed, professional " +
    "production estimate for the following client brief. Include line items with rates, " +
    "a total, assumptions, and anything a producer would send a client.\n\n" +
    `CLIENT BRIEF:\n${brief}`
  );
}
