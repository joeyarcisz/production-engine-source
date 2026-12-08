/**
 * Crew day rates by position: the public pages at
 * /production-resources/crew-rates.
 *
 * Every dollar figure on these pages comes from one official source: the wage
 * charts for the 2025 to 2028 IATSE Commercial Production Agreement (CPA),
 * posted by IATSE Local 600 as "2025 IATSE - AICP CPA & NEC Appendix WAGE
 * CHARTS". The table below is the schedule headed October 1, 2026, from
 * Appendix A (within Los Angeles County) and Appendix B (outside Los Angeles
 * County), in cents. A script read it from the PDF's text, so no figure was
 * typed by hand, and the unit test re-derives every column from the hourly
 * scale the way the chart does.
 *
 * Hand-written copy here carries no dollar figures. The page builder formats
 * every figure from the table, so a page's tables, opening line and answers
 * cannot disagree, and next October's update is one table swap.
 *
 * Left out on purpose: the Northeast Corridor appendix (its own rate table),
 * chart classifications no page covers, and directors and assistant directors,
 * who are not classifications on this chart.
 */
import { RESOURCE_BASE_PATH } from "@/lib/growth-content";
import { NOT_PAYROLL, calculatorPath } from "@/lib/production-calculators";
import type {
  HandbookBlock,
  HandbookSection,
  HandbookSource,
} from "@/lib/production-handbook/types";

export const CREW_RATES_BASE_PATH = `${RESOURCE_BASE_PATH}/crew-rates`;

const UPDATED = "2026-12-03";
const CHECKED = "2026-12-03";

/** The schedule these pages quote, and what comes after it. */
export const SCALE = {
  /** The chart's schedule heading. */
  effective: "October 1, 2026",
  /** The last day before the next schedule. */
  ends: "September 30, 2027",
  /** The chart's next schedule heading. */
  next: "October 1, 2027",
  /** The next schedule's raise. The chart's figures and AICP's overview agree on it. */
  nextRaisePercent: 3,
  /** The agreement's last day, per AICP's overview. */
  agreementEnds: "September 30, 2028",
} as const;

// ─── Sources ───────────────────────────────────────────────

export const CPA_WAGE_CHARTS: HandbookSource = {
  title: "2025 IATSE AICP Commercial Production Agreement and NEC Appendix wage charts",
  publisher: "International Cinematographers Guild, IATSE Local 600",
  url: "https://www.icg600.com/sites/default/files/2025-12/2025-2028-IATSE-AICP-Commerical-Production-Agreement-%5BWAGE-CHARTS%5D.pdf",
  dated: "Schedules effective October 30, 2025, October 1, 2026 and October 1, 2027",
  checked: CHECKED,
};

export const AICP_CPA_OVERVIEW: HandbookSource = {
  title: "Overview of the 2025 IATSE Commercial Production Agreement (CPA)",
  publisher: "Association of Independent Commercial Producers (AICP)",
  url: "https://aicp.com/newsletter/article/102025-2025-iatse-cpa",
  dated: "October 15, 2025",
  checked: CHECKED,
};

const SOURCES: HandbookSource[] = [CPA_WAGE_CHARTS, AICP_CPA_OVERVIEW];

// ─── The wage chart ────────────────────────────────────────

export type RateArea = "la" | "outside";

export const RATE_AREAS: readonly RateArea[] = ["la", "outside"];

export const RATE_AREA_LABELS: Record<RateArea, string> = {
  la: "Within Los Angeles County",
  outside: "Outside Los Angeles County",
};

/** An hourly classification, column for column as the chart prints it. Cents. */
export interface HourlyScale {
  basis: "hourly";
  /** Hours 0 to 8. */
  hourly: number;
  /** The 8-hour minimum call. */
  minCall: number;
  /** Time and a half: hours 9 to 12, and the first 12 hours of a 6th day. */
  timeAndHalf: number;
  /** Double time: hours 13 to 15, and the first 12 hours of a 7th day. */
  double: number;
  /** Two and a half times, after 15 hours. */
  over15: number;
  /** Three times, after 18 hours. */
  over18: number;
}

/** A daily on-call classification. Cents. */
export interface DailyScale {
  basis: "daily";
  daily: number;
  sixthDay: number;
  seventhDay: number;
  /** The chart's overtime rate: a tenth of the daily rate, per hour after 13 elapsed hours. */
  overtimeHourly: number;
}

export type Scale = HourlyScale | DailyScale;

export interface Classification {
  /** The name exactly as the chart prints it, footnote marks removed. */
  classification: string;
  la: Scale;
  outside: Scale;
}

function hourly(
  hourlyRate: number,
  minCall: number,
  timeAndHalf: number,
  double: number,
  over15: number,
  over18: number,
): HourlyScale {
  return { basis: "hourly", hourly: hourlyRate, minCall, timeAndHalf, double, over15, over18 };
}

function daily(dailyRate: number, sixthDay: number, seventhDay: number, overtimeHourly: number): DailyScale {
  return { basis: "daily", daily: dailyRate, sixthDay, seventhDay, overtimeHourly };
}

/**
 * The October 1, 2026 schedule. Generated from the chart's text; do not edit
 * a figure by hand. Replace the whole table from the next schedule instead.
 */
