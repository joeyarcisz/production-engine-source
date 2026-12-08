import type {
  ProductionCellType,
  ProductionDocumentColumn,
  ProductionDocumentField,
  ProductionDocumentSection,
  ProductionDocumentTemplate,
} from "./production-document-library-types";

export const PRODUCTION_DOCUMENT_CATEGORIES = [
  "Planning",
  "Client & Scope",
  "Budget & Finance",
  "Crew",
  "Talent & Rights",
  "Locations & Safety",
  "Equipment",
  "On Set & Wrap",
  "Post & Delivery",
] as const;

type TemplateInput = Omit<
  ProductionDocumentTemplate,
  "slug" | "version" | "sections"
> & {
  sections: ProductionDocumentSection[];
};

const scalar = (
  name: string,
  label: string,
  type: ProductionCellType | "textarea" = "text",
  options: Pick<
    ProductionDocumentField,
    "required" | "options" | "helpText"
  > = {},
): ProductionDocumentField => ({ name, label, type, ...options });

const column = (
  name: string,
  label: string,
  type: ProductionCellType = "text",
  options: Pick<
    ProductionDocumentColumn,
    "required" | "options" | "helpText" | "calculation"
  > = {},
): ProductionDocumentColumn => ({ name, label, type, ...options });

const table = (
  name: string,
  label: string,
  columns: ProductionDocumentColumn[],
  options: Pick<ProductionDocumentField, "required" | "helpText"> = {},
): ProductionDocumentField => ({
  name,
  label,
  type: "table",
  columns,
  ...options,
});

const section = (
  title: string,
  fields: ProductionDocumentField[],
  description?: string,
): ProductionDocumentSection => ({
  title,
  fields,
  ...(description ? { description } : {}),
});

const source = (id: string, filename: string, sha256: string) => ({
  id,
  filename,
  sha256,
});

