import type { HandbookArticle } from "../types";

const article: HandbookArticle = {
  slug: "change-orders-and-revision-rounds",
  stage: "Post and delivery",
  metaTitle: "Video Production Change Orders and Revision Rounds",
  description:
    "How to tell a revision round from a change order in video production, define rounds in the estimate, and write a change order the client approves.",
  title: "Change orders and revision rounds in video production: where one ends and the other starts",
  dek: "A revision changes the work inside the agreed scope. A change order changes the scope, and with it the cost, the schedule or both. Define both in the estimate before the first cut goes out, and scope creep has far less room to start.",
  searchIntents: [
    "video production change order",
    "how many revisions are included in video production",
    "revision rounds video editing",
    "scope creep video production",
    "what is a change order in video production",
  ],
  updated: "2026-12-02",
  sections: [
    {
      id: "revision-vs-change-order",
      heading: "What is the difference between a revision round and a change order?",
      blocks: [
        {
          type: "paragraph",
          text: "A revision round adjusts the approved deliverable. A change order adds, replaces, expands or re-scopes it. That one sentence settles most arguments, so put it in the estimate where the client can read it before anything is shot.",
        },
        {
          type: "paragraph",
          text: "Revisions live inside the concept, the script, the deliverable count and the lengths the client already approved. Trimming a beat, tightening timing, swapping a take, fixing a typo in a supered line, nudging a color or a mix level: these are revisions. They are what a round is for, and the price already covers them up to the number of rounds you wrote down.",
        },
        {
          type: "paragraph",
          text: "A change order covers work the estimate never priced. A new cut length, a new aspect ratio, a different creative direction, a new shot that needs a pickup or reshoot, a wider usage term: each one adds labor, risk or both. The client may well want it, and you may well want to do it. The point is that it gets its own approval, its own cost and its own schedule effect, tracked apart from the original job.",
        },
        {
          type: "note",
          label: "Why it matters",
          text: "Scope creep is work added after agreement with no matching change in price, schedule or sign-off. It rarely arrives as one big ask. It arrives as a string of small ones, each reasonable on its own.",
        },
      ],
    },
    {
      id: "define-rounds",
      heading: "How many revisions are included in video production?",
      blocks: [
        {
          type: "paragraph",
          text: "There is no industry standard number. Two rounds of client notes is a common starting point, and larger campaigns sometimes carry three. What matters more than the count is whether the estimate says what a round is. Without a definition, every email from the client becomes an argument about whether it was round two or round four.",
        },
        {
          type: "paragraph",
          text: "Write the definition as a sequence: the client sends one consolidated set of notes, you make the changes, you deliver one new version. That is one round. Notes that arrive after that delivery and before approval start the next round. A second email with a few extra thoughts on the same version folds into the same round only if it reaches you before you start work.",
        },
        {
          type: "paragraph",
          text: "Name one person who owns the feedback. That person gathers every opinion on the client side, settles the conflicts and sends a single list. If two executives disagree about the length of a product shot, that is their conversation to finish, not yours to referee in the timeline.",
        },
        {
          type: "paragraph",
          text: "State which stages the rounds cover. Most producers write rounds against the offline edit, where story and pacing are still moving. Online and finishing, color and the mix usually get a narrower allowance, because by then the picture should be locked. A typical line reads something like: rounds apply to the offline edit, and finishing, color and mix each include one pass of notes on a locked picture.",
        },
        {
          type: "paragraph",
          text: "Also say what the round does not include: extra versions, a new music direction, reopening picture after lock, and notes from people outside the approval chain.",
        },
      ],
    },
    {
      id: "change-triggers",
      heading: "Is this request a revision or a change order?",
      blocks: [
        {
          type: "paragraph",
          text: "Use the table below as a starting point, then adjust it to your own agreement. Where the answer is \"it depends,\" the reason in the last column tells you what to check.",
        },
        {
          type: "table",
          caption: "Common client requests and how to treat them",
          columns: ["What the client asks for", "Revision or change order", "Why"],
          rows: [
            ["Fix a typo in a title card", "Revision", "Corrects an item inside the approved deliverable. It becomes a change order if the final package was already approved and delivered, and outputs must be redone and redistributed."],
            ["Swap in a corrected logo the client supplies", "Revision", "A small swap inside scope. It turns into a change order if the file arrives late, is the wrong spec, or needs a rebuilt graphic."],
            ["Tighten pacing, trim a beat, swap a take", "Revision", "This is the work a round exists to do."],
            ["A different length (a longer or shorter cut)", "Change order", "A new deliverable with its own edit, mix and quality control."],
            ["A new aspect ratio or platform version", "Change order", "Unless the estimate lists it. Each version needs its own layout, export and check."],
            ["A different creative direction or concept", "Change order", "Creative rework outside the approved scope."],
            ["Notes from a new stakeholder after consolidated feedback", "Depends", "Usually a change order. The approval chain grew. The cost is in the extra round and the schedule slip."],
            ["A wider territory, longer term or new media in the usage", "Change order", "A licensing and talent question, not an edit question. See the usage rights article."],
            ["A new shot, a pickup or a reshoot", "Change order", "Needs a production day or a pickup scope, not edit time."],
            ["Replacing music after approval", "Depends", "Revision if the track was still open. Change order if the client changes their mind after lock, or the new track carries its own license."],
            ["More color or mix tweaks", "Depends", "A revision within the included round. A change order if they repeat past the included passes, or if the problem came from source material you did not control."],
            ["Raw footage or project files", "Change order", "A separate deliverable with media management, licensing and release questions."],
          ],
        },
      ],
    },
    {
      id: "write-change-order",
      heading: "How do you write a change order?",
      blocks: [
        {
          type: "paragraph",
          text: "Keep it to one page. An email works if the client's approval comes back in writing; a signed form is better on bigger jobs. Either way, the document has to answer five questions, in this order.",
        },
        {
          type: "list",
          ordered: true,
          items: [
            "The change: what is being added, replaced or reworked, described so a stranger could tell whether it was delivered.",
            "The reason: what triggered it, such as a new version request, notes after lock, a late asset or a new approver. State it neutrally, with no blame.",
            "The schedule effect: whether delivery dates move, by how much, and what the client has to provide by when to hold the new date.",
            "The cost effect: the added amount, kept in the estimate's own terms (an added edit day, a flat version fee, a pickup day) and shown as a separate line from the original contract. Do not quote the number in conversation before it is in writing.",
            "The approver: the named person with authority to approve, the date, and a line stating that work on the change begins once approval is received.",
          ],
        },
        {
          type: "paragraph",
          text: "Get approval before you start. A change order approved first is an agreement. One submitted after the work is done is a bill the client can dispute. Whether the charge holds depends on the contract, so have an attorney review the terms that govern changes. If a deadline makes a signed form impractical, get written acknowledgment by email that the work is authorized, then follow with the formal document as soon as you can.",
        },
        {
          type: "paragraph",
          text: "Track change orders on their own line, apart from the original budget. When the job closes, you can show exactly what the base scope cost and what the client added.",
        },
      ],
    },
    {
      id: "raise-it-without-friction",
      heading: "How do you raise a change order without souring the relationship?",
      blocks: [
        {
          type: "paragraph",
          text: "Raise it before you do the work, not after. A client who hears about a cost while the request is still fresh can decide, adjust or drop it. A client who sees it on the final invoice can only dispute it. Tie the conversation to the agreed scope and keep the tone factual: this is what was agreed, this is what the new request adds.",
        },
        {
          type: "paragraph",
          text: "Put four things in writing: the change, the reason, the effect on the schedule and the effect on the cost. Then give the client options, so the choice is theirs. Get written approval before the work starts.",
        },
        {
          type: "list",
          items: [
            "Do it as a change order, with the added cost and any new delivery date.",
            "Swap it for something already in scope, so the total stays where it is.",
            "Hold it for a later round or a later phase.",
          ],
        },
      ],
    },
    {
      id: "late-feedback",
      heading: "What do you do when feedback arrives late or from new stakeholders?",
      blocks: [
        {
          type: "paragraph",
          text: "Route it back through the one person who owns the feedback, and keep working to the approved direction until that person says otherwise. Do not quietly absorb a late executive note. It teaches the client that approval means nothing.",
        },
        {
          type: "paragraph",
          text: "If notes conflict, do not pick a winner. Say you have received two directions and ask which takes precedence. When the disagreement is creative and time is short, cutting both versions side by side can settle it faster than another round of messages, but treat the second version as extra work and note it as such.",
        },
        {
          type: "paragraph",
          text: "Late notes after an approval milestone are one of the most frequent change order triggers. The estimate should say in advance that feedback comes from one authorized person, and that conflicting or late comments from additional people after approval may need a change order and a revised schedule.",
        },
        {
          type: "paragraph",
          text: "Set feedback deadlines in the schedule. If notes are due on a given day and arrive three days later, the delivery date moves by those three days, and the email that says so should go out the same day.",
        },
        {
          type: "paragraph",
          text: "Be careful with early sharing. If the client wants to show an unfinished cut to a wider group, label it as unfinished, mark it as private and not for posting, and expect more notes from people outside the chain. Put review links and rough cuts under a line in the agreement that says they are for the approval process only until final delivery is approved.",
        },
        {
          type: "note",
          label: "Lock means lock",
          text: "Once picture is locked, color, mix, graphics finish and final outputs begin. Story or structure changes after that point reopen post, and they need a change approval before anyone touches the timeline.",
        },
      ],
    },
    {
      id: "checklists",
      heading: "Checklists for the estimate and for the edit",
      blocks: [
        {
          type: "checklist",
          title: "In the estimate and agreement",
          items: [
            "List deliverables exactly: count, length, aspect ratio, platform, language, final format.",
            "State the number of included rounds, and define one round.",
            "Name which stages the rounds cover: offline edit, online and finishing, color, mix.",
            "Name one approval owner on the client side, and set a feedback deadline for each round.",
            "Write a plain statement of what is a revision and what is a change.",
            "Show the rate basis for extra work: edit time, versions and re-opened projects.",
            "Define picture lock, with the effect of changes after it.",
            "List raw footage and project files as excluded unless priced.",
            "Add a clause on late feedback and its effect on the delivery date.",
            "Limit rough cuts and review links to the approval process.",
          ],
        },
        {
          type: "checklist",
          title: "During the edit",
          items: [
            "Confirm in writing who the approval owner is before the first cut goes out.",
            "Send each cut with a note saying which round it answers and how many remain.",
            "Ask for one consolidated list. Send it back in summary form and get a yes before you start.",
            "Log every request against the agreement: revision, change order or question.",
            "Name versions so the latest one is never in doubt, and keep earlier ones.",
            "Send change orders the day the trigger appears, and wait for approval.",
            "Say when the last included round begins.",
            "Record the approval of each milestone, including picture lock, in writing.",
            "Accept only finishing notes after lock unless a change order is approved.",
          ],
        },
      ],
    },
  ],
  faqs: [
    {
      question: "Can I charge for revisions that are my own mistakes?",
      answer: "Usually not. Most agreements treat fixing your own errors as part of the job, and it should not use up a client round. A wrong take, a sync error or a misspelled name you were given correctly are yours to fix. Check what your contract says, and keep the line clear in it: errors by the production company are corrected at no charge, and changes of mind are rounds.",
    },
    {
      question: "What if the client says they want unlimited revisions?",
      answer: "Offer a defined number of rounds with a clear definition and a stated rate for extra ones. Unlimited rounds mean the price has no ceiling on your side while the client's cost stays fixed, so the job stops finishing. If they need flexibility, price a larger set of rounds up front rather than leaving it open.",
    },
    {
      question: "Does a change order need a signature?",
      answer: "It needs written approval from someone with authority to approve. A signature on a form is the clearest evidence, but a reply email that states approval can work for smaller changes. Check your agreement and, for larger amounts, ask your attorney what your contract requires. Do not start the work on a verbal yes.",
    },
    {
      question: "Is adding a new version of the video a revision?",
      answer: "No. A new length, aspect ratio, platform or language is a new deliverable. Each one needs its own edit work, graphics adjustment, mix and quality check. List the versions you are pricing in the estimate, and treat any not on the list as a change order.",
    },
    {
      question: "What happens if the client approves a cut and then sends more notes?",
      answer: "Restate that the cut was approved on the date they confirmed. Offer to reopen it as a change order with its cost and schedule effect. If the new note is a small finishing fix and you are willing to absorb it, say so once, so it reads as a courtesy and not a new rule.",
    },
  ],
  related: [
    "video-production-brief-questions",
    "video-usage-rights-and-buyouts",
    "ad-id-and-commercial-delivery-specs",
    "how-much-does-a-commercial-cost",
  ],
  productNote:
    "In Production Engine, change orders are submitted, approved or rejected against the job, and overage requests move through approval steps, so the agreement lives in the record instead of a hallway conversation.",
  featureSlug: "production-budgeting-software",
};

export default article;