export const classifications = {
  directorOfPhotography: {
    classification: "Director of Photography",
    la: hourly(15968, 127744, 23952, 31936, 39920, 47904),
    outside: hourly(15968, 127744, 23952, 31936, 39920, 47904),
  },
  cameraOperator: {
    classification: "Camera Operator",
    la: hourly(9776, 78208, 14664, 19552, 24440, 29328),
    outside: hourly(9776, 78208, 14664, 19552, 24440, 29328),
  },
  firstCameraAssistant: {
    classification: "1st Camera Assistant",
    la: hourly(7072, 56576, 10608, 14144, 17680, 21216),
    outside: hourly(7072, 56576, 10608, 14144, 17680, 21216),
  },
  secondCameraAssistant: {
    classification: "2nd Camera Assistant",
    la: hourly(6494, 51952, 9741, 12988, 16235, 19482),
    outside: hourly(6494, 51952, 9741, 12988, 16235, 19482),
  },
  digitalImagingTechnician: {
    classification: "Digital Imaging Technician",
    la: hourly(9315, 74520, 13973, 18630, 23288, 27945),
    outside: hourly(9315, 74520, 13973, 18630, 23288, 27945),
  },
  chiefLightingTechnician: {
    classification: "Chief Lighting Technician",
    la: hourly(6843, 54744, 10265, 13686, 17108, 20529),
    outside: hourly(6329, 50632, 9494, 12658, 15823, 18987),
  },
  assistantChiefLightingTechnician: {
    classification: "Assistant Chief Lighting Technician",
    la: hourly(6129, 49032, 9194, 12258, 15323, 18387),
    outside: hourly(5669, 45352, 8504, 11338, 14173, 17007),
  },
  lightingTechnician: {
    classification: "Lighting Technician",
    la: hourly(5854, 46832, 8781, 11708, 14635, 17562),
    outside: hourly(5410, 43280, 8115, 10820, 13525, 16230),
  },
  keyGrip: {
    classification: "Key Grip",
    la: hourly(6843, 54744, 10265, 13686, 17108, 20529),
    outside: hourly(6329, 50632, 9494, 12658, 15823, 18987),
  },
  secondGrip: {
    classification: "2nd Grip",
    la: hourly(6129, 49032, 9194, 12258, 15323, 18387),
    outside: hourly(5669, 45352, 8504, 11338, 14173, 17007),
  },
  dollyGrip: {
    classification: "Dolly Grip",
    la: hourly(6348, 50784, 9522, 12696, 15870, 19044),
    outside: hourly(5868, 46944, 8802, 11736, 14670, 17604),
  },
  grip: {
    classification: "Grip",
    la: hourly(5854, 46832, 8781, 11708, 14635, 17562),
    outside: hourly(5410, 43280, 8115, 10820, 13525, 16230),
  },
  soundMixer: {
    classification: "Sound Mixer",
    la: hourly(10907, 87256, 16361, 21814, 27268, 32721),
    outside: hourly(10084, 80672, 15126, 20168, 25210, 30252),
  },
  microphoneBoomOperator: {
    classification: "Microphone Boom Operator",
    la: hourly(7364, 58912, 11046, 14728, 18410, 22092),
    outside: hourly(6804, 54432, 10206, 13608, 17010, 20412),
  },
  deptHeadMakeUpArtist: {
    classification: "Dept. Head Make-Up Artist",
    la: hourly(7793, 62344, 11690, 15586, 19483, 23379),
    outside: hourly(7200, 57600, 10800, 14400, 18000, 21600),
  },
  asstDeptHeadMakeUpArtist: {
    classification: "Asst. Dept. Head Make-Up Artist",
    la: hourly(6779, 54232, 10169, 13558, 16948, 20337),
    outside: hourly(6269, 50152, 9404, 12538, 15673, 18807),
  },
  makeUpArtist: {
    classification: "Make-Up Artist",
    la: hourly(6012, 48096, 9018, 12024, 15030, 18036),
    outside: hourly(5554, 44432, 8331, 11108, 13885, 16662),
  },
  deptHeadHairStylist: {
    classification: "Dept. Head Hair Stylist",
    la: hourly(7793, 62344, 11690, 15586, 19483, 23379),
    outside: hourly(7200, 57600, 10800, 14400, 18000, 21600),
  },
  asstDeptHeadHairStylist: {
    classification: "Asst. Dept. Head Hair Stylist",
    la: hourly(6779, 54232, 10169, 13558, 16948, 20337),
    outside: hourly(6269, 50152, 9404, 12538, 15673, 18807),
  },
  hairStylist: {
    classification: "Hair Stylist",
    la: hourly(6012, 48096, 9018, 12024, 15030, 18036),
    outside: hourly(5554, 44432, 8331, 11108, 13885, 16662),
  },
  propertyMaster: {
    classification: "Property Master",
    la: hourly(6843, 54744, 10265, 13686, 17108, 20529),
    outside: hourly(6329, 50632, 9494, 12658, 15823, 18987),
  },
  scriptSupervisor: {
    classification: "Script Supervisor",
    la: hourly(6843, 54744, 10265, 13686, 17108, 20529),
    outside: hourly(6329, 50632, 9494, 12658, 15823, 18987),
  },
  productionDesignerArtDirector: {
    classification: "Production Designer/Art Director",
    la: daily(136153, 204230, 272306, 13615),
    outside: daily(125882, 188823, 251764, 12588),
  },
} satisfies Record<string, Classification>;

export type ClassificationId = keyof typeof classifications;

export function getClassification(id: ClassificationId): Classification {
  return classifications[id];
}

/** How crews say each classification, for table rows. */
export const CLASSIFICATION_LABELS: Record<ClassificationId, string> = {
  directorOfPhotography: "Director of photography (DP)",
  cameraOperator: "Camera operator",
  firstCameraAssistant: "1st assistant camera (1st AC)",
  secondCameraAssistant: "2nd assistant camera (2nd AC)",
  digitalImagingTechnician: "Digital imaging technician (DIT)",
  chiefLightingTechnician: "Gaffer (chief lighting technician)",
  assistantChiefLightingTechnician: "Best boy electric (assistant chief lighting technician)",
  lightingTechnician: "Lighting technician (electric)",
  keyGrip: "Key grip",
  secondGrip: "Best boy grip (2nd grip)",
  dollyGrip: "Dolly grip",
  grip: "Grip",
  soundMixer: "Sound mixer",
  microphoneBoomOperator: "Boom operator",
  deptHeadMakeUpArtist: "Department head make-up artist",
  asstDeptHeadMakeUpArtist: "Assistant department head make-up artist",
  makeUpArtist: "Make-up artist",
  deptHeadHairStylist: "Department head hair stylist",
  asstDeptHeadHairStylist: "Assistant department head hair stylist",
  hairStylist: "Hair stylist",
  propertyMaster: "Prop master (property master)",
  scriptSupervisor: "Script supervisor",
  productionDesignerArtDirector: "Production designer or art director",
};

// ─── Money and day math ────────────────────────────────────

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** 54744 to "$547.44". */
export function formatCents(cents: number): string {
  return usd.format(cents / 100);
}

/**
 * What an hourly classification's day of the given length pays at scale, in
 * cents: the 8-hour minimum call, then each hour past 8 at the chart's own
 * per-hour figure for its band. This is our arithmetic from the chart, and
 * the pages say so wherever a total appears.
 */
export function dayPay(scale: HourlyScale, hours: number): number {
  if (!Number.isInteger(hours) || hours < 0) {
    throw new RangeError(`hours must be a whole number, got ${hours}`);
  }
  let total = scale.minCall;
  for (let hour = 9; hour <= hours; hour += 1) {
    if (hour <= 12) total += scale.timeAndHalf;
    else if (hour <= 15) total += scale.double;
    else if (hour <= 18) total += scale.over15;
    else total += scale.over18;
  }
  return total;
}

/** A daily classification's shoot day: the daily rate plus overtime past 13 elapsed hours. Cents. */
export function dailyDayPay(scale: DailyScale, elapsedHours: number): number {
  if (!Number.isInteger(elapsedHours) || elapsedHours < 0) {
    throw new RangeError(`elapsedHours must be a whole number, got ${elapsedHours}`);
  }
  return scale.daily + Math.max(0, elapsedHours - 13) * scale.overtimeHourly;
}

/** The day lengths the pages price. */
export const DAY_LENGTHS = [8, 10, 12, 14] as const;

// ─── Positions ─────────────────────────────────────────────

export type CrewDepartment =
  | "Camera"
  | "Grip and electric"
  | "Sound"
  | "Hair and make-up"
  | "Art and props"
  | "Script";