const slugify = (name: string) =>
  `starter-${name
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;

const commonSection = (): ProductionDocumentSection =>
  section("Document details", [
    scalar("documentTitle", "Document title", "text", { required: true }),
    scalar("documentDate", "Document date", "date", { required: true }),
    scalar("preparedBy", "Prepared by", "text", { required: true }),
  ]);

const agreementSection = (): ProductionDocumentSection =>
  section(
    "Agreement wording",
    [
      scalar("agreementText", "Agreement text", "textarea", {
        required: true,
        helpText: "Add the agreement wording you use for this project.",
      }),
    ],
    "Use wording approved for this project. This library does not provide legal clauses.",
  );

const template = (input: TemplateInput): ProductionDocumentTemplate => ({
  ...input,
  slug: slugify(input.name),
  version: 1,
  sections: [
    commonSection(),
    ...input.sections,
    ...(input.requiresAgreementText ? [agreementSection()] : []),
  ],
});

export const PRODUCTION_DOCUMENT_TEMPLATES: ProductionDocumentTemplate[] = [
  template({
    name: "Creative Brief",
    description:
      "Establish the audience, objective, message and deliverables before work starts.",
    category: "Planning",
    storageCategory: "PRODUCTION",
    keywords: [
      "creative brief",
      "campaign",
      "audience",
      "objective",
      "message",
    ],
    source: source(
      "d0522",
      "PRODUCTION_DOCUMENTS__preproduction-creative-brief.md",
      "4fa57cf158f5083e921f4aa568cc5351ccdbd93c428c58f38831948e19c60bbf",
    ),
    sections: [
      section("Campaign direction", [
        scalar("clientName", "Client or brand"),
        scalar("campaignName", "Campaign name"),
        scalar(
          "objective",
          "Business and communication objective",
          "textarea",
          { required: true },
        ),
        scalar("audience", "Audience", "textarea", { required: true }),
        scalar("keyMessage", "Single-minded message", "textarea", {
          required: true,
        }),
        scalar("reasonsToBelieve", "Reasons to believe", "textarea"),
        scalar("tone", "Tone and brand voice", "textarea"),
        scalar("mandatories", "Mandatories and constraints", "textarea"),
      ]),
      section("Outputs and approvals", [
        table("deliverables", "Deliverables", [
          column("deliverable", "Deliverable", "text", { required: true }),
          column("format", "Format"),
          column("quantity", "Quantity", "number"),
          column("dueDate", "Due date", "date"),
          column("notes", "Notes", "textarea"),
        ]),
        scalar("budgetRange", "Budget range"),
        scalar("launchDate", "Launch date", "date"),
        table("approvals", "Approvals", [
          column("stage", "Stage", "text", { required: true }),
          column("approver", "Approver", "text", { required: true }),
          column("dueDate", "Due date", "date"),
          column("status", "Status", "select", {
            options: ["Pending", "Approved", "Changes requested"],
          }),
        ]),
      ]),
    ],
  }),
  template({
    name: "Script Breakdown",
    description:
      "Turn each scene into a practical resource list for budgeting and scheduling.",
    category: "Planning",
    storageCategory: "PRODUCTION",
    keywords: ["script breakdown", "scene", "cast", "props", "wardrobe"],
    source: source(
      "d0540",
      "PRODUCTION_DOCUMENTS__preproduction-script-breakdown.md",
      "ddca28f2de7a3de68ebedfd0fdc96c95fd675b4a873874a8060687ed8100998d",
    ),
    sections: [
      section("Scene breakdown", [
        scalar("scriptVersion", "Script version"),
        table(
          "scenes",
          "Scenes",
          [
            column("sceneNumber", "Scene", "text", { required: true }),
            column("pageCount", "Pages", "number"),
            column("intExt", "INT/EXT", "select", {
              options: ["INT", "EXT", "INT/EXT"],
            }),
            column("dayNight", "Day/Night", "select", {
              options: ["Day", "Night", "Dawn", "Dusk"],
            }),
            column("location", "Location"),
            column("cast", "Cast"),
            column("extras", "Background"),
            column("props", "Props"),
            column("wardrobe", "Wardrobe"),
            column("hairMakeup", "Hair and makeup"),
            column("vehicles", "Vehicles"),
            column("animals", "Animals"),
            column("stunts", "Stunts"),
            column("vfx", "VFX"),
            column("specialEquipment", "Special equipment"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Storyboard",
    description:
      "Give the client and crew a shared visual plan before the shoot.",
    category: "Planning",
    storageCategory: "PRODUCTION",
    keywords: ["storyboard", "frame", "visual", "camera", "sequence"],
    source: source(
      "d0048",
      "PRODUCTION_DOCUMENTS__PRODUCTION_OPERATIONS__GLM_Storyboard_Template.md",
      "61676e94bbb9b174cd8c366d82080060104dccbcfeaecc21abbc671b2afb7398",
    ),
    sections: [
      section("Sequence", [
        scalar("sequenceDescription", "Sequence description", "textarea"),
        scalar("aspectRatio", "Aspect ratio"),
        scalar("version", "Version"),
        table(
          "frames",
          "Storyboard frames",
          [
            column("frameNumber", "Frame", "number", { required: true }),
            column("imageReference", "Image reference", "url"),
            column("shotReference", "Shot reference"),
            column("action", "Action", "textarea", { required: true }),
            column("camera", "Camera and lens"),
            column("audio", "Dialogue, VO or audio", "textarea"),
            column("duration", "Duration seconds", "number"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Shot List",
    description: "Track the specific shots needed to complete the production.",
    category: "Planning",
    storageCategory: "PRODUCTION",
    keywords: ["shot list", "camera", "lens", "framing", "setup"],
    source: source(
      "d0585",
      "PRODUCTION_DOCUMENTS__production-shot-list.md",
      "68cc78eba1d94a0e9aa092c3dedb047697b89749f5dd1d9d60904da5c9808f19",
    ),
    sections: [
      section("Shots", [
        table(
          "shots",
          "Shot rows",
          [
            column("shotId", "Shot ID", "text", { required: true }),
            column("scene", "Scene"),
            column("description", "Description", "textarea", {
              required: true,
            }),
            column("framing", "Framing"),
            column("lens", "Lens"),
            column("movement", "Movement"),
            column("location", "Location"),
            column("talentProduct", "Talent or product"),
            column("estimatedMinutes", "Estimated minutes", "number"),
            column("priority", "Priority", "select", {
              options: ["Must have", "Should have", "Optional"],
            }),
            column("completed", "Completed", "checkbox"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Production Calendar",
    description: "Coordinate milestones from prep through final delivery.",
    category: "Planning",
    storageCategory: "PRODUCTION",
    keywords: ["calendar", "milestone", "schedule", "approval", "delivery"],
    source: source(
      "d0536",
      "PRODUCTION_DOCUMENTS__preproduction-production-calendar.md",
      "3a8458cb122ec45a82d936a89bb1e97ce8b32d5507bb2b481b221f3837fb38d3",
    ),
    sections: [
      section("Milestones", [
        table(
          "milestones",
          "Production milestones",
          [
            column("phase", "Phase", "select", {
              options: [
                "Bid",
                "Pre-production",
                "Production",
                "Post-production",
                "Delivery",
              ],
            }),
            column("milestone", "Milestone", "text", { required: true }),
            column("startDate", "Start date", "date"),
            column("dueDate", "Due date", "date", { required: true }),
            column("owner", "Owner"),
            column("dependency", "Dependency"),
            column("clientReview", "Client review", "checkbox"),
            column("status", "Status", "select", {
              options: ["Not started", "In progress", "Blocked", "Complete"],
            }),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Shooting Schedule",
    description:
      "Sequence scenes, locations and talent into an achievable shoot day.",
    category: "Planning",
    storageCategory: "PRODUCTION",
    keywords: [
      "shooting schedule",
      "stripboard",
      "scene",
      "company move",
      "meal",
    ],
    source: source(
      "d0539",
      "PRODUCTION_DOCUMENTS__preproduction-production-schedule.md",
      "e29fa6cf0d05f2d4acfca8e4819cfa4998706f57d865f94eee332b186a035dc6",
    ),
    sections: [
      section("Shoot days", [
        table(
          "schedule",
          "Scheduled work",
          [
            column("shootDate", "Shoot date", "date", { required: true }),
            column("callTime", "Call time", "time"),
            column("sceneSetup", "Scene or setup", "text", { required: true }),
            column("description", "Description", "textarea"),
            column("durationMinutes", "Minutes", "number"),
            column("location", "Location"),
            column("cast", "Cast"),
            column("companyMove", "Company move", "checkbox"),
            column("meal", "Meal", "checkbox"),
            column("status", "Status", "select", {
              options: ["Planned", "Ready", "Complete", "Moved"],
            }),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Pre-Production Meeting Agenda & Notes",
    description: "Capture decisions and outstanding actions before production.",
    category: "Planning",
    storageCategory: "PRODUCTION",
    keywords: [
      "PPM",
      "pre-production meeting",
      "agenda",
      "decisions",
      "actions",
    ],
    source: source(
      "d0538",
      "PRODUCTION_DOCUMENTS__preproduction-production-meeting-agenda.md",
      "bb71dbc022069e4f3ea21ee0a4a626ffca9d484201b381df6558610575b62959",
    ),
    sections: [
      section("Meeting", [
        scalar("meetingDate", "Meeting date", "date"),
        scalar("meetingLocation", "Location or link"),
        table("attendees", "Attendees", [
          column("name", "Name", "text", { required: true }),
          column("role", "Role"),
          column("company", "Company"),
          column("attended", "Attended", "checkbox"),
        ]),
        table(
          "agenda",
          "Agenda and decisions",
          [
            column("department", "Department"),
            column("topic", "Topic", "text", { required: true }),
            column("decision", "Decision", "textarea"),
            column("approvalStatus", "Approval", "select", {
              options: ["Open", "Approved", "Changes requested"],
            }),
            column("action", "Action", "textarea"),
            column("owner", "Owner"),
            column("dueDate", "Due date", "date"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Travel Memo",
    description:
      "Keep traveling crew and talent aligned on bookings and logistics.",
    category: "Planning",
    storageCategory: "PRODUCTION",
    keywords: [
      "travel memo",
      "flight",
      "hotel",
      "ground transport",
      "itinerary",
    ],
    source: source(
      "d0544",
      "PRODUCTION_DOCUMENTS__preproduction-travel-memo.md",
      "321501c7f2240d21742797b1c34a9d76ea3fc96eb3041f66d146cda07f2f19e3",
    ),
    sections: [
      section("Travel plan", [
        scalar("projectCode", "Project code"),
        scalar("travelCoordinator", "Travel coordinator"),
        scalar("emergencyContact", "After-hours contact"),
        table(
          "travelers",
          "Traveler itineraries",
          [
            column("traveler", "Traveler", "text", { required: true }),
            column("role", "Role"),
            column("departure", "Departure"),
            column("arrival", "Arrival"),
            column("travelDate", "Travel date", "date"),
            column("carrierTrip", "Carrier and trip"),
            column("confirmation", "Confirmation"),
            column("hotel", "Hotel"),
            column("groundTransport", "Ground transport"),
            column("perDiem", "Per diem", "currency"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Client Onboarding Checklist",
    description:
      "Collect contacts, project inputs, approvals and billing information once.",
    category: "Client & Scope",
    storageCategory: "PRODUCTION",
    keywords: [
      "client onboarding",
      "kickoff",
      "billing",
      "brand assets",
      "approvals",
    ],
    source: source(
      "d0006",
      "PRODUCTION_DOCUMENTS__CLIENT_EXPERIENCE__GLM_Client_Onboarding_Packet.md",
      "e6700feee38e42a106f0bd11cf6ccd00f071455fca8edb5a29f9d6809ac77830",
    ),
    sections: [
      section("Client and project", [
        scalar("clientCompany", "Client company", "text", { required: true }),
        scalar("primaryContact", "Primary contact"),
        scalar("primaryEmail", "Primary email", "email"),
        scalar("approvalOwner", "Approval owner"),
        scalar("billingContact", "Billing contact"),
        scalar("billingEmail", "Billing email", "email"),
        scalar("projectSummary", "Project summary", "textarea"),
        scalar("deliverablesSummary", "Deliverables", "textarea"),
      ]),
      section("Kickoff checklist", [
        table(
          "onboardingItems",
          "Onboarding items",
          [
            column("item", "Item", "text", { required: true }),
            column("owner", "Owner"),
            column("dueDate", "Due date", "date"),
            column("received", "Received", "checkbox"),
            column("reference", "Reference", "url"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Production Services Agreement",
    description:
      "Define the overall engagement and responsibilities for a production.",
    category: "Client & Scope",
    storageCategory: "LEGAL",
    keywords: ["production agreement", "services", "client", "fees", "rights"],
    source: source(
      "d0403",
      "PRODUCTION_DOCUMENTS__legal-production-agreement.md",
      "af1ba645aaaf0a43a1888fdac88494b975034702bb8a95a8c32fc9bbd7402a81",
    ),
    requiresAgreementText: true,
    sections: [
      section("Deal details", [
        scalar("productionCompany", "Production company", "text", {
          required: true,
        }),
        scalar("clientLegalName", "Client legal name", "text", {
          required: true,
        }),
        scalar("effectiveDate", "Effective date", "date"),
        scalar("services", "Services", "textarea"),
        scalar("term", "Term"),
        scalar("fees", "Fees", "currency"),
        table("paymentSchedule", "Payment schedule", [
          column("milestone", "Milestone", "text", { required: true }),
          column("amount", "Amount", "currency"),
          column("dueDate", "Due date", "date"),
        ]),
        scalar("rightsSummary", "Rights summary", "textarea"),
        scalar(
          "cancellationSummary",
          "Cancellation and postponement summary",
          "textarea",
        ),
      ]),
    ],
  }),
  template({
    name: "Scope of Work",
    description: "Make deliverables, exclusions and revision limits explicit.",
    category: "Client & Scope",
    storageCategory: "LEGAL",
    keywords: [
      "scope of work",
      "SOW",
      "deliverables",
      "milestones",
      "revisions",
    ],
    source: source(
      "d0405",
      "PRODUCTION_DOCUMENTS__legal-scope-of-work.md",
      "e094e8c48384e71c54e603c213077034750251cf4f20d22b0565d42e7e7d0502",
    ),
    requiresAgreementText: true,
    sections: [
      section("Scope", [
        scalar("sowNumber", "SOW number"),
        scalar("masterAgreementReference", "Master agreement reference"),
        scalar("projectDescription", "Project description", "textarea", {
          required: true,
        }),
        table(
          "deliverables",
          "Deliverables",
          [
            column("deliverable", "Deliverable", "text", { required: true }),
            column("specification", "Specification", "textarea"),
            column("quantity", "Quantity", "number"),
            column("dueDate", "Due date", "date"),
            column("acceptance", "Acceptance criteria", "textarea"),
          ],
          { required: true },
        ),
        table("milestones", "Milestones", [
          column("milestone", "Milestone", "text", { required: true }),
          column("owner", "Owner"),
          column("dueDate", "Due date", "date"),
        ]),
        scalar("responsibilities", "Responsibilities", "textarea"),
        scalar("exclusions", "Exclusions", "textarea"),
        scalar("revisionLimit", "Included revision rounds", "number"),
      ]),
    ],
  }),
  template({
    name: "Change Order",
    description:
      "Document changes in scope, price and timing before extra work begins.",
    category: "Client & Scope",
    storageCategory: "LEGAL",
    keywords: [
      "change order",
      "scope change",
      "cost delta",
      "schedule delta",
      "approval",
    ],
    source: source(
      "d0389",
      "PRODUCTION_DOCUMENTS__legal-change-order.md",
      "2a0c5d0f81f31a87670684a511da3a860e5aa6bc1e5d614f1381b288c2e00068",
    ),
    requiresAgreementText: true,
    sections: [
      section("Requested change", [
        scalar("changeOrderNumber", "Change order number", "text", {
          required: true,
        }),
        scalar("originalAgreement", "Original agreement or SOW"),
        scalar("originalScope", "Original scope", "textarea"),
        scalar("requestedChange", "Requested change", "textarea", {
          required: true,
        }),
        scalar("requestedBy", "Requested by"),
        scalar("costDelta", "Cost change", "currency"),
        scalar("scheduleDelta", "Schedule change", "textarea"),
        scalar("revisedTotal", "Revised contract total", "currency"),
        scalar("approvalDeadline", "Approval deadline", "date"),
      ]),
    ],
  }),
  template({
    name: "Non-Disclosure Agreement",
    description:
      "Support confidential briefs, unreleased products and client materials.",
    category: "Client & Scope",
    storageCategory: "LEGAL",
    keywords: [
      "NDA",
      "confidentiality",
      "unreleased product",
      "protected information",
    ],
    source: source(
      "d0400",
      "PRODUCTION_DOCUMENTS__legal-nda.md",
      "3926bdc6e621ed1f6dce12b08ef93d187fd7f3857b817f7655685859245e5ad8",
    ),
    requiresAgreementText: true,
    sections: [
      section("Confidential relationship", [
        scalar("agreementType", "Agreement type", "select", {
          options: ["Mutual", "One-way"],
        }),
        scalar("disclosingParty", "Disclosing party", "text", {
          required: true,
        }),
        scalar("receivingParty", "Receiving party", "text", { required: true }),
        scalar("purpose", "Permitted purpose", "textarea"),
        scalar("protectedInformation", "Protected information", "textarea"),
        scalar("exceptions", "Exceptions", "textarea"),
        scalar("effectiveDate", "Effective date", "date"),
        scalar("duration", "Confidentiality duration"),
      ]),
    ],
  }),
  template({
    name: "Production Budget",
    description: "Build and review the planned cost of a production.",
    category: "Budget & Finance",
    storageCategory: "FINANCIAL",
    keywords: ["budget", "cost", "line item", "production fee", "contingency"],
    source: source(
      "d0044",
      "PRODUCTION_DOCUMENTS__PRODUCTION_OPERATIONS__GLM_Production_Budget_Template.md",
      "783d1233997aaf9c721a0902afe51ac1251f4ccc7e6eff94cd756086e4f4a6c0",
    ),
    sections: [
      section("Budget", [
        scalar("clientName", "Client or brand"),
        scalar("jobNumber", "Job number"),
        table(
          "lineItems",
          "Budget line items",
          [
            column("department", "Department", "text", { required: true }),
            column("costCode", "Cost code"),
            column("description", "Description", "text", { required: true }),
            column("quantity", "Quantity", "number", { required: true }),
            column("unit", "Unit"),
            column("rate", "Rate", "currency", { required: true }),
            column("amount", "Amount", "currency", {
              calculation: {
                operation: "multiply",
                fields: ["quantity", "rate"],
              },
            }),
            column("vendorOwner", "Vendor or owner"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
        scalar("productionFee", "Production fee", "currency"),
        scalar("contingency", "Contingency", "currency"),
        scalar("tax", "Tax", "currency"),
        scalar("assumptions", "Assumptions", "textarea"),
        scalar("exclusions", "Exclusions", "textarea"),
      ]),
    ],
  }),
  template({
    name: "Purchase Order",
    description: "Authorize a defined purchase before a supplier incurs costs.",
    category: "Budget & Finance",
    storageCategory: "FINANCIAL",
    keywords: ["purchase order", "PO", "vendor", "authorization", "cost code"],
    source: source(
      "d0276",
      "PRODUCTION_DOCUMENTS__financial-purchase-order.md",
      "d07a334769fb572329dea4c22b4522b6ce5e18c6d862fbc1886c11315d9f647d",
    ),
    sections: [
      section("Order", [
        scalar("poNumber", "PO number", "text", { required: true }),
        scalar("revision", "Revision"),
        scalar("jobNumber", "Job number"),
        scalar("vendorName", "Vendor legal name", "text", { required: true }),
        scalar("vendorEmail", "Vendor email", "email"),
        scalar("costCode", "Cost code"),
        table(
          "lineItems",
          "Authorized items",
          [
            column("description", "Description", "text", { required: true }),
            column("quantity", "Quantity", "number", { required: true }),
            column("rate", "Unit price", "currency", { required: true }),
            column("amount", "Amount", "currency", {
              calculation: {
                operation: "multiply",
                fields: ["quantity", "rate"],
              },
            }),
            column("taxable", "Taxable", "checkbox"),
          ],
          { required: true },
        ),
        scalar("deliveryLocation", "Delivery location"),
        scalar("deliveryDate", "Delivery date", "date"),
        scalar("paymentTerms", "Payment terms"),
        scalar("approvedBy", "Approved by"),
      ]),
    ],
  }),
  template({
    name: "Vendor Invoice & Payment Record",
    description:
      "Capture supplier invoices and track their approval and payment status.",
    category: "Budget & Finance",
    storageCategory: "FINANCIAL",
    keywords: [
      "vendor invoice",
      "accounts payable",
      "payment",
      "PO match",
      "cost code",
    ],
    source: source(
      "d0282",
      "PRODUCTION_DOCUMENTS__financial-vendor-invoice-tracking.md",
      "089e8a0f5c6d4102ebcb0feb44fefab94c44f8570e2dd05f16f477eddcc85fd3",
    ),
    sections: [
      section("Invoice", [
        scalar("vendorName", "Vendor legal name", "text", { required: true }),
        scalar("invoiceNumber", "Invoice number", "text", { required: true }),
        scalar("invoiceDate", "Invoice date", "date"),
        scalar("dueDate", "Due date", "date"),
        scalar("poNumber", "PO number"),
        scalar("poMatchStatus", "PO match", "select", {
          options: ["Not checked", "Matched", "Mismatch", "No PO"],
        }),
        scalar("costCode", "Cost code"),
        table(
          "lineItems",
          "Invoice line items",
          [
            column("description", "Description", "text", { required: true }),
            column("quantity", "Quantity", "number", { required: true }),
            column("rate", "Rate", "currency", { required: true }),
            column("amount", "Amount", "currency", {
              calculation: {
                operation: "multiply",
                fields: ["quantity", "rate"],
              },
            }),
            column("tax", "Tax", "currency"),
          ],
          { required: true },
        ),
        scalar("approvalStatus", "Approval status", "select", {
          options: ["Pending", "Approved", "Disputed", "Rejected"],
        }),
        scalar("paymentStatus", "Payment status", "select", {
          options: ["Unscheduled", "Scheduled", "Paid"],
        }),
        scalar("paymentReference", "Payment reference"),
      ]),
    ],
  }),
  template({
    name: "Daily Cost Report",
    description: "Catch cost overruns while the shoot is still in progress.",
    category: "Budget & Finance",
    storageCategory: "FINANCIAL",
    keywords: ["daily cost", "hot cost", "overtime", "expense", "variance"],
    source: source(
      "d0262",
      "PRODUCTION_DOCUMENTS__financial-hot-cost-report.md",
      "a74d4e59bd1671167f75ba033ce2e233f8ef1ab56c0147a63baf7c7baebfed96",
    ),
    sections: [
      section("Daily costs", [
        scalar("shootDay", "Shoot day"),
        scalar("location", "Location"),
        scalar("callTime", "Call time", "time"),
        scalar("wrapTime", "Wrap time", "time"),
        table(
          "costs",
          "Cost rows",
          [
            column("department", "Department", "text", { required: true }),
            column("description", "Description"),
            column("labor", "Labor", "currency"),
            column("overtime", "Overtime", "currency"),
            column("equipment", "Equipment", "currency"),
            column("travel", "Travel", "currency"),
            column("other", "Other", "currency"),
            column("total", "Total", "currency", {
              calculation: {
                operation: "sum",
                fields: ["labor", "overtime", "equipment", "travel", "other"],
              },
            }),
            column("confirmed", "Confirmed", "checkbox"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
        scalar("budgetForDay", "Budget for day", "currency"),
        scalar("varianceExplanation", "Variance explanation", "textarea"),
      ]),
    ],
  }),
  template({
    name: "Mileage Log",
    description:
      "Make reimbursable production travel easy to record and substantiate.",
    category: "Budget & Finance",
    storageCategory: "FINANCIAL",
    keywords: ["mileage", "travel", "vehicle", "reimbursement", "route"],
    source: source(
      "d0267",
      "PRODUCTION_DOCUMENTS__financial-mileage-log.md",
      "374d29d833150d4d41aed5eba7fb4e51b71072cc45e4aaff595cf0b0578f6e62",
    ),
    sections: [
      section("Trips", [
        scalar("travelerName", "Traveler name", "text", { required: true }),
        scalar("vehicle", "Vehicle"),
        table(
          "trips",
          "Mileage entries",
          [
            column("tripDate", "Date", "date", { required: true }),
            column("purpose", "Business purpose", "text", { required: true }),
            column("origin", "Origin"),
            column("destination", "Destination"),
            column("endMileage", "End mileage", "number", { required: true }),
            column("startMileage", "Start mileage", "number", {
              required: true,
            }),
            column("distance", "Distance", "number", {
              calculation: {
                operation: "subtract",
                fields: ["endMileage", "startMileage"],
              },
            }),
            column("rate", "Rate", "currency", {
              required: true,
              helpText: "Enter the rate approved for this project.",
            }),
            column("reimbursement", "Reimbursement", "currency", {
              calculation: {
                operation: "multiply",
                fields: ["distance", "rate"],
              },
            }),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Final Cost Report",
    description: "Reconcile the finished job against the approved budget.",
    category: "Budget & Finance",
    storageCategory: "FINANCIAL",
    keywords: ["final cost", "wrap budget", "actual", "committed", "variance"],
    source: source(
      "d0284",
      "PRODUCTION_DOCUMENTS__financial-wrap-budget.md",
      "a63369e942fa4f9438b35812edc8251495b1f278909b8a279229f2fbd1f68daf",
    ),
    sections: [
      section("Cost reconciliation", [
        scalar("jobNumber", "Job number"),
        table(
          "costs",
          "Final costs",
          [
            column("costCode", "Cost code"),
            column("department", "Department", "text", { required: true }),
            column("description", "Description"),
            column("approvedBudget", "Approved budget", "currency", {
              required: true,
            }),
            column("committedCost", "Committed", "currency"),
            column("actualCost", "Actual cost", "currency", { required: true }),
            column("variance", "Variance", "currency", {
              calculation: {
                operation: "subtract",
                fields: ["actualCost", "approvedBudget"],
              },
            }),
            column("outstandingInvoice", "Outstanding invoice", "checkbox"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
        scalar("changeOrderTotal", "Approved change orders", "currency"),
        scalar("closeoutNotes", "Closeout notes", "textarea"),
        scalar("approvedBy", "Approved by"),
      ]),
    ],
  }),
  template({
    name: "Crew List & Contact Sheet",
    description: "Give the team one current list of people and departments.",
    category: "Crew",
    storageCategory: "PRODUCTION",
    keywords: ["crew list", "contact sheet", "department", "phone", "email"],
    source: source(
      "d0524",
      "PRODUCTION_DOCUMENTS__preproduction-crew-list-contact-sheet.md",
      "515ac665adab372d5b60fe8d0db14e25f0217b0690c080a40b0297c6153d1c52",
    ),
    sections: [
      section("Crew", [
        table(
          "crew",
          "Crew members",
          [
            column("name", "Name", "text", { required: true }),
            column("preferredName", "Preferred name"),
            column("role", "Role", "text", { required: true }),
            column("department", "Department"),
            column("company", "Company"),
            column("phone", "Phone"),
            column("email", "Email", "email"),
            column("unionLocal", "Union or local"),
            column("startDate", "Start date", "date"),
            column("endDate", "End date", "date"),
            column("distribution", "Include in distribution", "checkbox"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Crew Deal Memo",
    description:
      "Confirm each crew member's role, dates, rate and agreed working terms.",
    category: "Crew",
    storageCategory: "CREW",
    keywords: ["crew deal memo", "rate", "overtime", "kit", "travel"],
    source: source(
      "d0240",
      "PRODUCTION_DOCUMENTS__field-spec-crew-deal-memo.md",
      "20ac1bd9e592a6c906b0bcd35131639161eb5be3d29efb141e334ad1c3f4a4a4",
    ),
    requiresAgreementText: true,
    sections: [
      section("Crew deal", [
        scalar("employingEntity", "Employing entity", "text", {
          required: true,
        }),
        scalar("crewLegalName", "Crew legal name", "text", { required: true }),
        scalar("loanOut", "Loan-out company"),
        scalar("role", "Role", "text", { required: true }),
        scalar("department", "Department"),
        scalar("workDates", "Work dates"),
        scalar("dayRate", "Day rate", "currency"),
        scalar("guaranteedHours", "Guaranteed hours", "number"),
        scalar("overtimeBasis", "Overtime basis"),
        scalar("kitRental", "Kit rental", "currency"),
        scalar("travelPerDiem", "Travel and per diem", "textarea"),
        scalar("cancellationTerms", "Cancellation terms", "textarea"),
      ]),
    ],
  }),
  template({
    name: "Independent Contractor Agreement",
    description:
      "Document the underlying contractor engagement and responsibilities.",
    category: "Crew",
    storageCategory: "LEGAL",
    keywords: [
      "independent contractor",
      "scope",
      "fees",
      "deliverables",
      "rights",
    ],
    source: source(
      "d0395",
      "PRODUCTION_DOCUMENTS__legal-independent-contractor-agreement.md",
      "555f471522176ea5a99254f0e9d645dda0e4872514cf17929aa3a85ba85adbe6",
    ),
    requiresAgreementText: true,
    sections: [
      section("Engagement", [
        scalar("productionEntity", "Production entity", "text", {
          required: true,
        }),
        scalar("contractorLegalName", "Contractor legal name", "text", {
          required: true,
        }),
        scalar("contractorEntity", "Contractor entity or loan-out"),
        scalar("role", "Role"),
        scalar("scope", "Scope and responsibilities", "textarea", {
          required: true,
        }),
        scalar("serviceDates", "Service dates"),
        scalar("locations", "Locations"),
        scalar("deliverables", "Deliverables", "textarea"),
        scalar("fee", "Fee", "currency"),
        scalar("expenses", "Approved expenses", "textarea"),
        scalar("terminationSummary", "Termination summary", "textarea"),
      ]),
    ],
  }),
  template({
    name: "Crew Timesheet",
    description:
      "Record work and meal times accurately for payroll and cost tracking.",
    category: "Crew",
    storageCategory: "PRODUCTION",
    keywords: ["timesheet", "time card", "payroll", "meal", "overtime"],
    source: source(
      "d0590",
      "PRODUCTION_DOCUMENTS__production-timesheet-timecard.md",
      "a66c0da1fa3b06f4b7d7318d25a4032737f10dad4c66b9bc8c228e7eb8bcfe1d",
    ),
    sections: [
      section("Worker", [
        scalar("crewLegalName", "Crew legal name", "text", { required: true }),
        scalar("role", "Role"),
        scalar("department", "Department"),
        scalar("unionLocal", "Union or local"),
        scalar("rateBasis", "Rate basis"),
      ]),
      section("Time entries", [
        table(
          "days",
          "Work days",
          [
            column("workDate", "Date", "date", { required: true }),
            column("callTime", "Call", "time", { required: true }),
            column("mealOut", "Meal out", "time"),
            column("mealIn", "Meal in", "time"),
            column("wrapTime", "Wrap", "time", { required: true }),
            column("travelHours", "Travel hours", "number"),
            column("straightHours", "Straight hours", "number"),
            column("overtimeHours", "Overtime hours", "number"),
            column("doubleTimeHours", "Double time hours", "number"),
            column("allowances", "Allowances", "currency"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
        scalar("crewCertification", "Crew certification", "checkbox", {
          required: true,
        }),
        scalar("approvedBy", "Approved by"),
      ]),
    ],
  }),
  template({
    name: "Crew Emergency Contact Form",
    description:
      "Keep emergency contact details available to the responsible production staff.",
    category: "Crew",
    storageCategory: "CREW",
    keywords: ["crew emergency", "emergency contact", "medical", "restricted"],
    source: source(
      "d0165",
      "PRODUCTION_DOCUMENTS__crew-emergency-contact-sheet.md",
      "b5356b6f398cfac021846bfbed2b994fba34bb47006404e14ce716341dd781f8",
    ),
    sections: [
      section("Crew member", [
        scalar("crewLegalName", "Crew legal name", "text", { required: true }),
        scalar("role", "Role"),
        scalar("department", "Department"),
        scalar("crewPhone", "Crew phone"),
        scalar("homeAddress", "Home address", "textarea"),
      ]),
      section(
        "Emergency contact",
        [
          scalar("contactName", "Emergency contact name", "text", {
            required: true,
          }),
          scalar("relationship", "Relationship"),
          scalar("primaryPhone", "Primary phone", "text", { required: true }),
          scalar("alternatePhone", "Alternate phone"),
          scalar("criticalMedicalNotes", "Critical medical notes", "textarea", {
            helpText:
              "Include only information needed for an emergency response.",
          }),
          scalar(
            "consentAcknowledgment",
            "Emergency-use acknowledgment",
            "checkbox",
            { required: true },
          ),
          scalar("retentionEndDate", "Delete after", "date"),
        ],
        "Restrict this record to staff responsible for emergency response.",
      ),
    ],
  }),
  template({
    name: "Talent Release",
    description:
      "Record permission and agreed usage for identifiable on-camera talent.",
    category: "Talent & Rights",
    storageCategory: "LEGAL",
    keywords: [
      "talent release",
      "model release",
      "usage",
      "likeness",
      "performance",
    ],
    source: source(
      "d0407",
      "PRODUCTION_DOCUMENTS__legal-talent-release.md",
      "5614d5cfa6576be8dc657205c1dc1ccaa3459e796da25e7639e1fefbb9388acc",
    ),
    requiresAgreementText: true,
    sections: [
      section("Talent and usage", [
        scalar("talentLegalName", "Talent legal name", "text", {
          required: true,
        }),
        scalar("talentEmail", "Talent email", "email"),
        scalar("productionCompany", "Production company"),
        scalar("projectDescription", "Project description", "textarea"),
        scalar("compensation", "Compensation", "currency"),
        scalar("media", "Media", "textarea"),
        scalar("territory", "Territory"),
        scalar("term", "Term"),
        scalar("restrictions", "Restrictions and exclusivity", "textarea"),
        scalar(
          "digitalReplicaPermission",
          "Digital replica permission",
          "select",
          {
            options: [
              "Not granted",
              "Granted in agreement text",
              "Not applicable",
            ],
          },
        ),
      ]),
    ],
  }),
  template({
    name: "Minor Release & Guardian Consent",
    description:
      "Handle guardian permission distinctly when a production includes children.",
    category: "Talent & Rights",
    storageCategory: "PRODUCTION",
    keywords: [
      "minor release",
      "guardian consent",
      "child performer",
      "permit",
    ],
    source: source(
      "d0783",
      "PRODUCTION_DOCUMENTS__talent-minor-guardian-release.md",
      "e8fa65b8e6d5280aa42b652b43cb88eabeb08a360ed0070bb035519c46169ac2",
    ),
    requiresAgreementText: true,
    sections: [
      section("Minor and guardian", [
        scalar("minorLegalName", "Minor legal name", "text", {
          required: true,
        }),
        scalar("minorDateOfBirth", "Minor date of birth", "date", {
          required: true,
        }),
        scalar("ageOnShootDate", "Age on shoot date", "number"),
        scalar("guardianLegalName", "Guardian legal name", "text", {
          required: true,
        }),
        scalar("guardianRelationship", "Relationship", "text", {
          required: true,
        }),
        scalar("guardianContact", "Guardian contact"),
        scalar("guardianAuthority", "Authority documentation reference"),
        scalar("performerPermit", "Performer permit reference"),
        scalar("trustAccount", "Trust account reference"),
        scalar("studioTeacher", "Studio teacher or welfare worker"),
        scalar("usageSummary", "Usage summary", "textarea"),
        scalar("compensation", "Compensation", "currency"),
      ]),
    ],
  }),
  template({
    name: "Music Clearance Record",
    description:
      "Track whether each piece of music is cleared for the intended delivery.",
    category: "Talent & Rights",
    storageCategory: "POST",
    keywords: ["music clearance", "sync", "master", "license", "rights"],
    source: source(
      "d0422",
      "PRODUCTION_DOCUMENTS__music-clearance-summary.md",
      "ca1bdfed4b3b8f47ee3f49f7843af1ad91a7f1c9cdf50b6622056bafbaa4a07b",
    ),
    sections: [
      section("Clearances", [
        table(
          "tracks",
          "Music tracks",
          [
            column("trackTitle", "Track title", "text", { required: true }),
            column("artistComposer", "Artist or composer"),
            column("compositionOwner", "Composition owner"),
            column("masterOwner", "Master owner"),
            column("media", "Media"),
            column("territory", "Territory"),
            column("term", "Term"),
            column("licenseReference", "License reference"),
            column("fee", "Fee", "currency"),
            column("status", "Status", "select", {
              options: [
                "Researching",
                "Requested",
                "Cleared",
                "Restricted",
                "Rejected",
              ],
            }),
            column("expirationDate", "Expiration date", "date"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Location Scout Report",
    description:
      "Compare locations and document practical filming requirements.",
    category: "Locations & Safety",
    storageCategory: "PRODUCTION",
    keywords: ["location scout", "tech scout", "access", "power", "parking"],
    source: source(
      "d0532",
      "PRODUCTION_DOCUMENTS__preproduction-location-scout-report.md",
      "c578bf103b95151758b9c6fa1bad0167719ab71a512d52236fa5e99d5eb0ce8b",
    ),
    sections: [
      section("Location", [
        scalar("locationName", "Location name", "text", { required: true }),
        scalar("address", "Address", "textarea", { required: true }),
        scalar("contactName", "Location contact"),
        scalar("contactPhone", "Contact phone"),
        scalar("photoReference", "Photo reference", "url"),
        scalar("accessLoading", "Access and loading", "textarea"),
        scalar("power", "Power", "textarea"),
        scalar("sound", "Sound conditions", "textarea"),
        scalar("parking", "Parking", "textarea"),
        scalar("facilities", "Holding, restrooms and facilities", "textarea"),
        scalar("restrictions", "Restrictions", "textarea"),
        scalar("permitStatus", "Permit status"),
        scalar("hazards", "Hazards", "textarea"),
        scalar("recommendation", "Recommendation", "select", {
          options: [
            "Recommended",
            "Possible with conditions",
            "Not recommended",
          ],
        }),
      ]),
    ],
  }),
  template({
    name: "Location Agreement",
    description:
      "Confirm access, fees and filming conditions with the property representative.",
    category: "Locations & Safety",
    storageCategory: "LEGAL",
    keywords: [
      "location agreement",
      "property",
      "access",
      "restoration",
      "filming",
    ],
    source: source(
      "d0398",
      "PRODUCTION_DOCUMENTS__legal-location-release.md",
      "ff2dc8de6a642d7fa0bd28075b7d1d1f54e41d0f966ac5ba39e530f06425315d",
    ),
    requiresAgreementText: true,
    sections: [
      section("Property and access", [
        scalar("propertyName", "Property name"),
        scalar("propertyAddress", "Property address", "textarea", {
          required: true,
        }),
        scalar("ownerLegalName", "Authorized owner or representative", "text", {
          required: true,
        }),
        scalar("ownerAuthority", "Authority basis"),
        scalar("loadInWindow", "Load-in window"),
        scalar("filmingWindow", "Filming window"),
        scalar("strikeWindow", "Strike window"),
        scalar("permittedAreas", "Permitted areas and activities", "textarea"),
        scalar("restrictedAreas", "Restricted areas", "textarea"),
        scalar("locationFee", "Location fee", "currency"),
        scalar(
          "additionalCharges",
          "Utilities, security or cleaning",
          "textarea",
        ),
        scalar(
          "restorationRequirements",
          "Restoration requirements",
          "textarea",
        ),
        scalar("conditionEvidence", "Condition photo reference", "url"),
      ]),
    ],
  }),
  template({
    name: "Certificate of Insurance Request",
    description:
      "Collect the details needed to request evidence of coverage for a job.",
    category: "Locations & Safety",
    storageCategory: "INSURANCE",
    keywords: [
      "certificate of insurance",
      "COI",
      "coverage",
      "certificate holder",
      "broker",
    ],
    source: source(
      "d0338",
      "PRODUCTION_DOCUMENTS__insurance-certificate-of-insurance.md",
      "06f61c458f39e8f54c2f2607765b7d0213206ff283aa5de5a98316479f346ec4",
    ),
    sections: [
      section("Request", [
        scalar("requesterName", "Requester name", "text", { required: true }),
        scalar("requesterEmail", "Requester email", "email"),
        scalar("insuredLegalName", "Insured legal name"),
        scalar("certificateHolder", "Certificate holder", "textarea", {
          required: true,
        }),
        scalar("projectLocation", "Project or location"),
        scalar("coverageDates", "Coverage dates"),
        table(
          "coverage",
          "Requested coverage",
          [
            column("policyType", "Policy type", "text", { required: true }),
            column("limit", "Limit", "currency"),
            column("additionalInsured", "Additional insured", "checkbox"),
            column("wording", "Requested wording", "textarea"),
          ],
          { required: true },
        ),
        scalar("brokerContact", "Broker contact"),
        scalar("neededBy", "Needed by", "date"),
        scalar("issuedStatus", "Status", "select", {
          options: ["Draft", "Requested", "Issued", "Verified"],
        }),
        scalar("endorsementReference", "Endorsement reference"),
      ]),
    ],
  }),
  template({
    name: "Safety Briefing Checklist",
    description:
      "Give the crew a repeatable record of the day's safety briefing.",
    category: "Locations & Safety",
    storageCategory: "COMPLIANCE",
    keywords: [
      "safety briefing",
      "hazard",
      "crew",
      "emergency",
      "toolbox talk",
    ],
    source: source(
      "d0046",
      "PRODUCTION_DOCUMENTS__PRODUCTION_OPERATIONS__GLM_Safety_Briefing_Checklist.md",
      "402cbca862ceb433288f58fce749e69e9358be882bec74f25c6fc9327e105b3d",
    ),
    sections: [
      section("Briefing", [
        scalar("shootDay", "Shoot day"),
        scalar("briefingTime", "Briefing time", "time"),
        scalar("location", "Location", "textarea"),
        scalar("safetyLead", "Safety lead", "text", { required: true }),
        scalar("nearestHospital", "Nearest hospital and route", "textarea"),
        scalar("emergencyContacts", "Emergency contacts", "textarea"),
        scalar("evacuationPoint", "Evacuation and muster point", "textarea"),
        scalar("stopWorkAuthority", "Stop-work authority", "textarea"),
        table(
          "hazards",
          "Hazards and controls",
          [
            column("hazard", "Hazard", "text", { required: true }),
            column("control", "Control", "textarea", { required: true }),
            column("owner", "Owner"),
            column("permitReference", "Permit or plan reference"),
          ],
          { required: true },
        ),
        table("attendees", "Attendees", [
          column("name", "Name", "text", { required: true }),
          column("role", "Role"),
          column("briefingTime", "Briefed at", "time"),
          column("acknowledged", "Acknowledged", "checkbox"),
        ]),
      ]),
    ],
  }),
  template({
    name: "Incident Report",
    description:
      "Capture a factual record of an accident, injury or property incident.",
    category: "Locations & Safety",
    storageCategory: "COMPLIANCE",
    keywords: ["incident", "accident", "injury", "property damage", "witness"],
    source: source(
      "d0671",
      "PRODUCTION_DOCUMENTS__safety-incident-report.md",
      "cb52d3a7cfe7c8746c4be88fabcfe90691c497227797ab036eee5e7950f91b6c",
    ),
    sections: [
      section("Incident", [
        scalar("incidentDate", "Incident date", "date", { required: true }),
        scalar("incidentTime", "Incident time", "time"),
        scalar("incidentLocation", "Exact location", "textarea"),
        scalar("incidentType", "Incident type", "select", {
          options: [
            "Injury",
            "Near miss",
            "Property damage",
            "Vehicle",
            "Other",
          ],
        }),
        scalar("severity", "Severity", "select", {
          options: ["Low", "Moderate", "Serious", "Critical"],
        }),
        scalar("facts", "Factual description", "textarea", { required: true }),
        scalar("immediateResponse", "Immediate response", "textarea"),
        scalar("treatment", "Medical treatment", "textarea"),
        scalar("propertyDamage", "Property or equipment damage", "textarea"),
        scalar("attachmentReference", "Photos or attachment reference", "url"),
      ]),
      section(
        "People and follow-up",
        [
          table("affectedPeople", "Affected people", [
            column("name", "Name", "text", { required: true }),
            column("role", "Role"),
            column("contact", "Contact"),
            column("injury", "Injury or effect", "textarea"),
          ]),
          table("witnesses", "Witnesses", [
            column("name", "Name", "text", { required: true }),
            column("contact", "Contact"),
            column("statement", "Statement", "textarea"),
          ]),
          table("followUp", "Corrective actions", [
            column("action", "Action", "text", { required: true }),
            column("owner", "Owner", "text", { required: true }),
            column("dueDate", "Due date", "date"),
            column("completed", "Completed", "checkbox"),
          ]),
          scalar("claimReference", "Insurer or claim reference"),
          scalar("reviewedBy", "Reviewed by"),
        ],
        "Restrict this record to staff responsible for safety and incident response.",
      ),
    ],
  }),
  template({
    name: "Equipment Checklist",
    description:
      "Check that the required kit is prepared, packed and returned.",
    category: "Equipment",
    storageCategory: "PRODUCTION",
    keywords: ["equipment checklist", "gear", "prep", "checkout", "return"],
    source: source(
      "d0041",
      "PRODUCTION_DOCUMENTS__PRODUCTION_OPERATIONS__GLM_Gear_Checklist.md",
      "0220ef581212b0c89c5dbb24802dbd59cf8240cdda4cf30ff9682bce6d2dca5a",
    ),
    sections: [
      section("Equipment", [
        scalar("department", "Department"),
        scalar("packageOwner", "Package owner"),
        table(
          "items",
          "Equipment items",
          [
            column("category", "Category"),
            column("item", "Item", "text", { required: true }),
            column("quantity", "Quantity", "number"),
            column("identifier", "Serial or asset ID"),
            column("prepped", "Prepped", "checkbox"),
            column("checkedOut", "Checked out", "checkbox"),
            column("returned", "Returned", "checkbox"),
            column("conditionNotes", "Condition notes", "textarea"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Equipment Rental Agreement & Order",
    description:
      "Specify rented equipment, dates, charges and rental responsibilities.",
    category: "Equipment",
    storageCategory: "PRODUCTION",
    keywords: [
      "equipment rental",
      "rental order",
      "replacement value",
      "pickup",
      "return",
    ],
    source: source(
      "d0529",
      "PRODUCTION_DOCUMENTS__preproduction-equipment-rental-agreement.md",
      "5b684e78558f0317f5cdf347445dec06efa376adfba9ad67057f90672c67be05",
    ),
    requiresAgreementText: true,
    sections: [
      section("Rental", [
        scalar("renterLegalName", "Renter legal name", "text", {
          required: true,
        }),
        scalar("rentalCompany", "Rental company", "text", { required: true }),
        scalar("pickupDate", "Pickup date", "date"),
        scalar("returnDate", "Return date", "date"),
        table(
          "rentalItems",
          "Rental items",
          [
            column("item", "Item", "text", { required: true }),
            column("makeModel", "Make and model"),
            column("serialNumber", "Serial number"),
            column("quantity", "Quantity", "number", { required: true }),
            column("rate", "Rate", "currency", { required: true }),
            column("amount", "Amount", "currency", {
              calculation: {
                operation: "multiply",
                fields: ["quantity", "rate"],
              },
            }),
            column("replacementValue", "Replacement value", "currency"),
            column("condition", "Checkout condition", "textarea"),
          ],
          { required: true },
        ),
        scalar("insuranceReference", "Insurance reference"),
        scalar("deposit", "Deposit", "currency"),
        scalar("pickupLocation", "Pickup location"),
        scalar("returnLocation", "Return location"),
      ]),
    ],
  }),
  template({
    name: "Equipment Condition Report",
    description:
      "Record condition at handoff and return to resolve damage questions.",
    category: "Equipment",
    storageCategory: "PRODUCTION",
    keywords: ["equipment condition", "damage", "checkout", "return", "serial"],
    source: source(
      "d0218",
      "PRODUCTION_DOCUMENTS__equipment-condition-report.md",
      "4252bdf6e2e224d1ef84e2384301d8a68996a8b572ea77477c49a84c11f472de",
    ),
    sections: [
      section("Condition record", [
        scalar("rentalOrder", "Rental order"),
        scalar("checkoutDate", "Checkout date", "date"),
        scalar("returnDate", "Return date", "date"),
        table(
          "assets",
          "Assets",
          [
            column("item", "Item", "text", { required: true }),
            column("makeModel", "Make and model"),
            column("serialTag", "Serial or tag"),
            column("accessories", "Accessories"),
            column("checkoutCondition", "Checkout condition", "textarea"),
            column("checkoutPhoto", "Checkout photo", "url"),
            column("returnCondition", "Return condition", "textarea"),
            column("returnPhoto", "Return photo", "url"),
            column("missingDamaged", "Missing or damaged", "checkbox"),
            column("repairEstimate", "Repair estimate", "currency"),
          ],
          { required: true },
        ),
        scalar("checkoutAcknowledgedBy", "Checkout acknowledged by"),
        scalar("returnAcknowledgedBy", "Return acknowledged by"),
      ]),
    ],
  }),
  template({
    name: "Call Sheet",
    description:
      "Give everyone the day's call times, locations, schedule and key contacts.",
    category: "On Set & Wrap",
    storageCategory: "PRODUCTION",
    keywords: [
      "call sheet",
      "crew call",
      "talent call",
      "shoot day",
      "hospital",
    ],
    source: source(
      "d0551",
      "PRODUCTION_DOCUMENTS__production-call-sheet.md",
      "9c12a2691929b1c88d982b1283fb0a52ebe5116ea27a55fb984225000950d8bb",
    ),
    sections: [
      section("Day overview", [
        scalar("productionCompany", "Production company"),
        scalar("shootDate", "Shoot date", "date", { required: true }),
        scalar("shootDay", "Shoot day"),
        scalar("generalCrewCall", "General crew call", "time", {
          required: true,
        }),
        scalar("shootLocation", "Shoot location", "textarea", {
          required: true,
        }),
        scalar("parkingBasecamp", "Parking and basecamp", "textarea"),
        scalar("weather", "Weather, sunrise and sunset", "textarea"),
        scalar("nearestHospital", "Nearest hospital and route", "textarea", {
          required: true,
        }),
        scalar("emergencyContact", "Emergency contact"),
        scalar("safetyNotes", "Safety notes", "textarea"),
      ]),
      section("Calls and schedule", [
        table(
          "schedule",
          "Schedule",
          [
            column("callTime", "Time", "time", { required: true }),
            column("sceneSetup", "Scene or setup"),
            column("description", "Description", "textarea", {
              required: true,
            }),
            column("location", "Location"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
        table("crewCalls", "Crew calls", [
          column("department", "Department", "text", { required: true }),
          column("nameRole", "Name or role"),
          column("callTime", "Call time", "time", { required: true }),
          column("location", "Report to"),
          column("notes", "Notes", "textarea"),
        ]),
        table("talentCalls", "Talent calls", [
          column("talent", "Talent", "text", { required: true }),
          column("pickup", "Pickup", "time"),
          column("makeup", "Makeup", "time"),
          column("onSet", "On set", "time"),
          column("notes", "Notes", "textarea"),
        ]),
        scalar("distributionVersion", "Distribution version"),
      ]),
    ],
  }),
  template({
    name: "Daily Production Report",
    description: "Record what was accomplished and what affected the shoot.",
    category: "On Set & Wrap",
    storageCategory: "PRODUCTION",
    keywords: [
      "daily production report",
      "DPR",
      "shoot day",
      "delay",
      "overtime",
    ],
    source: source(
      "d0559",
      "PRODUCTION_DOCUMENTS__production-daily-production-report.md",
      "d80fd8347050b05c0b6068fc70adffa5d84e9b22aa00cab924f9d4f55691b26d",
    ),
    sections: [
      section("Day record", [
        scalar("shootDate", "Shoot date", "date", { required: true }),
        scalar("shootDay", "Shoot day"),
        scalar("location", "Location"),
        scalar("firstCall", "First call", "time"),
        scalar("cameraUp", "Camera up", "time"),
        scalar("wrapTime", "Wrap time", "time"),
        table(
          "work",
          "Scenes and shots",
          [
            column("sceneShot", "Scene or shot", "text", { required: true }),
            column("planned", "Planned", "checkbox"),
            column("completed", "Completed", "checkbox"),
            column("setups", "Setups", "number"),
            column("media", "Media"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
        table("delays", "Delays", [
          column("cause", "Cause", "text", { required: true }),
          column("minutes", "Minutes", "number"),
          column("impact", "Impact", "textarea"),
        ]),
        scalar("crewHoursSummary", "Crew hours and overtime", "textarea"),
        scalar("talentTimes", "Talent in and out", "textarea"),
        scalar("mealTimesPenalties", "Meals and penalties", "textarea"),
        scalar("incidents", "Incidents", "textarea"),
        scalar("nextDayIssues", "Next-day issues", "textarea"),
        scalar("approvedBy", "Approved by"),
      ]),
    ],
  }),
  template({
    name: "Camera Report",
    description: "Connect camera media and settings to scenes and takes.",
    category: "On Set & Wrap",
    storageCategory: "PRODUCTION",
    keywords: ["camera report", "camera log", "clip", "lens", "timecode"],
    source: source(
      "d0552",
      "PRODUCTION_DOCUMENTS__production-camera-report.md",
      "6362059ff3df5ef11f53a800ebd9f468c2816b0a0aa2fcf9f7b7e229316407d9",
    ),
    sections: [
      section("Camera and media", [
        scalar("shootDate", "Shoot date", "date"),
        scalar("cameraId", "Camera ID"),
        scalar("cameraModel", "Camera model"),
        scalar("operator", "DP or operator"),
        table(
          "takes",
          "Camera takes",
          [
            column("cardRoll", "Card or roll", "text", { required: true }),
            column("clip", "Clip"),
            column("scene", "Scene"),
            column("slate", "Slate"),
            column("take", "Take"),
            column("lens", "Lens"),
            column("stop", "Stop"),
            column("shutter", "Shutter"),
            column("iso", "ISO", "number"),
            column("frameRate", "Frame rate", "number"),
            column("filter", "Filter"),
            column("whiteBalance", "White balance"),
            column("timecode", "Timecode"),
            column("colorSpaceLut", "Color space or LUT"),
            column("circled", "Circled", "checkbox"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
        scalar("mediaHandoff", "Media handoff", "textarea"),
      ]),
    ],
  }),
  template({
    name: "Sound Report",
    description:
      "Connect recorded audio to scenes, takes and microphone tracks.",
    category: "On Set & Wrap",
    storageCategory: "PRODUCTION",
    keywords: ["sound report", "audio log", "recorder", "track", "timecode"],
    source: source(
      "d0586",
      "PRODUCTION_DOCUMENTS__production-sound-report.md",
      "6a01919084355a8f97b22d4b40a1ccabc6b215fb331eebc4949498330ee5c368",
    ),
    sections: [
      section("Recorder and files", [
        scalar("shootDate", "Shoot date", "date"),
        scalar("soundMixer", "Sound mixer"),
        scalar("recorder", "Recorder model"),
        scalar("sampleRateBitDepth", "Sample rate and bit depth"),
        scalar("timecodeSource", "Timecode source"),
        table(
          "files",
          "Audio files",
          [
            column("rollFile", "Roll or file", "text", { required: true }),
            column("scene", "Scene"),
            column("take", "Take"),
            column("startTimecode", "Start timecode"),
            column("endTimecode", "End timecode"),
            column("trackAssignments", "Track assignments"),
            column("microphones", "Microphones and placement"),
            column("wildLine", "Wild line", "checkbox"),
            column("roomTone", "Room tone", "checkbox"),
            column("qualityNotes", "Quality notes", "textarea"),
          ],
          { required: true },
        ),
        scalar("mediaHandoff", "Media handoff", "textarea"),
      ]),
    ],
  }),
  template({
    name: "Media Backup & DIT Log",
    description:
      "Track footage copies and verification before media is reused.",
    category: "On Set & Wrap",
    storageCategory: "PRODUCTION",
    keywords: [
      "DIT",
      "media backup",
      "checksum",
      "camera card",
      "verification",
    ],
    source: source(
      "d0562",
      "PRODUCTION_DOCUMENTS__production-dit-report.md",
      "3353c34a6886490b3c330a760c5effb9252f360f7466a7b613338756ef02fd3d",
    ),
    sections: [
      section("Data management", [
        scalar("shootDate", "Shoot date", "date"),
        scalar("operator", "DIT or data manager", "text", { required: true }),
        scalar("workstation", "Workstation and software"),
        table(
          "media",
          "Media copies",
          [
            column("camera", "Camera"),
            column("cardVolumeId", "Card or volume ID", "text", {
              required: true,
            }),
            column("receivedTime", "Received", "time"),
            column("sourceSize", "Source size"),
            column("primaryDestination", "Primary destination", "text", {
              required: true,
            }),
            column("backupDestination", "Backup destination", "text", {
              required: true,
            }),
            column("copyCompleted", "Copy completed", "time"),
            column("checksumType", "Checksum type"),
            column("checksum", "Checksum", "text", { required: true }),
            column("verified", "Verified", "checkbox", { required: true }),
            column("returnedTime", "Media returned", "time"),
            column("notes", "Issues", "textarea"),
          ],
          { required: true },
        ),
        scalar("colorPipeline", "Color pipeline and LUTs", "textarea"),
        scalar("proxyDailies", "Proxy and dailies status", "textarea"),
        scalar("handoffRecipient", "Handoff recipient"),
      ]),
    ],
  }),
  template({
    name: "Daily Wrap Checklist",
    description:
      "Confirm that media, gear, locations and paperwork are accounted for.",
    category: "On Set & Wrap",
    storageCategory: "PRODUCTION",
    keywords: [
      "daily wrap",
      "checklist",
      "media",
      "equipment return",
      "paperwork",
    ],
    source: source(
      "d0560",
      "PRODUCTION_DOCUMENTS__production-daily-wrap-checklist.md",
      "f6c5eac218456b70e3678bbb92f1ee509bd6192a23e885fe0ce2eade4edba856",
    ),
    sections: [
      section("Wrap", [
        scalar("shootDate", "Shoot date", "date"),
        scalar("shootDay", "Shoot day"),
        table(
          "checks",
          "Wrap checks",
          [
            column("department", "Department"),
            column("item", "Check", "text", { required: true }),
            column("owner", "Owner"),
            column("complete", "Complete", "checkbox"),
            column("evidence", "Evidence or reference", "url"),
            column("openIssue", "Open issue", "textarea"),
            column("dueDate", "Due date", "date"),
          ],
          { required: true },
        ),
        scalar("mediaVerified", "Media copies verified", "checkbox"),
        scalar("releaseReconciliation", "Release reconciliation", "textarea"),
        scalar("locationRestored", "Location restored", "checkbox"),
        scalar("equipmentReturned", "Equipment accounted for", "checkbox"),
        scalar("releasedBy", "Released by"),
      ]),
    ],
  }),
  template({
    name: "Post-Production Handoff",
    description:
      "Give editors the media, creative direction and constraints they need.",
    category: "Post & Delivery",
    storageCategory: "PRODUCTION",
    keywords: [
      "post handoff",
      "editor",
      "media",
      "project specs",
      "deliverables",
    ],
    source: source(
      "d0576",
      "PRODUCTION_DOCUMENTS__production-post-handoff-memo.md",
      "f08d9af211b5aff41d8d0fb6ef2cd29cd47991303593670e77c5407fe8259809",
    ),
    sections: [
      section("Handoff", [
        scalar("postFacility", "Post facility or editor"),
        scalar("projectSpecs", "Project and sequence specs", "textarea"),
        scalar(
          "creativeDirection",
          "Creative direction and references",
          "textarea",
        ),
        scalar("selectsSyncNotes", "Selects and sync notes", "textarea"),
        table(
          "assets",
          "Handoff assets",
          [
            column("assetType", "Asset type", "text", { required: true }),
            column("description", "Description"),
            column("location", "Path or link", "text", { required: true }),
            column("format", "Format"),
            column("owner", "Owner"),
            column("verified", "Verified", "checkbox"),
            column("notes", "Known issues", "textarea"),
          ],
          { required: true },
        ),
        table("deliverables", "Post deliverables", [
          column("deliverable", "Deliverable", "text", { required: true }),
          column("specification", "Specification"),
          column("owner", "Owner"),
          column("deadline", "Deadline", "date"),
        ]),
        scalar("rightsConstraints", "Rights and legal constraints", "textarea"),
        scalar("acknowledgedBy", "Acknowledged by"),
      ]),
    ],
  }),
  template({
    name: "Client Feedback Tracker",
    description:
      "Collect actionable review notes without losing decisions between rounds.",
    category: "Post & Delivery",
    storageCategory: "POST",
    keywords: [
      "client feedback",
      "review notes",
      "timecode",
      "decision",
      "resolution",
    ],
    source: source(
      "d0468",
      "PRODUCTION_DOCUMENTS__post-editorial-client-feedback-tracking.md",
      "48e477b9e2f7771b626df9befabe456d9f7928dba0f3225538043a2adf074fd3",
    ),
    sections: [
      section("Review notes", [
        scalar("versionReviewed", "Version reviewed", "text", {
          required: true,
        }),
        scalar("reviewLink", "Review link", "url"),
        table(
          "feedback",
          "Feedback",
          [
            column("timecode", "Timecode"),
            column("reviewer", "Reviewer", "text", { required: true }),
            column("note", "Note", "textarea", { required: true }),
            column("actionOwner", "Action owner"),
            column("disposition", "Disposition", "select", {
              options: ["Open", "Accept", "Decline", "Clarify", "Duplicate"],
            }),
            column("resolution", "Resolution", "textarea"),
            column("resolved", "Resolved", "checkbox"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Revision Round Log",
    description:
      "Track revision rounds, scope consumption and changes that need approval.",
    category: "Post & Delivery",
    storageCategory: "POST",
    keywords: [
      "revision round",
      "edit version",
      "scope",
      "overage",
      "approval",
    ],
    source: source(
      "d0473",
      "PRODUCTION_DOCUMENTS__post-editorial-revision-round-log.md",
      "719f38b1dd12fe5f1da4b0a6c9f6832ae1d45b49e614de937b83e6090052bf29",
    ),
    sections: [
      section("Revision rounds", [
        scalar("includedRounds", "Included rounds", "number"),
        table(
          "rounds",
          "Rounds",
          [
            column("round", "Round", "number", { required: true }),
            column("version", "Version", "text", { required: true }),
            column("deliveredDate", "Delivered", "date"),
            column("reviewerGroup", "Reviewer group"),
            column("notesReference", "Notes reference", "url"),
            column("changeSummary", "Requested changes", "textarea"),
            column("includedScope", "Included scope", "checkbox"),
            column("estimatedHours", "Estimated hours", "number"),
            column("overage", "Overage", "currency"),
            column("approvalStatus", "Approval", "select", {
              options: ["Not needed", "Pending", "Approved", "Rejected"],
            }),
            column("completedDate", "Completed", "date"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Picture Lock Approval",
    description: "Record which edit is approved before finishing begins.",
    category: "Post & Delivery",
    storageCategory: "POST",
    keywords: [
      "picture lock",
      "approval",
      "finishing",
      "locked version",
      "turnover",
    ],
    source: source(
      "d0472",
      "PRODUCTION_DOCUMENTS__post-editorial-picture-lock-memo.md",
      "88f8947849022bee7d29d145fbbbffdefef9f8a948efbe882a20fcdbef113d3f",
    ),
    sections: [
      section("Locked edit", [
        scalar("spotTitle", "Spot title"),
        scalar("jobNumber", "Job number"),
        scalar("lockedFilename", "Locked filename", "text", { required: true }),
        scalar("lockedVersion", "Locked version", "text", { required: true }),
        scalar("reviewLink", "Review link", "url"),
        scalar("duration", "Duration"),
        scalar("frameRate", "Frame rate", "number"),
        scalar("startTimecode", "Start timecode"),
        scalar("approvedBy", "Approved by", "text", { required: true }),
        scalar("approvalDate", "Approval date", "date", { required: true }),
        scalar("unresolvedExceptions", "Unresolved exceptions", "textarea"),
        scalar("finishingRelease", "Released to finishing", "checkbox", {
          required: true,
        }),
        scalar("turnoverDestinations", "Turnover destinations", "textarea"),
        scalar("lockBreakTerms", "Lock break terms", "textarea"),
      ]),
    ],
  }),
  template({
    name: "Deliverables Matrix",
    description: "Track every required version, format and destination.",
    category: "Post & Delivery",
    storageCategory: "DELIVERY",
    keywords: [
      "deliverables matrix",
      "version",
      "format",
      "platform",
      "aspect ratio",
    ],
    source: source(
      "d0193",
      "PRODUCTION_DOCUMENTS__delivery-versioning-matrix.md",
      "a7639602e6fc3a1042f83d04744da8f19c697ea33766b86a216b7d224c9f8aa3",
    ),
    sections: [
      section("Deliverables", [
        table(
          "deliverables",
          "Required deliverables",
          [
            column("deliverableId", "ID", "text", { required: true }),
            column("spotTitle", "Spot title", "text", { required: true }),
            column("adId", "Ad-ID or ISCI"),
            column("duration", "Duration"),
            column("version", "Version"),
            column("language", "Language"),
            column("aspectRatio", "Aspect ratio", "text", { required: true }),
            column("resolution", "Resolution"),
            column("frameRate", "Frame rate", "number"),
            column("platform", "Platform or destination"),
            column("formatCodec", "Format and codec"),
            column("audio", "Audio"),
            column("captions", "Captions"),
            column("territory", "Territory"),
            column("deadline", "Deadline", "date"),
            column("owner", "Owner"),
            column("qcStatus", "QC", "select", {
              options: ["Not started", "In progress", "Passed", "Failed"],
            }),
            column("deliveryStatus", "Delivery", "select", {
              options: ["Not ready", "Ready", "Delivered", "Confirmed"],
            }),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Quality Control Report",
    description: "Check exports and record issues before delivery.",
    category: "Post & Delivery",
    storageCategory: "DELIVERY",
    keywords: ["quality control", "QC", "defect", "specification", "recheck"],
    source: source(
      "d0478",
      "PRODUCTION_DOCUMENTS__post-finishing-qc-report.md",
      "6949a4c059354a573a7c4b885c1853e34d98c5edc69c3850aa95bce86d7eb2f7",
    ),
    sections: [
      section("File and specification", [
        scalar("filename", "Filename", "text", { required: true }),
        scalar("version", "Version"),
        scalar("codec", "Detected codec"),
        scalar("resolution", "Detected resolution"),
        scalar("frameRate", "Detected frame rate"),
        scalar("audioConfiguration", "Detected audio configuration"),
        scalar("specProfile", "Specification profile and version", "text", {
          required: true,
        }),
        scalar("overallResult", "Overall result", "select", {
          required: true,
          options: ["Pass", "Fail", "Pass with notes"],
        }),
      ]),
      section("Issues", [
        table("issues", "QC issues", [
          column("timecode", "Timecode"),
          column("severity", "Severity", "select", {
            options: ["Info", "Minor", "Major", "Critical"],
          }),
          column("category", "Category"),
          column("description", "Description", "textarea", { required: true }),
          column("owner", "Fix owner"),
          column("status", "Status", "select", {
            options: ["Open", "Fixed", "Accepted"],
          }),
          column("recheckResult", "Recheck result"),
        ]),
        scalar("qcEngineer", "QC engineer"),
        scalar("recheckDate", "Recheck date", "date"),
      ]),
    ],
  }),
  template({
    name: "Final Delivery Checklist",
    description:
      "Confirm that the promised package is complete and ready to hand over.",
    category: "Post & Delivery",
    storageCategory: "DELIVERY",
    keywords: ["final delivery", "checklist", "asset", "caption", "QC"],
    source: source(
      "d0185",
      "PRODUCTION_DOCUMENTS__delivery-master-checklist.md",
      "3233144a2c24c7e7effb0c2384c9191ae2f2f24688045144b8ce6548b7477611",
    ),
    sections: [
      section("Delivery readiness", [
        table(
          "checks",
          "Delivery checks",
          [
            column("section", "Section"),
            column("itemId", "Item ID"),
            column("requirement", "Requirement", "text", { required: true }),
            column("destination", "Destination"),
            column("owner", "Responsible party"),
            column("status", "Status", "select", {
              options: ["Incomplete", "Complete", "N/A"],
            }),
            column("evidence", "Evidence", "url"),
            column("dueDate", "Due date", "date"),
            column("completedDate", "Completed date", "date"),
            column("notes", "Notes or N/A reason", "textarea"),
          ],
          { required: true },
        ),
        scalar("signedOffBy", "Signed off by"),
        scalar("signOffDate", "Sign-off date", "date"),
      ]),
    ],
  }),
  template({
    name: "Delivery Log",
    description:
      "Record what was sent, to whom, and whether receipt was confirmed.",
    category: "Post & Delivery",
    storageCategory: "DELIVERY",
    keywords: [
      "delivery log",
      "distribution",
      "recipient",
      "receipt",
      "transfer",
    ],
    source: source(
      "d0180",
      "PRODUCTION_DOCUMENTS__delivery-distribution-log.md",
      "aaa82df8dcd1dc40f5c5d4ab3923c57c5de680aa8cbda2fecb2a9d2183b23e4c",
    ),
    sections: [
      section("Deliveries", [
        table(
          "deliveries",
          "Delivery events",
          [
            column("entryNumber", "Entry", "text", { required: true }),
            column("deliveredDate", "Date", "date", { required: true }),
            column("deliveredTime", "Time", "time"),
            column("timeZone", "Time zone"),
            column("deliverableId", "Deliverable ID"),
            column("filename", "Filename", "text", { required: true }),
            column("checksum", "Checksum"),
            column("version", "Version"),
            column("destination", "Destination", "text", { required: true }),
            column("method", "Method"),
            column("sender", "Sender"),
            column("recipient", "Recipient"),
            column("transferReference", "Transfer reference", "url"),
            column("receiptStatus", "Receipt", "select", {
              options: ["Unconfirmed", "Confirmed", "Failed"],
            }),
            column("confirmedAt", "Confirmed at"),
            column("retryNotes", "Failure or retry notes", "textarea"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
  template({
    name: "Project Archive Manifest",
    description:
      "Make the completed project retrievable for revisions and reuse.",
    category: "Post & Delivery",
    storageCategory: "DELIVERY",
    keywords: [
      "archive manifest",
      "asset inventory",
      "storage",
      "checksum",
      "rights",
    ],
    source: source(
      "d0072",
      "PRODUCTION_DOCUMENTS__archive-project-manifest.md",
      "86ee88e688f7ad84184eb6cde71748c252e23f123e093cc39b33dfd2727acb49",
    ),
    sections: [
      section("Archive", [
        scalar("jobNumber", "Job number"),
        scalar("archiveVersion", "Manifest version"),
        scalar("archiveOwner", "Archive owner"),
        scalar("archiveDate", "Archive date", "date"),
        table(
          "assets",
          "Archived assets",
          [
            column("assetId", "Asset ID", "text", { required: true }),
            column("assetType", "Asset type", "text", { required: true }),
            column("filename", "Filename", "text", { required: true }),
            column("description", "Description"),
            column("version", "Version"),
            column("format", "Format"),
            column("size", "Size"),
            column("duration", "Duration"),
            column("checksum", "Checksum"),
            column("storagePath", "Storage path", "text", { required: true }),
            column("backupLocations", "Backup locations"),
            column("rightsReference", "Rights reference"),
            column("rightsExpiration", "Rights expiration", "date"),
            column("verifiedDate", "Verified date", "date"),
            column("notes", "Notes", "textarea"),
          ],
          { required: true },
        ),
      ]),
    ],
  }),
];

const TEMPLATE_BY_SLUG = new Map(
  PRODUCTION_DOCUMENT_TEMPLATES.map((item) => [item.slug, item]),
);

export function getProductionDocumentTemplate(
  slug: string,
): ProductionDocumentTemplate | undefined {
  return TEMPLATE_BY_SLUG.get(slug);
}
