export interface ClientCommunicationTemplate {
  id: string;
  title: string;
  subject: string;
  bodyText: string;
}

export interface ClientCommunicationTemplateContext {
  clientName?: string | null;
  projectName?: string | null;
  senderName?: string | null;
}

export interface RenderedClientCommunicationTemplate {
  subject: string;
  bodyText: string;
}

export const CLIENT_COMMUNICATION_TEMPLATES: readonly ClientCommunicationTemplate[] = [
  {
    id: "inquiry-acknowledgment",
    title: "Inquiry Acknowledgment",
    subject: "Re: [Project / Request Name]",
    bodyText: `Hi [Client Name],

Thanks for reaching out. We have your request and are reviewing it now.

What I understand so far:
- objective: [objective]
- target deliverable(s): [deliverables]
- target timing: [timing]

To route this correctly, please send:
- target launch date
- budget range or working budget posture
- main decision-maker and reviewers
- any brief, references, or existing assets

If helpful, we can schedule a discovery call on [option 1] or [option 2].

Best,
[Name]`,
  },
  {
    id: "discovery-call-confirmation",
    title: "Discovery Call Confirmation",
    subject: "Discovery Call - [Project Name] - [Date]",
    bodyText: `Hi [Client Name],

Confirming our discovery call for [date, time, timezone].

We will cover:
- business objective
- audience and distribution
- deliverables and launch timing
- budget posture
- stakeholders and approval path

Meeting link: [link]

If there is an existing brief, deck, or reference folder, please send it ahead of the call.

Best,
[Name]`,
  },
  {
    id: "discovery-recap",
    title: "Discovery Recap",
    subject: "Discovery Recap - [Project Name]",
    bodyText: `Hi [Client Name],

Thanks again for the call. This note recaps the current understanding of the job.

Current working scope:
- [hero asset]
- [supporting deliverables]
- [known formats / versions]

Key dates:
- target shoot window: [date]
- target delivery or launch: [date]

Open items we still need:
- [open item 1]
- [open item 2]
- [open item 3]

If the above is accurate, we will move into proposal development. If anything needs correction, please reply in-line and we will revise before estimating.

Best,
[Name]`,
  },
  {
    id: "proposal-cover-email",
    title: "Proposal Cover Email",
    subject: "Proposal - [Project Name]",
    bodyText: `Hi [Client Name],

Attached is the proposal for [Project Name].

This package includes:
- scope and deliverables
- assumptions and exclusions
- revision and change-order posture
- schedule logic
- payment milestones

Please review pages or sections covering:
- deliverables
- approval process
- timeline assumptions
- included revision rounds

If budget or timing needs to change, we can re-scope with clear tradeoffs rather than force the wrong plan through the wrong budget.

Best,
[Name]`,
  },
  {
    id: "kickoff-alignment-memo",
    title: "Kickoff Alignment Memo",
    subject: "Kickoff Alignment Memo - [Project Name]",
    bodyText: `Hi [Team],

This note records the operating assumptions confirmed at kickoff on [date].

Project scope:
- [hero deliverable]
- [supporting deliverables]
- [known versions or adaptations]

Schedule:
- prep start: [date]
- shoot date(s): [date]
- first review: [date]
- target delivery: [date]

Approval structure:
- production-company lead: [name]
- client point of contact: [name]
- creative approver: [name]
- cost approver: [name]
- legal / compliance approver: [name]
- release or publication approver: [name]

Known assumptions:
- [assumption 1]
- [assumption 2]

Open items:
- [open item 1] - owner: [name] - due: [date]
- [open item 2] - owner: [name] - due: [date]

We are proceeding on the basis of the above. Any changes affecting cost, schedule, rights, deliverables, or authority should be confirmed in writing.

Best,
[Name]`,
  },
  {
    id: "weekly-status-update",
    title: "Weekly Status Update",
    subject: "Weekly Status - [Project Name] - [Date]",
    bodyText: `Hi [Client Name],

Current status: [Green / Yellow / Red]

Done this week:
- [item]
- [item]

In progress:
- [item]
- [item]

Blocked or at risk:
- [item] - consequence if unresolved: [impact]

Client decisions or materials needed next:
- [item] - due by [date]

Next milestone:
- [milestone] on [date]

Best,
[Name]`,
  },
  {
    id: "missing-assets-overdue-approval",
    title: "Missing Assets Or Overdue Approval",
    subject: "Action Needed - [Project Name] - [Missing Item]",
    bodyText: `Hi [Client Name],

We are still waiting on the following item(s):
- [item]
- [item]

Current effect on the schedule:
- [impact]

To keep the current milestone dates intact, we need these by [date and time].

If that date is not workable, we can revise the schedule, but the current downstream dates will move accordingly.

Best,
[Name]`,
  },
  {
    id: "change-request-decision-record",
    title: "Change Request / Decision Record",
    subject: "Decision Record - [Project Name] - [Requested Change]",
    bodyText: `Hi [Client Name],

This note records the requested change discussed on [date].

Requested change:
[plain-language summary]

Effect on scope:
[added or revised deliverables / work]

Effect on cost:
[none / estimate attached / formal change order to follow]

Effect on schedule:
[none / milestone impact]

To proceed, please confirm approval in writing from [approver name or role].

Best,
[Name]`,
  },
  {
    id: "shoot-day-change-issue-escalation",
    title: "Shoot-Day Change Or Issue Escalation",
    subject: "Immediate Decision Needed - [Project Name] - [Issue]",
    bodyText: `Hi [Client Name],

We need a decision on the following issue before proceeding with [setup / location / scene]:

Issue:
[plain-language issue]

Options:
1. [option] - impact: [time / cost / creative]
2. [option] - impact: [time / cost / creative]

If we do not receive direction by [time], we will proceed with [fallback plan] to protect the day.

Best,
[Name]`,
  },
  {
    id: "review-delivery-feedback-instructions",
    title: "Review Delivery And Feedback Instructions",
    subject: "Review Link - [Project Name] - [Version]",
    bodyText: `Hi [Client Name],

Your review link for [version name] is below:
[link]

Please send one consolidated set of timestamped notes by [date].

For this round, we are asking you to review:
- [performance / pacing / structure / graphics / legal copy]

Please do not use this round to reopen:
- [already approved concept / locked scope / picture-locked structure]

If anything in the notes may affect scope, schedule, rights, or deliverable count, we will flag it before implementation.

Best,
[Name]`,
  },
  {
    id: "conflicting-feedback-hold-note",
    title: "Conflicting Feedback Hold Note",
    subject: "Hold On Revisions Pending Consolidated Notes - [Project Name]",
    bodyText: `Hi [Client Name],

We have received multiple note streams that conflict on the following points:
- [issue]
- [issue]

To keep the edit controlled, we are holding implementation until one consolidated direction is confirmed by [point of contact or approver].

Once we have that single note set, we can proceed immediately.

Best,
[Name]`,
  },
  {
    id: "picture-lock-release-clarification",
    title: "Picture Lock And Release Clarification",
    subject: "Picture Lock Confirmation - [Project Name]",
    bodyText: `Hi [Client Name],

This note confirms picture lock on [version] as of [date].

Picture lock means:
- structure, timing, and shot selection are now considered final

Work still in progress:
- [color]
- [sound]
- [graphics]
- [final mastering]

If structural changes are requested after this point, we will treat them as additional work and quote them separately before proceeding.

Best,
[Name]`,
  },
  {
    id: "final-delivery-handoff",
    title: "Final Delivery Handoff",
    subject: "Final Delivery - [Project Name]",
    bodyText: `Hi [Client Name],

Final deliverables for [Project Name] are ready here:
[delivery link]

Included:
- [file or package]
- [file or package]

Attached or included in the folder:
- delivery manifest
- caption files
- format notes

Status:
- final files in this folder are [release-safe / finish-safe pending stated issue]

Please confirm receipt and download access.

Archive note:
- source and project materials are retained until [date] per the archive policy unless otherwise agreed in writing

Best,
[Name]`,
  },
  {
    id: "complaint-acknowledgment-recovery",
    title: "Complaint Acknowledgment And Recovery",
    subject: "We Are On It - [Project Name / Issue]",
    bodyText: `Hi [Client Name],

I understand the issue you raised regarding [plain-language issue].

I am the point person on this now. We are reviewing the situation immediately and I will update you by [time and date] with the next action.

Current path:
- [immediate action 1]
- [immediate action 2]

If there is any additional context we should factor in before that update, send it directly to me here or call me at [phone].

Best,
[Name]`,
  },
  {
    id: "post-project-check-in-referral-ask",
    title: "Post-Project Check-In And Referral Ask",
    subject: "Quick Follow-Up - [Project Name]",
    bodyText: `Hi [Client Name],

Now that [project or campaign] has been live, two quick questions:
- is everything working correctly on your end from a delivery and usage standpoint
- are there any early results, internal reactions, or follow-up needs we should know about

If the project has been a win on your side, we would also love either:
- a short testimonial we can quote with your approval
- or an introduction to anyone on your team or in your network who could use similar support

If helpful, I can draft the testimonial language to make this easy.

Best,
[Name]`,
  },
];

export function getClientCommunicationTemplate(
  id: string,
): ClientCommunicationTemplate | null {
  return CLIENT_COMMUNICATION_TEMPLATES.find((template) => template.id === id) ?? null;
}

function applyTemplateContext(
  value: string,
  context: ClientCommunicationTemplateContext,
): string {
  const projectName = context.projectName?.trim();
  const clientName = context.clientName?.trim();
  const senderName = context.senderName?.trim() || "Production Team";

  let next = value.replaceAll("[Name]", senderName);

  if (projectName) {
    next = next
      .replaceAll("[Project Name]", projectName)
      .replaceAll("[Project / Request Name]", projectName);
  }

  if (clientName) {
    next = next.replaceAll("[Client Name]", clientName);
  }

  return next;
}

export function renderClientCommunicationTemplate(
  template: ClientCommunicationTemplate,
  context: ClientCommunicationTemplateContext = {},
): RenderedClientCommunicationTemplate {
  return {
    subject: applyTemplateContext(template.subject, context),
    bodyText: applyTemplateContext(template.bodyText, context),
  };
}