/** The hub lists departments in this order. */
export const CREW_DEPARTMENTS: readonly CrewDepartment[] = [
  "Camera",
  "Grip and electric",
  "Sound",
  "Hair and make-up",
  "Art and props",
  "Script",
];

export interface CrewPosition {
  slug: string;
  department: CrewDepartment;
  /** As a heading or card label: "Gaffer", "1st assistant camera". */
  name: string;
  /** Inside a sentence, after "a": "gaffer", "DIT". */
  noun: string;
  /** Title case, for the search result title: "Gaffer", "1st AC". */
  metaName: string;
  /** Other names for the job. */
  alsoCalled: string[];
  /** The chart classifications on the page. The first is the one `noun` names and the opening line quotes. */
  classificationIds: ClassificationId[];
  /** What the job is. Plain text, no figures. */
  role: string;
  /** Who the job answers to, and who answers to it. */
  reportsTo: string;
  /** What the rate does not pay for in this job. */
  billedSeparately: string;
  /** A rule from the chart's own footnotes that bears on this job. */
  chartNote?: string;
  searchIntents: string[];
}

const SOUND_CREW_NOTE =
  "The chart's footnote sets a basic sound crew of two, a sound mixer and a microphone boom operator. It lets the employer use only a mixer on tests, location looping, PSAs and wild effects recordings, and when the mixer is told at hiring and given a chance to discuss the scope and needs of the job.";

