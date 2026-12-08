import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  PRODUCTION_DOCUMENT_CATEGORIES,
  PRODUCTION_DOCUMENT_TEMPLATES,
  getProductionDocumentTemplate,
} from "../../lib/production-document-library";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

const EXPECTED_CATEGORIES = [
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

const EXPECTED = [
  [
    "d0522",
    "Creative Brief",
    "Planning",
    "4fa57cf158f5083e921f4aa568cc5351ccdbd93c428c58f38831948e19c60bbf",
  ],
  [
    "d0540",
    "Script Breakdown",
    "Planning",
    "ddca28f2de7a3de68ebedfd0fdc96c95fd675b4a873874a8060687ed8100998d",
  ],
  [
    "d0048",
    "Storyboard",
    "Planning",
    "61676e94bbb9b174cd8c366d82080060104dccbcfeaecc21abbc671b2afb7398",
  ],
  [
    "d0585",
    "Shot List",
    "Planning",
    "68cc78eba1d94a0e9aa092c3dedb047697b89749f5dd1d9d60904da5c9808f19",
  ],
  [
    "d0536",
    "Production Calendar",
    "Planning",
    "3a8458cb122ec45a82d936a89bb1e97ce8b32d5507bb2b481b221f3837fb38d3",
  ],
  [
    "d0539",
    "Shooting Schedule",
    "Planning",
    "e29fa6cf0d05f2d4acfca8e4819cfa4998706f57d865f94eee332b186a035dc6",
  ],
  [
    "d0538",
    "Pre-Production Meeting Agenda & Notes",
    "Planning",
    "bb71dbc022069e4f3ea21ee0a4a626ffca9d484201b381df6558610575b62959",
  ],
  [
    "d0544",
    "Travel Memo",
    "Planning",
    "321501c7f2240d21742797b1c34a9d76ea3fc96eb3041f66d146cda07f2f19e3",
  ],
  [
    "d0006",
    "Client Onboarding Checklist",
    "Client & Scope",
    "e6700feee38e42a106f0bd11cf6ccd00f071455fca8edb5a29f9d6809ac77830",
  ],
  [
    "d0403",
    "Production Services Agreement",
    "Client & Scope",
    "af1ba645aaaf0a43a1888fdac88494b975034702bb8a95a8c32fc9bbd7402a81",
  ],
  [
    "d0405",
    "Scope of Work",
    "Client & Scope",
    "e094e8c48384e71c54e603c213077034750251cf4f20d22b0565d42e7e7d0502",
  ],
  [
    "d0389",
    "Change Order",
    "Client & Scope",
    "2a0c5d0f81f31a87670684a511da3a860e5aa6bc1e5d614f1381b288c2e00068",
  ],
  [
    "d0400",
    "Non-Disclosure Agreement",
    "Client & Scope",
    "3926bdc6e621ed1f6dce12b08ef93d187fd7f3857b817f7655685859245e5ad8",
  ],
  [
    "d0044",
    "Production Budget",
    "Budget & Finance",
    "783d1233997aaf9c721a0902afe51ac1251f4ccc7e6eff94cd756086e4f4a6c0",
  ],
  [
    "d0276",
    "Purchase Order",
    "Budget & Finance",
    "d07a334769fb572329dea4c22b4522b6ce5e18c6d862fbc1886c11315d9f647d",
  ],
  [
    "d0282",
    "Vendor Invoice & Payment Record",
    "Budget & Finance",
    "089e8a0f5c6d4102ebcb0feb44fefab94c44f8570e2dd05f16f477eddcc85fd3",
  ],
  [
    "d0262",
    "Daily Cost Report",
    "Budget & Finance",
    "a74d4e59bd1671167f75ba033ce2e233f8ef1ab56c0147a63baf7c7baebfed96",
  ],
  [
    "d0267",
    "Mileage Log",
    "Budget & Finance",
    "374d29d833150d4d41aed5eba7fb4e51b71072cc45e4aaff595cf0b0578f6e62",
  ],
  [
    "d0284",
    "Final Cost Report",
    "Budget & Finance",
    "a63369e942fa4f9438b35812edc8251495b1f278909b8a279229f2fbd1f68daf",
  ],
  [
    "d0524",
    "Crew List & Contact Sheet",
    "Crew",
    "515ac665adab372d5b60fe8d0db14e25f0217b0690c080a40b0297c6153d1c52",
  ],
  [
    "d0240",
    "Crew Deal Memo",
    "Crew",
    "20ac1bd9e592a6c906b0bcd35131639161eb5be3d29efb141e334ad1c3f4a4a4",
  ],
  [
    "d0395",
    "Independent Contractor Agreement",
    "Crew",
    "555f471522176ea5a99254f0e9d645dda0e4872514cf17929aa3a85ba85adbe6",
  ],
  [
    "d0590",
    "Crew Timesheet",
    "Crew",
    "a66c0da1fa3b06f4b7d7318d25a4032737f10dad4c66b9bc8c228e7eb8bcfe1d",
  ],
  [
    "d0165",
    "Crew Emergency Contact Form",
    "Crew",
    "b5356b6f398cfac021846bfbed2b994fba34bb47006404e14ce716341dd781f8",
  ],
  [
    "d0407",
    "Talent Release",
    "Talent & Rights",
    "5614d5cfa6576be8dc657205c1dc1ccaa3459e796da25e7639e1fefbb9388acc",
  ],
  [
    "d0783",
    "Minor Release & Guardian Consent",
    "Talent & Rights",
    "e8fa65b8e6d5280aa42b652b43cb88eabeb08a360ed0070bb035519c46169ac2",
  ],
  [
    "d0422",
    "Music Clearance Record",
    "Talent & Rights",
    "ca1bdfed4b3b8f47ee3f49f7843af1ad91a7f1c9cdf50b6622056bafbaa4a07b",
  ],
  [
    "d0532",
    "Location Scout Report",
    "Locations & Safety",
    "c578bf103b95151758b9c6fa1bad0167719ab71a512d52236fa5e99d5eb0ce8b",
  ],
  [
    "d0398",
    "Location Agreement",
    "Locations & Safety",
    "ff2dc8de6a642d7fa0bd28075b7d1d1f54e41d0f966ac5ba39e530f06425315d",
  ],
  [
    "d0338",
    "Certificate of Insurance Request",
    "Locations & Safety",
    "06f61c458f39e8f54c2f2607765b7d0213206ff283aa5de5a98316479f346ec4",
  ],
  [
    "d0046",
    "Safety Briefing Checklist",
    "Locations & Safety",
    "402cbca862ceb433288f58fce749e69e9358be882bec74f25c6fc9327e105b3d",
  ],
  [
    "d0671",
    "Incident Report",
    "Locations & Safety",
    "cb52d3a7cfe7c8746c4be88fabcfe90691c497227797ab036eee5e7950f91b6c",
  ],
  [
    "d0041",
    "Equipment Checklist",
    "Equipment",
    "0220ef581212b0c89c5dbb24802dbd59cf8240cdda4cf30ff9682bce6d2dca5a",
  ],
  [
    "d0529",
    "Equipment Rental Agreement & Order",
    "Equipment",
    "5b684e78558f0317f5cdf347445dec06efa376adfba9ad67057f90672c67be05",
  ],
  [
    "d0218",
    "Equipment Condition Report",
    "Equipment",
    "4252bdf6e2e224d1ef84e2384301d8a68996a8b572ea77477c49a84c11f472de",
  ],
  [
    "d0551",
    "Call Sheet",
    "On Set & Wrap",
    "9c12a2691929b1c88d982b1283fb0a52ebe5116ea27a55fb984225000950d8bb",
  ],
  [
    "d0559",
    "Daily Production Report",
    "On Set & Wrap",
    "d80fd8347050b05c0b6068fc70adffa5d84e9b22aa00cab924f9d4f55691b26d",
  ],
  [
    "d0552",
    "Camera Report",
    "On Set & Wrap",
    "6362059ff3df5ef11f53a800ebd9f468c2816b0a0aa2fcf9f7b7e229316407d9",
  ],
  [
    "d0586",
    "Sound Report",
    "On Set & Wrap",
    "6a01919084355a8f97b22d4b40a1ccabc6b215fb331eebc4949498330ee5c368",
  ],
  [
    "d0562",
    "Media Backup & DIT Log",
    "On Set & Wrap",
    "3353c34a6886490b3c330a760c5effb9252f360f7466a7b613338756ef02fd3d",
  ],
  [
    "d0560",
    "Daily Wrap Checklist",
    "On Set & Wrap",
    "f6c5eac218456b70e3678bbb92f1ee509bd6192a23e885fe0ce2eade4edba856",
  ],
  [
    "d0576",
    "Post-Production Handoff",
    "Post & Delivery",
    "f08d9af211b5aff41d8d0fb6ef2cd29cd47991303593670e77c5407fe8259809",
  ],
  [
    "d0468",
    "Client Feedback Tracker",
    "Post & Delivery",
    "48e477b9e2f7771b626df9befabe456d9f7928dba0f3225538043a2adf074fd3",
  ],
  [
    "d0473",
    "Revision Round Log",
    "Post & Delivery",
    "719f38b1dd12fe5f1da4b0a6c9f6832ae1d45b49e614de937b83e6090052bf29",
  ],
  [
    "d0472",
    "Picture Lock Approval",
    "Post & Delivery",
    "88f8947849022bee7d29d145fbbbffdefef9f8a948efbe882a20fcdbef113d3f",
  ],
  [
    "d0193",
    "Deliverables Matrix",
    "Post & Delivery",
    "a7639602e6fc3a1042f83d04744da8f19c697ea33766b86a216b7d224c9f8aa3",
  ],
  [
    "d0478",
    "Quality Control Report",
    "Post & Delivery",
    "6949a4c059354a573a7c4b885c1853e34d98c5edc69c3850aa95bce86d7eb2f7",
  ],
  [
    "d0185",
    "Final Delivery Checklist",
    "Post & Delivery",
    "3233144a2c24c7e7effb0c2384c9191ae2f2f24688045144b8ce6548b7477611",
  ],
  [
    "d0180",
    "Delivery Log",
    "Post & Delivery",
    "aaa82df8dcd1dc40f5c5d4ab3923c57c5de680aa8cbda2fecb2a9d2183b23e4c",
  ],
  [
    "d0072",
    "Project Archive Manifest",
    "Post & Delivery",
    "86ee88e688f7ad84184eb6cde71748c252e23f123e093cc39b33dfd2727acb49",
  ],
] as const;

const slugify = (name: string) =>
  `starter-${name
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;

test("catalog contains exactly the approved 50 records and nine ordered categories", () => {
  assert.deepEqual(PRODUCTION_DOCUMENT_CATEGORIES, EXPECTED_CATEGORIES);
  assert.equal(PRODUCTION_DOCUMENT_TEMPLATES.length, 50);
  assert.deepEqual(
    PRODUCTION_DOCUMENT_TEMPLATES.map((template) => [
      template.source.id,
      template.name,
      template.category,
      template.source.sha256,
    ]),
    EXPECTED,
  );
});

test("slugs, source identities, and lookup are stable and unique", () => {
  const slugs = new Set<string>();
  const sourceIds = new Set<string>();
  for (const template of PRODUCTION_DOCUMENT_TEMPLATES) {
    assert.equal(template.slug, slugify(template.name));
    assert.ok(!slugs.has(template.slug), `duplicate slug ${template.slug}`);
    assert.ok(
      !sourceIds.has(template.source.id),
      `duplicate source ${template.source.id}`,
    );
    slugs.add(template.slug);
    sourceIds.add(template.source.id);
    assert.equal(getProductionDocumentTemplate(template.slug), template);
  }
  assert.equal(getProductionDocumentTemplate("invoice"), undefined);
  assert.equal(getProductionDocumentTemplate("starter-not-real"), undefined);
});

test("every template begins with the required common fields and has unique form keys", () => {
  for (const template of PRODUCTION_DOCUMENT_TEMPLATES) {
    assert.ok(
      template.sections.length >= 2,
      `${template.slug} needs a specific section`,
    );
    assert.deepEqual(
      template.sections[0]?.fields
        .slice(0, 3)
        .map(({ name, type, required }) => ({ name, type, required })),
      [
        { name: "documentTitle", type: "text", required: true },
        { name: "documentDate", type: "date", required: true },
        { name: "preparedBy", type: "text", required: true },
      ],
    );
    const fieldNames = new Set<string>();
    for (const section of template.sections) {
      assert.ok(
        section.fields.length > 0,
        `${template.slug} has an empty section`,
      );
      for (const field of section.fields) {
        assert.ok(
          !fieldNames.has(field.name),
          `${template.slug} duplicates field ${field.name}`,
        );
        fieldNames.add(field.name);
        if (field.type !== "table") continue;
        assert.ok(
          (field.columns?.length ?? 0) >= 2,
          `${template.slug}.${field.name} needs useful columns`,
        );
        const priorColumns = new Set<string>();
        for (const column of field.columns ?? []) {
          assert.ok(
            !priorColumns.has(column.name),
            `${template.slug}.${field.name} duplicates ${column.name}`,
          );
          for (const dependency of column.calculation?.fields ?? []) {
            assert.ok(
              priorColumns.has(dependency),
              `${template.slug}.${field.name}.${column.name} depends on later or missing ${dependency}`,
            );
          }
          priorColumns.add(column.name);
        }
      }
    }
  }
});

test("financial tables declare useful deterministic calculations", () => {
  const table = (slug: string, fieldName: string) => {
    const field = getProductionDocumentTemplate(slug)
      ?.sections.flatMap((section) => section.fields)
      .find((item) => item.name === fieldName);
    assert.equal(field?.type, "table");
    return field?.columns ?? [];
  };
  for (const slug of [
    "starter-production-budget",
    "starter-purchase-order",
    "starter-vendor-invoice-payment-record",
  ]) {
    assert.deepEqual(
      table(slug, "lineItems").find((column) => column.name === "amount")
        ?.calculation,
      { operation: "multiply", fields: ["quantity", "rate"] },
    );
  }
  const mileage = table("starter-mileage-log", "trips");
  assert.deepEqual(
    mileage.find((column) => column.name === "distance")?.calculation,
    { operation: "subtract", fields: ["endMileage", "startMileage"] },
  );
  assert.deepEqual(
    mileage.find((column) => column.name === "reimbursement")?.calculation,
    { operation: "multiply", fields: ["distance", "rate"] },
  );
  assert.deepEqual(
    table("starter-final-cost-report", "costs").find(
      (column) => column.name === "variance",
    )?.calculation,
    { operation: "subtract", fields: ["actualCost", "approvedBudget"] },
  );
});

test("representative operational templates use domain rows instead of generic notes", () => {
  const columns = (slug: string, fieldName: string) =>
    getProductionDocumentTemplate(slug)
      ?.sections.flatMap((section) => section.fields)
      .find((field) => field.name === fieldName)
      ?.columns?.map((column) => column.name);
  assert.deepEqual(columns("starter-shot-list", "shots")?.slice(0, 6), [
    "shotId",
    "scene",
    "description",
    "framing",
    "lens",
    "movement",
  ]);
  assert.ok(columns("starter-script-breakdown", "scenes")?.includes("props"));
  assert.ok(columns("starter-call-sheet", "schedule")?.includes("callTime"));
  assert.ok(
    columns("starter-media-backup-dit-log", "media")?.includes("checksum"),
  );
  assert.ok(
    columns("starter-deliverables-matrix", "deliverables")?.includes(
      "aspectRatio",
    ),
  );
  assert.ok(
    columns("starter-quality-control-report", "issues")?.includes("timecode"),
  );
  assert.ok(
    columns("starter-project-archive-manifest", "assets")?.includes(
      "storagePath",
    ),
  );
});

test("agreement records require user-supplied wording instead of synthesized clauses", () => {
  const agreementTemplates = PRODUCTION_DOCUMENT_TEMPLATES.filter(
    (template) => template.requiresAgreementText,
  );
  assert.deepEqual(
    agreementTemplates.map((template) => template.slug),
    [
      "starter-production-services-agreement",
      "starter-scope-of-work",
      "starter-change-order",
      "starter-non-disclosure-agreement",
      "starter-crew-deal-memo",
      "starter-independent-contractor-agreement",
      "starter-talent-release",
      "starter-minor-release-guardian-consent",
      "starter-location-agreement",
      "starter-equipment-rental-agreement-order",
    ],
  );
  for (const template of agreementTemplates) {
    const field = template.sections
      .flatMap((section) => section.fields)
      .find((item) => item.name === "agreementText");
    assert.deepEqual(
      {
        type: field?.type,
        required: field?.required,
        helpText: field?.helpText,
      },
      {
        type: "textarea",
        required: true,
        helpText: "Add the agreement wording you use for this project.",
      },
    );
  }
});

test("checked-in source manifest has all approved basenames and hashes without machine paths", () => {
  const manifestPath = path.join(
    ROOT,
    "docs/production-documents/starter-50-sources.json",
  );
  const raw = readFileSync(manifestPath, "utf8");
  assert.ok(!raw.includes("/Volumes/"));
  const manifest = JSON.parse(raw) as {
    version: number;
    sources: Array<{ id: string; filename: string; sha256: string }>;
  };
  assert.equal(manifest.version, 1);
  assert.equal(manifest.sources.length, 50);
  assert.deepEqual(
    manifest.sources.map(({ id, sha256 }) => [id, sha256]),
    EXPECTED.map(([id, , , sha256]) => [id, sha256]),
  );
  for (const source of manifest.sources) {
    assert.equal(path.basename(source.filename), source.filename);
    assert.match(source.sha256, /^[a-f0-9]{64}$/);
  }
  assert.deepEqual(
    manifest.sources,
    PRODUCTION_DOCUMENT_TEMPLATES.map((template) => template.source),
  );
});
