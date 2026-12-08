import type { HandbookArticle } from "../types";

const article: HandbookArticle = {
  slug: "ad-id-and-commercial-delivery-specs",
  stage: "Post and delivery",
  metaTitle: "Ad-ID vs ISCI and Commercial Delivery Specs Explained",
  description:
    "What an Ad-ID code is, how it replaced ISCI, what goes on a commercial slate, how loudness rules shape your mix, and why spots fail QC.",
  title: "Ad-ID, ISCI and commercial delivery specs: what to send and what gets rejected",
  dek: "An Ad-ID is the unique code that identifies one version of a commercial. The advertiser or agency registers it and hands it to you, and it has to match on the slate, the file name, the metadata and the traffic instructions. ISCI is the older system it replaced.",
  searchIntents: [
    "Ad-ID vs ISCI",
    "what is an Ad-ID code",
    "commercial delivery specs",
    "broadcast commercial delivery requirements",
    "commercial slate",
  ],
  updated: "2026-12-02",
  sections: [
    {
      id: "what-is-an-ad-id",
      heading: "What is an Ad-ID code and who assigns it?",
      blocks: [
        {
          type: "paragraph",
          text: "An Ad-ID is a unique identifier for one commercial asset. Stations, networks, traffic systems and archives use it to know exactly which spot they are looking at, so nobody has to guess from a file name. Ad-ID is run as a registry by two industry bodies, the Association of National Advertisers and the American Association of Advertising Agencies (the 4A's).",
        },
        {
          type: "paragraph",
          text: "The advertiser or its agency registers the code, not the production company. The agency or advertiser holds a company prefix with the registry and creates a code for each spot. On most jobs your producer asks the agency producer or the traffic contact for the codes before post wraps. If you are the one making up a code, stop and ask who owns the account.",
        },
        {
          type: "paragraph",
          text: "Every version that airs is its own asset. A :30, a :15, a :15 with a different tag, a Spanish version and an HD master each need their own code. One code on two different cuts is how the wrong spot ends up on air.",
        },
        {
          type: "note",
          label: "Format",
          text: "An Ad-ID code is 11 characters: a four-character prefix tied to the company that registered it, then seven characters for the spot. A 12th character can mark an HD or 3D version. Format rules do get updated, so confirm the current structure with the agency or the registry before you build a file name around it.",
        },
      ],
    },
    {
      id: "ad-id-vs-isci",
      heading: "Ad-ID vs ISCI: what changed and why people still say ISCI",
      blocks: [
        {
          type: "paragraph",
          text: "ISCI was the original US system for labeling commercials. It used a short code, and it was built for a world of tape dubs and station traffic sheets. Ad-ID replaced it in the 2000s with a registry that handles far more spots, plus versions and formats, and ties each code to the company that registered it.",
        },
        {
          type: "paragraph",
          text: "People still say ISCI because the word stuck. Plenty of traffic departments, station forms and older producers call the delivery code the ISCI, even when the code on the page is an Ad-ID. A traffic instruction that asks for an ISCI is asking for the commercial's ID. Send the Ad-ID.",
        },
        {
          type: "table",
          caption: "Ad-ID and ISCI side by side",
          columns: ["Detail", "ISCI", "Ad-ID"],
          rows: [
            ["Status", "Legacy. Still used as a nickname.", "The current industry standard in the US"],
            ["Who manages it", "No one. The system was retired.", "A registry run by the ANA and the 4A's"],
            ["Who registers a code", "Agencies and advertisers", "The advertiser or agency, under its own company prefix"],
            ["What you will hear", "\"Send me the ISCI.\"", "\"What's the Ad-ID on the :30?\""],
          ],
        },
      ],
    },
    {
      id: "where-the-code-appears",
      heading: "Where does the Ad-ID go on a delivered spot?",
      blocks: [
        {
          type: "paragraph",
          text: "The same code has to appear everywhere the spot is described. Stations and platforms match the file against the traffic order, and any mismatch can hold the spot even when the picture and sound are perfect.",
        },
        {
          type: "table",
          caption: "Where the Ad-ID has to match",
          columns: ["Place", "What to check"],
          rows: [
            ["Slate", "The code is printed on the slate card at the head of the file."],
            ["File name", "The code is in the file name, usually with the title, length and version."],
            ["Embedded metadata", "If the destination asks for the code in the file's metadata or delivery form, it matches the slate."],
            ["Traffic instructions", "The agency's traffic order lists the same code for the same spot and length."],
          ],
        },
        {
          type: "paragraph",
          text: "Keep one master list of versions with the title, length, code and file name on each line, and build every slate and file name from that list. Typing codes by hand into each slate is how a digit gets swapped.",
        },
      ],
    },
    {
      id: "commercial-slate",
      heading: "What goes on a commercial slate?",
      blocks: [
        {
          type: "paragraph",
          text: "A slate is the title card at the head of a delivered spot, after bars and tone and before the spot starts. It tells a human or a system what the file is. Most destinations publish their own slate requirements, so use theirs when they differ from the list below.",
        },
        {
          type: "table",
          caption: "Typical commercial slate contents",
          columns: ["Field", "What to put there"],
          rows: [
            ["Advertiser", "The client name as the agency writes it"],
            ["Product or campaign", "The product or campaign name"],
            ["Title", "The spot title, matching the agency's approved name"],
            ["Ad-ID", "The code for this exact version"],
            ["Length", "The exact running time, such as :15 or :30"],
            ["Version", "Which cut this is, including any tag, regional or language variant"],
            ["Audio", "What is on each audio track, such as stereo mix and music and effects"],
            ["Date", "The date the master was made"],
            ["Production company and post house", "Who made it, so a station can find you if something is wrong"],
            ["Format", "Frame rate and resolution of the file"],
          ],
        },
        {
          type: "paragraph",
          text: "Keep the slate plain: light text on black, a readable type size, nothing decorative. Many destinations also want a short run of bars and tone ahead of it, and some still expect a two-second black and silent gap before the spot, with a single-frame tone pop two seconds out. Ask the agency's traffic contact what the destination wants, because this is one of the details that varies.",
        },
      ],
    },
    {
      id: "loudness-and-the-mix",
      heading: "What loudness rules apply to a broadcast commercial?",
      blocks: [
        {
          type: "paragraph",
          text: "In the US, the Commercial Advertisement Loudness Mitigation (CALM) Act requires TV stations and pay-TV providers to keep commercials from playing louder than the programs around them. The FCC rules that carry it out became effective in December 2012, and they point to an industry recommended practice from ATSC, the group that sets US digital TV standards, known as A/85. The obligation sits with the stations and distributors, but they pass it down by rejecting spots that measure wrong.",
        },
        {
          type: "paragraph",
          text: "That recommended practice measures loudness as a long-term average, not as peak level, using the K-weighted LKFS scale (the same unit many tools call LUFS). Most US broadcast delivery specs turn it into a target of minus 24 LKFS measured across the whole spot, usually with a tolerance of plus or minus 2 dB, and many add a true-peak ceiling of minus 2 dBTP. Networks and platforms restate the numbers in their own terms, so mix to the spec you were given.",
        },
        {
          type: "list",
          items: [
            "Mix to the delivery target, not to what sounds big in the room. A mix that feels right loud in a suite can measure well over target.",
            "Measure the finished spot, start to finish, with a loudness meter that reports integrated loudness and true peak. Do not trust a peak meter for this.",
            "Do not squash a loud mix with a limiter to hit the number. Pull the whole mix down and keep the dynamics, or it will sound flat once the station applies its own processing.",
            "Check the stereo mix in mono. A mix that collapses or goes hollow in mono can fail technical review.",
            "Keep separate masters when destinations differ. A mix made for broadcast is not the right one for a platform that normalizes loudness on its own, and Europe uses a different standard than the US.",
          ],
        },
        {
          type: "note",
          label: "Check with the mixer",
          text: "Ask your mixer to print the loudness and true-peak readings for each version and keep that report with the delivery. If a station questions a spot, the report answers it in one email.",
        },
      ],
    },
    {
      id: "broadcast-vs-digital",
      heading: "Broadcast vs digital and social deliverables: what to confirm",
      blocks: [
        {
          type: "paragraph",
          text: "Specs for broadcast and for each online platform change, and they differ between networks, stations, ad servers and social placements. Do not carry a number from a past job. Get the current spec sheet for each destination from the agency's traffic or media team, and confirm the items below in writing before you start the finish.",
        },
        {
          type: "table",
          caption: "What to confirm for each destination",
          columns: ["Item", "Broadcast", "Digital and social"],
          rows: [
            ["File type", "Whatever the network or delivery platform lists, often a high-quality master in a broadcast wrapper", "Usually a compressed file the platform names, sometimes with a higher-quality version for the ad server"],
            ["Frame rate and size", "A standard HD size and a US broadcast frame rate, as named by the destination", "Often follows the source frame rate; size depends on the placement"],
            ["Aspect ratio", "Usually 16:9", "16:9, 1:1, 4:5 and 9:16 are all common, and each may need its own reframe"],
            ["Lengths", "Standard spot lengths such as :15, :30 and :60", "Often six seconds to a minute or more, depending on the placement"],
            ["Captions", "Caption data embedded in the file, or a separate caption file if the spec says so", "A caption file, burned-in text, or both, depending on the platform"],
            ["Loudness", "The broadcast target for the destination", "Each platform sets its own; some normalize on playback"],
            ["Slate and leader", "Slate, bars and tone are often required", "Usually none; the file starts on picture"],
            ["Delivery route", "A delivery platform or station portal tied to the traffic order", "An upload to the ad server or platform, or a file hand-off to the agency"],
          ],
        },
        {
          type: "paragraph",
          text: "Cutdowns and reframes are separate deliverables, not exports. A :15 cut from a :30 needs its own Ad-ID, its own slate and its own loudness check. A vertical version needs its own framing pass so that titles and legal text stay readable, and any text that has to meet a legal clearance review needs that review for each version.",
        },
      ],
    },
    {
      id: "delivery-checklist",
      heading: "Commercial delivery checklist",
      blocks: [
        {
          type: "paragraph",
          text: "Run this list for every version, before anything leaves your hands. Most rejected spots fail on an item that was on the list.",
        },
        {
          type: "checklist",
          title: "Before you deliver",
          items: [
            "Get the written spec sheet for each destination, and check its date.",
            "Get a unique Ad-ID from the agency or advertiser for every version, length and language.",
            "Confirm file names, slates and the traffic order show the same code for the same spot.",
            "Fill in the slate fields and spell them the way the agency spells them.",
            "Match bars, tone, slate and leader to the destination's requirements, or confirm none are needed.",
            "Measure loudness and true peak on the finished spot, and save the readings.",
            "Check the mix in mono and fix any phase problems.",
            "Deliver captions in the form the destination asks for, and check them against the final cut.",
            "Keep legal text and disclaimers on screen long enough and inside the safe area.",
            "Keep video levels within legal range, with no clipped whites or crushed color.",
            "Play every file start to finish on a different machine from the one that made it.",
            "List every file, code, destination and send date in the delivery log.",
          ],
        },
      ],
    },
    {
      id: "why-spots-fail-qc",
      heading: "Why do commercials fail quality control at the station?",
      blocks: [
        {
          type: "paragraph",
          text: "Station and distributor quality control checks both the paperwork and the file. A spot that looks fine on your screen can still be bounced. These are the reasons that come up most often, roughly in the order they cause trouble.",
        },
        {
          type: "list",
          ordered: true,
          items: [
            "The Ad-ID is missing, wrong, or does not match between the slate, file name and traffic order.",
            "The loudness measures outside the destination's limit, or the true peak runs too hot.",
            "The file settings do not match the spec: wrong frame rate, wrong size, or the wrong kind of file.",
            "The captions are missing, out of sync, or in the wrong form for the destination.",
            "The running time is not what the traffic order says. A :30 that runs a few frames long can be refused.",
            "The slate, bars or leader are missing or in the wrong place, or the spot does not start where the file says it does.",
            "Video levels run outside legal range, or the picture has flashing that fails a photosensitivity check.",
            "Audio channels are swapped, silent or out of phase.",
            "A version was delivered under the code for a different version.",
          ],
        },
        {
          type: "paragraph",
          text: "When a spot is bounced, ask for the QC report, fix the one thing it names, and resend under the same code unless the content changed. If the content changed, get a new code from the agency first. A rejected spot can cost the media schedule real money, so tell the agency's traffic contact the same day.",
        },
      ],
    },
  ],
  faqs: [
    {
      question: "Does the production company need to buy an Ad-ID?",
      answer:
        "Usually not. The advertiser or its agency registers Ad-IDs under its own company prefix and gives you the codes for each version. Ask the agency producer or traffic contact early. If the agency asks you to create the codes, confirm whose registry account they come from before you do.",
    },
    {
      question: "Can I use the same Ad-ID for the :30 and the :15?",
      answer:
        "No. Each length, language, tag and format version is its own asset, and the registry expects its own code for each. Sharing one code makes it impossible for a station or archive to say which cut aired, and traffic systems may reject the second file as a duplicate.",
    },
    {
      question: "Is -24 LKFS the same as -24 LUFS?",
      answer:
        "For measuring loudness, yes. LKFS and LUFS are two names for the same K-weighted unit. US broadcast documents tend to use LKFS and European ones tend to use LUFS. What matters is the target and the measuring method the destination names, so match those and save the meter reading.",
    },
    {
      question: "Do online and social spots need an Ad-ID?",
      answer:
        "Many agencies assign one anyway so every version can be tracked across broadcast, streaming and online, and some platforms and ad servers ask for it. Whether yours is required depends on the destination and the agency, so ask the traffic contact rather than assuming either way.",
    },
    {
      question: "Who is responsible when a station rejects a spot?",
      answer:
        "It depends on your contract and who handled delivery. If the delivery spec was part of your scope, you are expected to fix and resend. If the agency changed the spec or the code after delivery, that is a change. Put who owns delivery in writing at the start of the job. Who pays for the fix depends on your contract and the delivery spec you agreed to, so check both.",
    },
  ],
  related: [
    "change-orders-and-revision-rounds",
    "video-usage-rights-and-buyouts",
    "film-production-glossary",
  ],
};

export default article;