export const crewPositions: CrewPosition[] = [
  {
    slug: "director-of-photography-day-rate",
    department: "Camera",
    name: "Director of photography",
    noun: "director of photography",
    metaName: "Director of Photography",
    alsoCalled: ["DP", "DoP", "cinematographer"],
    classificationIds: ["directorOfPhotography"],
    role: "The director of photography leads the camera department and decides the look of the spot with the director: framing, camera movement and light. On set the DP runs the camera crew and tells the gaffer and key grip what the light and rigging should do.",
    reportsTo: "The DP answers to the director and the producer. The camera operator, the camera assistants, the DIT, the gaffer and the key grip all work to the DP's plan.",
    billedSeparately: "The camera package is billed separately, whether the DP owns it or it comes from a rental house.",
    searchIntents: [
      "dp day rate",
      "director of photography day rate",
      "cinematographer day rate commercial",
      "union dp rate",
    ],
  },
  {
    slug: "camera-operator-day-rate",
    department: "Camera",
    name: "Camera operator",
    noun: "camera operator",
    metaName: "Camera Operator",
    alsoCalled: ["operator", "camera op"],
    classificationIds: ["cameraOperator"],
    role: "The camera operator runs the camera during takes, framing and moving it to the DP's plan. On many commercials the DP operates and no separate operator is hired.",
    reportsTo: "The operator answers to the DP and works closely with the 1st AC, who keeps the shot in focus.",
    billedSeparately: "The camera, lenses and support are billed as the camera package, not as part of the operator's rate.",
    searchIntents: [
      "camera operator day rate",
      "union camera operator rate",
      "camera operator rate commercial",
    ],
  },
  {
    slug: "first-assistant-camera-day-rate",
    department: "Camera",
    name: "1st assistant camera",
    noun: "1st assistant camera",
    metaName: "1st AC",
    alsoCalled: ["1st AC", "focus puller", "1st camera assistant"],
    classificationIds: ["firstCameraAssistant"],
    role: "The 1st assistant camera pulls focus during takes, builds and looks after the camera, and manages the lenses. A soft shot is the 1st AC's to own.",
    reportsTo: "The 1st AC answers to the DP and runs the 2nd AC and, on bigger jobs, a loader.",
    billedSeparately: "Lenses, follow focus and monitors belong to the camera package. Any gear the 1st AC brings, such as a wireless focus kit, is a rental line, not part of scale.",
    searchIntents: [
      "1st ac day rate",
      "first assistant camera day rate",
      "focus puller day rate",
      "union 1st ac rate",
    ],
  },
  {
    slug: "second-assistant-camera-day-rate",
    department: "Camera",
    name: "2nd assistant camera",
    noun: "2nd assistant camera",
    metaName: "2nd AC",
    alsoCalled: ["2nd AC", "clapper loader", "2nd camera assistant"],
    classificationIds: ["secondCameraAssistant"],
    role: "The 2nd assistant camera slates each take, keeps the camera reports, moves and labels the gear, and marks talent's positions for focus.",
    reportsTo: "The 2nd AC answers to the 1st AC.",
    billedSeparately: "Expendables such as tape and slates are budgeted as their own line, not inside the 2nd AC's rate.",
    searchIntents: [
      "2nd ac day rate",
      "second assistant camera day rate",
      "clapper loader day rate",
    ],
  },
  {
    slug: "dit-day-rate",
    department: "Camera",
    name: "DIT",
    noun: "DIT",
    metaName: "DIT",
    alsoCalled: ["digital imaging technician"],
    classificationIds: ["digitalImagingTechnician"],
    role: "The DIT manages the camera's digital files on set: backing up each card, checking the footage and, on many jobs, setting a viewing look for the director and the client.",
    reportsTo: "The DIT answers to the DP and hands the drives to post at wrap.",
    billedSeparately: "The DIT cart, computers and drives are billed as a rental or kit line, separate from scale.",
    searchIntents: [
      "dit day rate",
      "digital imaging technician day rate",
      "union dit rate",
    ],
  },
  {
    slug: "gaffer-day-rate",
    department: "Grip and electric",
    name: "Gaffer",
    noun: "gaffer",
    metaName: "Gaffer",
    alsoCalled: ["chief lighting technician", "CLT"],
    classificationIds: ["chiefLightingTechnician"],
    role: "The gaffer heads the electric department. The gaffer plans and runs the lights and the power that feeds them, and carries out the DP's lighting plan.",
    reportsTo: "The gaffer answers to the DP. The best boy electric and the electrics work for the gaffer.",
    billedSeparately: "The lighting package, any generator and the truck are billed separately, whether they come from the gaffer or a rental house.",
    searchIntents: [
      "gaffer day rate",
      "union gaffer rate",
      "gaffer rate commercial",
      "chief lighting technician rate",
    ],
  },
  {
    slug: "best-boy-electric-day-rate",
    department: "Grip and electric",
    name: "Best boy electric",
    noun: "best boy electric",
    metaName: "Best Boy Electric",
    alsoCalled: ["assistant chief lighting technician", "second electric"],
    classificationIds: ["assistantChiefLightingTechnician"],
    role: "The best boy electric is the gaffer's second in command: runs the electric crew and the lighting truck, orders gear and keeps track of hours and equipment.",
    reportsTo: "The best boy electric answers to the gaffer.",
    billedSeparately: "The lighting package and the truck are billed separately from scale.",
    searchIntents: [
      "best boy electric day rate",
      "assistant chief lighting technician rate",
      "union best boy rate",
    ],
  },
  {
    slug: "lighting-technician-day-rate",
    department: "Grip and electric",
    name: "Lighting technician",
    noun: "lighting technician",
    metaName: "Lighting Technician",
    alsoCalled: ["electric", "set lighting technician", "electrician"],
    classificationIds: ["lightingTechnician"],
    role: "Lighting technicians, usually called electrics, set and move the lights, run cable and distribute power on set.",
    reportsTo: "Electrics answer to the best boy electric and the gaffer.",
    billedSeparately: "The lights, cable and power distribution are part of the lighting package, billed separately from scale.",
    searchIntents: [
      "lighting technician day rate",
      "set electrician day rate",
      "union electric rate",
    ],
  },
  {
    slug: "key-grip-day-rate",
    department: "Grip and electric",
    name: "Key grip",
    noun: "key grip",
    metaName: "Key Grip",
    alsoCalled: [],
    classificationIds: ["keyGrip"],
    role: "The key grip heads the grip department. The key grip builds what holds, shapes and moves the light and the camera without being electrical: stands, flags, frames, rigging and camera support.",
    reportsTo: "The key grip answers to the DP and works beside the gaffer. The best boy grip, the dolly grip and the grips work for the key grip.",
    billedSeparately: "The grip package and the truck are billed separately, whether they come from the key grip or a rental house.",
    searchIntents: [
      "key grip day rate",
      "union key grip rate",
      "key grip rate commercial",
    ],
  },
  {
    slug: "best-boy-grip-day-rate",
    department: "Grip and electric",
    name: "Best boy grip",
    noun: "best boy grip",
    metaName: "Best Boy Grip",
    alsoCalled: ["2nd grip", "second grip"],
    classificationIds: ["secondGrip"],
    role: "The best boy grip is the key grip's second in command: runs the grip crew and the truck, orders equipment and keeps track of hours.",
    reportsTo: "The best boy grip answers to the key grip.",
    billedSeparately: "The grip package and the truck are billed separately from scale.",
    searchIntents: [
      "best boy grip day rate",
      "second grip day rate",
      "union best boy grip rate",
    ],
  },
  {
    slug: "dolly-grip-day-rate",
    department: "Grip and electric",
    name: "Dolly grip",
    noun: "dolly grip",
    metaName: "Dolly Grip",
    alsoCalled: [],
    classificationIds: ["dollyGrip"],
    role: "The dolly grip lays dolly track and pushes the dolly during takes, landing the same marks at the same speed on every take.",
    reportsTo: "The dolly grip answers to the key grip and works closely with the camera operator.",
    billedSeparately: "The dolly and track are part of the grip package, billed separately from scale.",
    searchIntents: [
      "dolly grip day rate",
      "union dolly grip rate",
      "dolly grip rate commercial",
    ],
  },
  {
    slug: "grip-day-rate",
    department: "Grip and electric",
    name: "Grip",
    noun: "grip",
    metaName: "Grip",
    alsoCalled: ["company grip"],
    classificationIds: ["grip"],
    role: "Grips set and move stands, flags, frames and rigging, and help build camera support.",
    reportsTo: "Grips answer to the best boy grip and the key grip.",
    billedSeparately: "Stands, flags and rigging are part of the grip package, billed separately from scale.",
    searchIntents: [
      "grip day rate",
      "union grip rate",
      "film grip pay per day",
    ],
  },
  {
    slug: "sound-mixer-day-rate",
    department: "Sound",
    name: "Sound mixer",
    noun: "sound mixer",
    metaName: "Sound Mixer",
    alsoCalled: ["production sound mixer", "location sound mixer"],
    classificationIds: ["soundMixer"],
    role: "The sound mixer records dialogue and sound on set, chooses and places the microphones with the boom operator, and calls whether a take is clean enough to keep.",
    reportsTo: "The mixer answers to the director and the producer on sound, and runs the boom operator.",
    billedSeparately: "The sound kit (recorder, microphones and wireless) is billed as a separate rental line.",
    chartNote: SOUND_CREW_NOTE,
    searchIntents: [
      "sound mixer day rate",
      "production sound mixer rate",
      "union sound mixer rate",
    ],
  },
  {
    slug: "boom-operator-day-rate",
    department: "Sound",
    name: "Boom operator",
    noun: "boom operator",
    metaName: "Boom Operator",
    alsoCalled: ["microphone boom operator", "boom op"],
    classificationIds: ["microphoneBoomOperator"],
    role: "The boom operator holds the microphone on a pole just out of frame and follows the dialogue, and places wireless microphones on talent.",
    reportsTo: "The boom operator answers to the sound mixer.",
    billedSeparately: "The boom pole, microphones and wireless are part of the sound kit, billed as a separate rental line.",
    chartNote: SOUND_CREW_NOTE,
    searchIntents: [
      "boom operator day rate",
      "boom op day rate",
      "union boom operator rate",
    ],
  },
  {
    slug: "makeup-artist-day-rate",
    department: "Hair and make-up",
    name: "Make-up artist",
    noun: "make-up artist",
    metaName: "Makeup Artist",
    alsoCalled: ["makeup artist", "MUA"],
    classificationIds: ["makeUpArtist", "asstDeptHeadMakeUpArtist", "deptHeadMakeUpArtist"],
    role: "The make-up artist prepares talent for camera and keeps the look the same through the day, touching up between takes. On a bigger job a department head leads the make-up team with an assistant department head.",
    reportsTo: "Make-up answers to the director and the producer on the look, and works with wardrobe and hair.",
    billedSeparately: "Any kit fee for make-up products is agreed in the deal memo, on top of scale.",
    searchIntents: [
      "makeup artist day rate",
      "make-up artist day rate commercial",
      "union makeup artist rate",
    ],
  },
  {
    slug: "hair-stylist-day-rate",
    department: "Hair and make-up",
    name: "Hair stylist",
    noun: "hair stylist",
    metaName: "Hair Stylist",
    alsoCalled: ["hairstylist"],
    classificationIds: ["hairStylist", "asstDeptHeadHairStylist", "deptHeadHairStylist"],
    role: "The hair stylist styles talent's hair for camera and keeps it the same through the day, between takes and setups. On a bigger job a department head leads the hair team with an assistant department head.",
    reportsTo: "Hair answers to the director and the producer on the look, and works with make-up and wardrobe.",
    billedSeparately: "Any kit fee for hair products and tools is agreed in the deal memo, on top of scale.",
    searchIntents: [
      "hair stylist day rate",
      "film hair stylist rate",
      "union hair stylist rate",
    ],
  },
  {
    slug: "prop-master-day-rate",
    department: "Art and props",
    name: "Prop master",
    noun: "prop master",
    metaName: "Prop Master",
    alsoCalled: ["property master"],
    classificationIds: ["propertyMaster"],
    role: "The prop master finds, buys or rents and looks after every object talent handles on camera: the hero product, phones, food, anything in hand. On a commercial the hero product often runs through the prop master.",
    reportsTo: "The prop master answers to the production designer or art director, and to the director on hero props.",
    billedSeparately: "Prop purchases and rentals are budgeted as their own line, not in the prop master's rate.",
    searchIntents: [
      "prop master day rate",
      "property master day rate",
      "union prop master rate",
    ],
  },
  {
    slug: "production-designer-day-rate",
    department: "Art and props",
    name: "Production designer",
    noun: "production designer",
    metaName: "Production Designer",
    alsoCalled: ["art director"],
    classificationIds: ["productionDesignerArtDirector"],
    role: "The production designer creates the look of everything in front of the camera except talent: sets, location dressing, color and props, working with the director and the DP. On a commercial the same person is often credited as art director.",
    reportsTo: "The production designer answers to the director and the producer. The art department and the prop master work to the design.",
    billedSeparately: "Set construction, dressing, props and the rest of the art department are budgeted separately from the designer's rate.",
    searchIntents: [
      "production designer day rate",
      "art director day rate commercial",
      "union art director rate",
    ],
  },
  {
    slug: "script-supervisor-day-rate",
    department: "Script",
    name: "Script supervisor",
    noun: "script supervisor",
    metaName: "Script Supervisor",
    alsoCalled: ["scripty", "continuity supervisor"],
    classificationIds: ["scriptSupervisor"],
    role: "The script supervisor tracks continuity and keeps notes on every take: what was shot, which takes the director liked and what changed between them. Those notes guide the editor.",
    reportsTo: "The script supervisor answers to the director and works beside the 1st AD and the camera team.",
    billedSeparately: "Any kit, such as a tablet and continuity software, is agreed in the deal memo, on top of scale.",
    searchIntents: [
      "script supervisor day rate",
      "union script supervisor rate",
      "script supervisor rate commercial",
    ],
  },
];

// ─── Page builder ──────────────────────────────────────────

export interface CrewRateFaq {
  question: string;
  answer: string;
}

export interface CrewRatePage {
  slug: string;
  department: CrewDepartment;
  /** The breadcrumb and card label. */
  shortName: string;
  /** Search result title, without the " | Production Engine" suffix. */
  metaTitle: string;
  description: string;
  /** The H1. */
  title: string;
  dek: string;
  searchIntents: string[];
  /** Last content review, YYYY-MM-DD. */
  updated: string;
  sections: HandbookSection[];
  faqs: CrewRateFaq[];
  sources: HandbookSource[];
  /** Shown after the opening section with a link to the estimator. */
  estimatorPrompt: string;
  /** Other crew rate slugs, for "More crew rates". */
  related: string[];
}

/** The calculators each crew rate page points to. */
export const CREW_RATE_TOOLS: ReadonlyArray<{ href: string; label: string; text: string }> = [
  {
    href: calculatorPath("film-crew-overtime-calculator"),
    label: "Overtime calculator",
    text: "Turn a non-union day rate into an hourly rate and see what a long day pays.",
  },
  {
    href: calculatorPath("crew-cost-calculator"),
    label: "Crew cost calculator",
    text: "Total a crew budget from day rates and days, with fringe on top.",
  },
];

const ESTIMATOR_PROMPT =
  "One crew member is one line of a budget. See how the estimator prices a whole shoot: sample estimates from real briefs, each with three line-itemed versions of the budget, Minimum, Right and Premium.";

function joinWords(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function upperFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function headlineRate(scale: Scale): number {
  return scale.basis === "hourly" ? scale.hourly : scale.daily;
}

/** "an hour" or "a day", for the rate the chart pays this classification by. */
function per(scale: Scale): string {
  return scale.basis === "hourly" ? "an hour" : "a day";
}

type AreaGap = "same" | "lower" | "higher";

function areaGap(id: ClassificationId): AreaGap {
  const { la, outside } = classifications[id];
  const inside = headlineRate(la);
  const away = headlineRate(outside);
  if (away === inside) return "same";
  return away < inside ? "lower" : "higher";
}

/** The page's sentence on how the two charts compare, computed from the figures. */
export function areaComparison(position: CrewPosition): string {
  const ids = position.classificationIds;
  const gaps = ids.map(areaGap);
  if (ids.length === 1) {
    const { la, outside } = classifications[ids[0]];
    if (gaps[0] === "same") {
      return `The chart sets the same ${position.noun} scale within and outside Los Angeles County: ${formatCents(headlineRate(la))} ${per(la)}.`;
    }
    return `Outside Los Angeles County the chart's ${position.noun} scale is ${gaps[0]}: ${formatCents(headlineRate(outside))} ${per(outside)}, against ${formatCents(headlineRate(la))} within the county.`;
  }
  if (gaps.every((gap) => gap === "same")) {
    return "The chart sets the same scale within and outside Los Angeles County for each of these classifications.";
  }
  if (gaps.every((gap) => gap === gaps[0])) {
    return `Outside Los Angeles County the chart sets each of these classifications ${gaps[0]} than within the county.`;
  }
  return "Some of these classifications are paid differently outside Los Angeles County; the table shows each.";
}

function scaleTable(position: CrewPosition): HandbookBlock {
  const ids = position.classificationIds;
  const multi = ids.length > 1;
  const caption = `${position.name} union scale from ${SCALE.effective}`;
  const basis = classifications[ids[0]].la.basis;
  if (basis === "daily") {
    const rows = ids.flatMap((id) =>
      RATE_AREAS.map((area) => {
        const scale = classifications[id][area];
        if (scale.basis !== "daily") throw new Error(`${id} mixes daily and hourly areas`);
        const row = [
          RATE_AREA_LABELS[area],
          formatCents(scale.daily),
          formatCents(scale.sixthDay),
          formatCents(scale.seventhDay),
          formatCents(scale.overtimeHourly),
        ];
        return multi ? [CLASSIFICATION_LABELS[id], ...row] : row;
      }),
    );
    const columns = ["Area", "Daily rate", "6th day", "7th day", "Overtime per hour after 13 hours"];
    return { type: "table", caption, columns: multi ? ["Classification", ...columns] : columns, rows };
  }
  const rows = ids.flatMap((id) =>
    RATE_AREAS.map((area) => {
      const scale = classifications[id][area];
      if (scale.basis !== "hourly") throw new Error(`${id} mixes daily and hourly areas`);
      const row = [
        RATE_AREA_LABELS[area],
        formatCents(scale.hourly),
        formatCents(scale.minCall),
        formatCents(dayPay(scale, 10)),
        formatCents(dayPay(scale, 12)),
      ];
      return multi ? [CLASSIFICATION_LABELS[id], ...row] : row;
    }),
  );
  const columns = ["Area", "Hourly scale", "8-hour minimum call", "10-hour day", "12-hour day"];
  return { type: "table", caption, columns: multi ? ["Classification", ...columns] : columns, rows };
}

function chartIntro(position: CrewPosition): string {
  const ids = position.classificationIds;
  const window = `These are the rates from ${SCALE.effective}, in force until ${SCALE.ends}.`;
  if (ids.length > 1) {
    const names = ids.map((id) => `the ${lowerFirst(CLASSIFICATION_LABELS[id])}`);
    return `The IATSE Commercial Production Agreement's wage chart sets a separate minimum for ${joinWords(names)}. ${window}`;
  }
  const printed = classifications[ids[0]].classification;
  if (printed.toLowerCase() === position.noun.toLowerCase()) {
    return `The IATSE Commercial Production Agreement's wage chart sets a minimum for the ${position.noun}. ${window}`;
  }
  return `The IATSE Commercial Production Agreement's wage chart lists the ${position.noun} as ${printed}. ${window}`;
}

function unionScaleSection(position: CrewPosition): HandbookSection {
  const primary = classifications[position.classificationIds[0]].la;
  const note: HandbookBlock =
    primary.basis === "hourly"
      ? {
          type: "note",
          label: "Day totals",
          text: "The hourly scale and the 8-hour minimum call are the chart's own figures. The 10-hour and 12-hour day totals are our arithmetic from the chart: the minimum call plus each hour after 8 at the chart's time-and-a-half rate.",
        }
      : {
          type: "note",
          label: "Overtime",
          text: "Every figure in the table is the chart's own. The overtime rate is a tenth of the daily rate, paid for each hour after 13 elapsed hours on tech scout and shoot days.",
        };
  return {
    id: "union-scale",
    heading: `${position.name} union scale on a commercial`,
    blocks: [
      { type: "paragraph", text: chartIntro(position) },
      scaleTable(position),
      note,
      { type: "paragraph", text: areaComparison(position) },
    ],
  };
}

function hourlyDaySection(position: CrewPosition, la: HourlyScale, outside: HourlyScale): HandbookSection {
  const ten = dayPay(la, 10);
  return {
    id: "how-the-day-adds-up",
    heading: `How a ${position.noun}'s union day adds up`,
    blocks: [
      {
        type: "paragraph",
        text: "The chart pays this job by the hour, with an 8-hour minimum call: the first 8 hours are paid even on a shorter day. After 8 hours the hourly rate steps up, and it steps up again after 12, 15 and 18 hours.",
      },
      {
        type: "table",
        caption: `Hour by hour for a ${position.noun}, within Los Angeles County`,
        columns: ["Hours worked", "Rate", "Per hour"],
        rows: [
          ["Hours 1 to 8", "Straight time, paid as an 8-hour minimum call", formatCents(la.hourly)],
          ["Hours 9 to 12", "Time and a half", formatCents(la.timeAndHalf)],
          ["Hours 13 to 15", "Double time", formatCents(la.double)],
          ["After 15 hours", "Two and a half times", formatCents(la.over15)],
          ["After 18 hours", "Three times", formatCents(la.over18)],
        ],
      },
      {
        type: "table",
        caption: `What a ${position.noun}'s day pays at scale, by length`,
        columns: ["Day length", RATE_AREA_LABELS.la, RATE_AREA_LABELS.outside],
        rows: DAY_LENGTHS.map((hours) => [
          `${hours} hours`,
          formatCents(dayPay(la, hours)),
          formatCents(dayPay(outside, hours)),
        ]),
      },
      {
        type: "paragraph",
        text: `Worked example: a ${position.noun} within Los Angeles County works a 10-hour day. The minimum call pays ${formatCents(la.minCall)} for the first 8 hours. Hours 9 and 10 are time and a half at ${formatCents(la.timeAndHalf)} each, ${formatCents(la.timeAndHalf * 2)} together. The day comes to ${formatCents(ten)}, before fringe, penalties or any kit.`,
      },
      {
        type: "paragraph",
        text: "The chart's column headings also price a 6th and a 7th day: time and a half for the first 12 hours of a 6th day, and double time for the first 12 hours of a 7th.",
      },
    ],
  };
}

function dailyDaySection(position: CrewPosition, la: DailyScale, outside: DailyScale): HandbookSection {
  const fourteen = dailyDayPay(la, 14);
  return {
    id: "how-the-day-adds-up",
    heading: `How a ${position.noun}'s union day is paid`,
    blocks: [
      {
        type: "paragraph",
        text: "The chart pays this job a flat daily rate, not an hourly one. A footnote on the Los Angeles County chart sets the daily rate at a quarter of the weekly rate, and the chart's 6th day and 7th day rates pay more.",
      },
      {
        type: "paragraph",
        text: `On tech scout and shoot days, overtime starts after 13 elapsed hours, at a tenth of the daily rate for each hour: ${formatCents(la.overtimeHourly)} an hour within Los Angeles County and ${formatCents(outside.overtimeHourly)} outside it.`,
      },
      {
        type: "paragraph",
        text: `Worked example: a ${position.noun} within Los Angeles County has a 14-hour shoot day. The daily rate is ${formatCents(la.daily)}, and the one hour past 13 adds ${formatCents(la.overtimeHourly)}, for ${formatCents(fourteen)}. That total is our arithmetic from the chart, before fringe or any kit.`,
      },
    ],
  };
}

function daySection(position: CrewPosition): HandbookSection {
  const { la, outside } = classifications[position.classificationIds[0]];
  if (la.basis === "hourly" && outside.basis === "hourly") return hourlyDaySection(position, la, outside);
  if (la.basis === "daily" && outside.basis === "daily") return dailyDaySection(position, la, outside);
  throw new Error(`${position.slug} mixes daily and hourly areas`);
}

function jobSection(position: CrewPosition): HandbookSection {
  const blocks: HandbookBlock[] = [
    { type: "paragraph", text: position.role },
    { type: "paragraph", text: position.reportsTo },
  ];
  if (position.alsoCalled.length > 0) {
    blocks.push({ type: "paragraph", text: `Other names for the job: ${joinWords(position.alsoCalled)}.` });
  }
  if (position.chartNote) blocks.push({ type: "note", label: "On the chart", text: position.chartNote });
  return { id: "the-job", heading: `What a ${position.noun} does on a commercial`, blocks };
}

function leavesOutSection(position: CrewPosition): HandbookSection {
  return {
    id: "what-scale-leaves-out",
    heading: "What union scale leaves out",
    blocks: [
      {
        type: "list",
        items: [
          `Scale is a minimum. An experienced ${position.noun} can negotiate more, and the deal memo sets the rate actually paid.`,
          position.billedSeparately,
          "Fringe comes on top of wages: the employer's payroll taxes and, on a union job, contributions to the IATSE National Benefits Funds. The crew cost calculator adds fringe as a percentage and cites the payroll tax rates.",
          "The day math here counts wages for hours worked only. Any penalty or premium the day earns is extra.",
        ],
      },
      NOT_PAYROLL,
    ],
  };
}

function nonUnionSection(position: CrewPosition): HandbookSection {
  const primary = classifications[position.classificationIds[0]].la;
  const compare =
    primary.basis === "hourly"
      ? "then compare its total with the day lengths above"
      : "then compare its total with the daily rate above";
  return {
    id: "non-union",
    heading: `What a non-union ${position.noun} charges`,
    blocks: [
      {
        type: "paragraph",
        text: `No official table sets non-union rates. A non-union ${position.noun} quotes a day rate, and the deal memo says what it covers: how many hours, when overtime starts and at what rate.`,
      },
      {
        type: "paragraph",
        text: `To compare a non-union quote with scale, put the day rate and the hours it covers into the overtime calculator, ${compare}.`,
      },
    ],
  };
}

function rateAnswer(position: CrewPosition): string {
  const id = position.classificationIds[0];
  const { la } = classifications[id];
  const others =
    position.classificationIds.length > 1
      ? ` The chart sets separate minimums for the ${joinWords(position.classificationIds.slice(1).map((other) => lowerFirst(CLASSIFICATION_LABELS[other])))}, and this page lists each.`
      : "";
  if (la.basis === "hourly") {
    return `On a commercial under the IATSE Commercial Production Agreement, the chart sets ${position.noun} scale at ${formatCents(la.hourly)} an hour within Los Angeles County from ${SCALE.effective}. The 8-hour minimum call is ${formatCents(la.minCall)}, and a 10-hour day at scale comes to ${formatCents(dayPay(la, 10))}.${others}`;
  }
  return `On a commercial under the IATSE Commercial Production Agreement, the chart sets a daily rate of ${formatCents(la.daily)} for a ${position.noun} within Los Angeles County from ${SCALE.effective}, with ${formatCents(la.sixthDay)} for a 6th day and ${formatCents(la.seventhDay)} for a 7th.${others}`;
}

const NEXT_SCHEDULE_ANSWER = `The chart's next schedule takes effect on ${SCALE.next}, with a ${SCALE.nextRaisePercent}% raise on the current one. The agreement runs through ${SCALE.agreementEnds}.`;

const WHO_IT_BINDS_ANSWER =
  "No. The scale applies on jobs by production companies that have signed the IATSE Commercial Production Agreement. AICP's overview says its members are not required to sign, and on a non-union job the deal memo sets the rate.";

function positionFaqs(position: CrewPosition): CrewRateFaq[] {
  return [
    { question: `What is the union day rate for a ${position.noun}?`, answer: rateAnswer(position) },
    {
      question: `Is ${position.noun} scale different outside Los Angeles County?`,
      answer: `The agreement has one wage chart for work within Los Angeles County and another for work outside it. ${areaComparison(position)}`,
    },
    {
      question: `Does a ${position.noun}'s day rate include equipment?`,
      answer: `No. Union scale pays for the ${position.noun}'s time. ${position.billedSeparately}`,
    },
    { question: `When does ${position.noun} union scale go up?`, answer: NEXT_SCHEDULE_ANSWER },
    { question: "Does union scale apply to every commercial?", answer: WHO_IT_BINDS_ANSWER },
  ];
}

function metaTitleFor(position: CrewPosition): string {
  const long = `${position.metaName} Day Rate: Union Scale for Commercials`;
  return long.length <= 58 ? long : `${position.metaName} Day Rate: Commercial Union Scale`;
}

function descriptionFor(position: CrewPosition): string {
  const { la } = classifications[position.classificationIds[0]];
  const name = upperFirst(position.noun);
  const figures =
    la.basis === "hourly"
      ? `${formatCents(la.hourly)} an hour in LA County, ${formatCents(dayPay(la, 10))} for a 10-hour day`
      : `${formatCents(la.daily)} a day in LA County`;
  const long = `${name} union scale from ${SCALE.effective}: ${figures}. From the IATSE commercial wage chart.`;
  return long.length <= 165 ? long : `${name} union scale from ${SCALE.effective}: ${figures}.`;
}

function dekFor(position: CrewPosition): string {
  const { la } = classifications[position.classificationIds[0]];
  if (la.basis === "hourly") {
    return `On a union commercial, ${position.noun} scale is ${formatCents(la.hourly)} an hour within Los Angeles County from ${SCALE.effective}, with an 8-hour minimum call of ${formatCents(la.minCall)}. A 10-hour day at scale comes to ${formatCents(dayPay(la, 10))}. Here is how the day adds up, what scale leaves out and how non-union rates work.`;
  }
  return `On a union commercial, ${position.noun} scale is a daily rate of ${formatCents(la.daily)} within Los Angeles County from ${SCALE.effective}. Here is how the day is paid, what scale leaves out and how non-union rates work.`;
}

/**
 * Hand-ordered related roles: the same department first, then the closest
 * neighbor. Grip and electric are one department in the data but two crews on
 * set, so each role points at its own crew first. Every page is named by
 * exactly three others, so no rate page is left with a single inbound link.
 */
const RELATED_POSITIONS: Record<string, string[]> = {
  "director-of-photography-day-rate": ["camera-operator-day-rate", "first-assistant-camera-day-rate", "key-grip-day-rate"],
  "camera-operator-day-rate": ["first-assistant-camera-day-rate", "second-assistant-camera-day-rate", "best-boy-grip-day-rate"],
  "first-assistant-camera-day-rate": ["second-assistant-camera-day-rate", "dit-day-rate", "script-supervisor-day-rate"],
  "second-assistant-camera-day-rate": ["dit-day-rate", "director-of-photography-day-rate", "lighting-technician-day-rate"],
  "dit-day-rate": ["director-of-photography-day-rate", "camera-operator-day-rate", "sound-mixer-day-rate"],
  "gaffer-day-rate": ["best-boy-electric-day-rate", "lighting-technician-day-rate", "director-of-photography-day-rate"],
  "best-boy-electric-day-rate": ["lighting-technician-day-rate", "gaffer-day-rate", "second-assistant-camera-day-rate"],
  "lighting-technician-day-rate": ["gaffer-day-rate", "best-boy-electric-day-rate", "camera-operator-day-rate"],
  "key-grip-day-rate": ["best-boy-grip-day-rate", "dolly-grip-day-rate", "gaffer-day-rate"],
  "best-boy-grip-day-rate": ["dolly-grip-day-rate", "grip-day-rate", "best-boy-electric-day-rate"],
  "dolly-grip-day-rate": ["grip-day-rate", "key-grip-day-rate", "first-assistant-camera-day-rate"],
  "grip-day-rate": ["key-grip-day-rate", "best-boy-grip-day-rate", "dolly-grip-day-rate"],
  "sound-mixer-day-rate": ["boom-operator-day-rate", "script-supervisor-day-rate", "dit-day-rate"],
  "boom-operator-day-rate": ["sound-mixer-day-rate", "script-supervisor-day-rate", "grip-day-rate"],
  "makeup-artist-day-rate": ["hair-stylist-day-rate", "prop-master-day-rate", "production-designer-day-rate"],
  "hair-stylist-day-rate": ["makeup-artist-day-rate", "prop-master-day-rate", "boom-operator-day-rate"],
  "prop-master-day-rate": ["production-designer-day-rate", "makeup-artist-day-rate", "hair-stylist-day-rate"],
  "production-designer-day-rate": ["prop-master-day-rate", "makeup-artist-day-rate", "hair-stylist-day-rate"],
  "script-supervisor-day-rate": ["boom-operator-day-rate", "sound-mixer-day-rate", "production-designer-day-rate"],
};

function relatedFor(position: CrewPosition): string[] {
  const related = RELATED_POSITIONS[position.slug];
  if (!related) throw new Error(`No related roles listed for ${position.slug}`);
  return related;
}

export function buildCrewRatePage(position: CrewPosition): CrewRatePage {
  return {
    slug: position.slug,
    department: position.department,
    shortName: position.name,
    metaTitle: metaTitleFor(position),
    description: descriptionFor(position),
    title: `${position.name} day rate: union scale for commercials`,
    dek: dekFor(position),
    searchIntents: position.searchIntents,
    updated: UPDATED,
    sections: [
      unionScaleSection(position),
      daySection(position),
      jobSection(position),
      leavesOutSection(position),
      nonUnionSection(position),
    ],
    faqs: positionFaqs(position),
    sources: SOURCES,
    estimatorPrompt: ESTIMATOR_PROMPT,
    related: relatedFor(position),
  };
}

export const crewRatePages: CrewRatePage[] = crewPositions.map(buildCrewRatePage);

// ─── Hub ───────────────────────────────────────────────────

export interface CrewRatesHub {
  metaTitle: string;
  description: string;
  title: string;
  dek: string;
  updated: string;
  sections: HandbookSection[];
  faqs: CrewRateFaq[];
  sources: HandbookSource[];
}

function hubCell(scale: Scale): string {
  return `${formatCents(headlineRate(scale))} ${per(scale)}`;
}

function hubTable(department: CrewDepartment): HandbookBlock {
  const rows = crewPositions
    .filter((position) => position.department === department)
    .flatMap((position) => position.classificationIds)
    .map((id) => {
      const { la, outside } = classifications[id];
      return [
        CLASSIFICATION_LABELS[id],
        hubCell(la),
        hubCell(outside),
        la.basis === "hourly" ? formatCents(dayPay(la, 10)) : "Flat daily rate",
      ];
    });
  return {
    type: "table",
    caption: department,
    columns: ["Position", "Within LA County", "Outside LA County", "10-hour day, LA County"],
    rows,
  };
}

/** Positions whose every classification has the same scale in both areas. */
function samePositions(): CrewPosition[] {
  return crewPositions.filter((position) =>
    position.classificationIds.every((id) => areaGap(id) === "same"),
  );
}

function buildHub(): CrewRatesHub {
  const gaffer = classifications.chiefLightingTechnician.la;
  const same = samePositions().map((position) => position.noun);
  return {
    metaTitle: "Crew Day Rates: Union Scale for Commercial Crews",
    description: `Union scale for ${crewPositions.length} commercial crew positions from the ${SCALE.effective} IATSE wage chart, within and outside LA County, with what a 10-hour day pays.`,
    title: "Crew day rates for commercials",
    dek: `Union scale for ${crewPositions.length} crew positions on a commercial, from the IATSE Commercial Production Agreement's wage chart effective ${SCALE.effective}. Each position's page shows its scale, what a long day pays, and what scale leaves out.`,
    updated: UPDATED,
    sections: [
      {
        id: "scale-by-position",
        heading: "Union scale by position",
        blocks: [
          {
            type: "paragraph",
            text: `Every figure is from the wage chart effective ${SCALE.effective}. The 10-hour day is the 8-hour minimum call plus two hours at time and a half, our arithmetic from the chart. The production designer is paid a flat daily rate, so that row has no 10-hour figure.`,
          },
          ...CREW_DEPARTMENTS.map(hubTable),
        ],
      },
      {
        id: "where-the-numbers-come-from",
        heading: "Where these numbers come from",
        blocks: [
          {
            type: "paragraph",
            text: `IATSE Local 600, the cinematographers' guild, posts the wage charts for the IATSE Commercial Production Agreement, the contract between the union and the AICP. These pages quote the schedule effective ${SCALE.effective}, in force until ${SCALE.ends}.`,
          },
          {
            type: "paragraph",
            text: "The chart has one table for work within Los Angeles County and another for work outside it. It also has a Northeast Corridor appendix with its own rate table, which these pages do not list, and classifications no page here covers, such as the camera loader and special effects.",
          },
          {
            type: "paragraph",
            text: `The next schedule takes effect on ${SCALE.next}, with a ${SCALE.nextRaisePercent}% raise. The agreement runs through ${SCALE.agreementEnds}.`,
          },
        ],
      },
      {
        id: "directors-and-assistant-directors",
        heading: "What about directors and assistant directors?",
        blocks: [
          {
            type: "paragraph",
            text: "Directors and assistant directors are not classifications on the IATSE commercial wage chart, so these pages leave them out.",
          },
        ],
      },
      {
        id: "non-union-rates",
        heading: "What about non-union rates?",
        blocks: [
          {
            type: "paragraph",
            text: "No official table sets non-union crew rates. They are negotiated job by job, and the deal memo sets the day rate, the hours it covers and when overtime starts. Union scale is a fair floor to compare a quote against.",
          },
          {
            type: "paragraph",
            text: "The overtime calculator turns a non-union day rate into an hourly rate, and the crew cost calculator totals a crew budget from day rates, with fringe on top.",
          },
          NOT_PAYROLL,
        ],
      },
    ],
    faqs: [
      {
        question: "What is a union day rate on a commercial?",
        answer: `Most union crew on a commercial are paid by the hour with an 8-hour minimum call, so a day rate is the minimum call plus the overtime past 8 hours. For a gaffer within Los Angeles County, a 10-hour day at scale comes to ${formatCents(dayPay(gaffer, 10))}.`,
      },
      {
        question: "Is union scale lower outside Los Angeles County?",
        answer: `For most positions, yes. The agreement sets one wage chart for work within Los Angeles County and a lower one for work outside it, but it sets the ${joinWords(same)} at the same scale in both.`,
      },
      { question: "When does union scale change?", answer: NEXT_SCHEDULE_ANSWER },
      {
        question: "Do these rates include benefits and payroll taxes?",
        answer: "No. They are wage minimums. The employer's payroll taxes and, on a union job, contributions to the IATSE National Benefits Funds come on top. The crew cost calculator adds them as a fringe percentage.",
      },
      { question: "Does union scale apply to every commercial?", answer: WHO_IT_BINDS_ANSWER },
    ],
    sources: SOURCES,
  };
}

export const crewRatesHub: CrewRatesHub = buildHub();

// ─── Paths ─────────────────────────────────────────────────

export function getCrewRatePage(slug: string): CrewRatePage | undefined {
  return crewRatePages.find((page) => page.slug === slug);
}

export function crewRatePath(slug: string): string {
  return `${CREW_RATES_BASE_PATH}/${slug}`;
}

export function crewRateCanonical(slug: string): string {
  return `https://production-engine.com${crewRatePath(slug)}`;
}

/** The latest review date across the crew rate pages, for the hub and the sitemap. */
export function crewRatesLastUpdated(): string {
  return [crewRatesHub.updated, ...crewRatePages.map((page) => page.updated)].sort().at(-1) as string;
}
