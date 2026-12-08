/**
 * Every example job fills every space.
 *
 * An example project exists to show what a finished job looks like, so an
 * empty tab on one of them teaches a new producer that the tab does nothing.
 * These tests evaluate each job spec (lib/example-jobs/*.ts) against a fake
 * context, without a database, and hold three promises:
 *
 * 1. COMPLETE. Harbor & Pine and Ridgeline write at least one row of every
 *    model the job writer knows. Northstar's own seeder writes the older
 *    models, so its extras have to cover the rest between them.
 * 2. SHOWN, NOT JUST STORED. The creative surfaces that split one table by a
 *    category (reference boards, storyboard, creative notes) or a layout (the
 *    treatment deck) have every category and layout filled.
 * 3. CONTAINED. Every row is an example row, owned by its own job, and a job
 *    never writes into another job's project.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

import { harborPineJob } from "../../lib/example-jobs/harbor-pine";
import { mesquiteMainJob } from "../../lib/example-jobs/mesquite-main";
import { northstarJobExtras } from "../../lib/example-jobs/northstar";
import { ridgelineJob } from "../../lib/example-jobs/ridgeline";
import { workspaceExamples } from "../../lib/example-jobs/workspace";
import { WRAP_PRESERVE_SET_CATEGORIES } from "../../lib/wrap-packet";
import { ACTIVE_OPPORTUNITY_STAGES } from "../../lib/opportunity-stage-groups";
import {
  EXAMPLE_JOB_MODEL_ORDER,
  EXAMPLE_WORKSPACE_MODEL_ORDER,
  type ExampleJobContext,
  type ExampleJobModel,
  type ExampleJobRows,
  type ExampleJobSpec,
} from "../../lib/example-jobs/types";
import { EXAMPLE_PROJECT_KEY, exampleRecordId, isExampleRecordId } from "../../lib/example-project";
import { PROJECT_FILE_CATEGORIES } from "../../lib/portal-types";

const NAMESPACE = "tenant-under-test";
const EM_DASH = "\u2014";

/** A context whose ids decode back to their keys, dated to a fixed week. */
function evaluate(spec: ExampleJobSpec) {
  const keyOf = new Map<string, string>();
  let codes = 0;
  const weekStart = new Date("2026-09-21T00:00:00.000Z");
  const ctx: ExampleJobContext = {
    id: (key) => {
      const id = exampleRecordId(NAMESPACE, key);
      keyOf.set(id, key);
      return id;
    },
    userId: "user-under-test",
    now: new Date("2026-09-23T15:00:00.000Z"),
    weekStart,
    day: (offset) => new Date(weekStart.getTime() + offset * 86_400_000 + 12 * 3_600_000),
    at: (offset, hhmm) => {
      const [h, m] = hhmm.split(":").map(Number);
      return new Date(weekStart.getTime() + offset * 86_400_000 + h * 3_600_000 + m * 60_000);
    },
    templateIds: {
      nda: "template-nda",
      "independent-contractor-agreement": "template-ica",
      "crew-deal-memo": "template-crew-deal-memo",
      "crew-invoice": "template-crew-invoice",
      "client-invoice": "template-client-invoice",
      "talent-release": "template-talent-release",
      "location-release": "template-location-release",
    },
    clientIds: {
      northstar: exampleRecordId(NAMESPACE, "client-northstar"),
      harborPine: exampleRecordId(NAMESPACE, "client-harbor-pine"),
      ridgeline: exampleRecordId(NAMESPACE, "client-ridgeline"),
      mesquiteMain: exampleRecordId(NAMESPACE, "client-mesquite-main"),
    },
    projectCreatedAt: {
      northstar: new Date("2026-07-20T15:00:00.000Z"),
      harborPine: new Date("2026-09-14T15:00:00.000Z"),
      ridgeline: new Date("2026-09-14T15:00:00.000Z"),
      mesquiteMain: new Date("2026-09-14T15:00:00.000Z"),
    },
    accessCode: () => `CODE${++codes}`,
    viewToken: () => `VIEW${++codes}`,
    shareToken: () => `SHARE${++codes}`,
    internalBoardId: "internal-board",
  };
  return { rows: spec(ctx), keyOf };
}

function modelsWritten(rows: ExampleJobRows): Set<ExampleJobModel> {
  return new Set(
    (Object.keys(rows) as ExampleJobModel[]).filter((model) => (rows[model]?.length ?? 0) > 0),
  );
}

/** Models lib/example-project-seed.ts writes for Northstar itself. */
function northstarCoreModels(): Set<string> {
  const source = readFileSync(join(process.cwd(), "lib/example-project-seed.ts"), "utf8");
  return new Set([...source.matchAll(/\bprisma\.([a-zA-Z]+)\.(?:upsert|create)\b/g)].map((hit) => hit[1]));
}

function createsOf<M extends ExampleJobModel>(rows: ExampleJobRows, model: M) {
  return (rows[model] ?? []).map((row) => row.create as Record<string, unknown>);
}

const JOBS = [
  { name: "Harbor & Pine", prefix: "hp-", projectKey: "project-harbor-pine", spec: harborPineJob, full: true },
  { name: "Ridgeline", prefix: "rl-", projectKey: "project-ridgeline", spec: ridgelineJob, full: true },
  { name: "Mesquite & Main", prefix: "mm-", projectKey: "project-mesquite-main", spec: mesquiteMainJob, full: true },
  { name: "Northstar extras", prefix: "ns-", projectKey: EXAMPLE_PROJECT_KEY, spec: northstarJobExtras, full: false },
] as const;

/** What each job must write: everything but the workspace's own examples. */
const WORKSPACE_MODELS = new Set<ExampleJobModel>(EXAMPLE_WORKSPACE_MODEL_ORDER);
const JOB_MODELS = EXAMPLE_JOB_MODEL_ORDER.filter((model) => !WORKSPACE_MODELS.has(model));

describe("every example job fills every space", () => {
  // A job location's photos are real JPEG photos stored with the app, the
  // same rule as the listings. Cartoon drawings of buildings looked fake next
  // to real work, so none may come back, and no two places share a photo.
  test("every job location photo is a real photo of its own", () => {
    const owner = new Map<string, string>();
    for (const job of JOBS) {
      for (const row of createsOf(evaluate(job.spec).rows, "locationPhoto")) {
        const url = String(row.url);
        assert.match(url, /^\/example-project\/[a-z0-9-]+\/location-[a-z0-9-]+\.jpg$/, `${url} is not a location photo`);
        const bytes = readFileSync(join(process.cwd(), "public", url));
        assert.ok(bytes[0] === 0xff && bytes[1] === 0xd8, `${url} is not a JPEG`);
        const previous = owner.get(url);
        assert.ok(!previous || previous === String(row.locationId), `${url} is used by two locations`);
        owner.set(url, String(row.locationId));
      }
    }
    assert.ok(owner.size >= 10, `only ${owner.size} job location photos found`);
  });

  // The same rule for everything else an example job shows as a picture:
  // mood boards, storyboards, frame grabs, contact sheets and screenshots.
  // Only the clients' logos stay drawn, because logos are drawn.
  test("every example picture is a real photo, apart from client logos", () => {
    const pictures = new Set<string>();
    for (const job of JOBS) {
      const json = JSON.stringify(evaluate(job.spec).rows);
      for (const match of json.matchAll(/\/example-project\/[a-z0-9-]+\/[a-z0-9_-]+\.(?:svg|png|jpe?g|gif|webp)/g)) {
        pictures.add(match[0]);
      }
      assert.ok(!json.includes("image/svg+xml"), `${job.name} labels a picture as a drawing`);
    }
    for (const url of pictures) {
      if (url.startsWith("/example-project/logos/")) continue;
      assert.match(url, /\.jpg$/, `${url} is not a photo`);
      const bytes = readFileSync(join(process.cwd(), "public", url));
      assert.ok(bytes[0] === 0xff && bytes[1] === 0xd8, `${url} is not a JPEG`);
    }
    assert.ok(pictures.size >= 38, `only ${pictures.size} example pictures found`);
  });

  for (const job of JOBS.filter((entry) => entry.full)) {
    test(`${job.name} writes every model the job writer knows`, () => {
      const written = modelsWritten(evaluate(job.spec).rows);
      const missing = JOB_MODELS.filter((model) => !written.has(model));
      assert.deepEqual(missing, [], `${job.name} leaves these empty: ${missing.join(", ")}`);
    });
  }

  test("Northstar's seeder and its extras cover every model between them", () => {
    const core = northstarCoreModels();
    const extras = modelsWritten(evaluate(northstarJobExtras).rows);
    const missing = JOB_MODELS.filter((model) => !core.has(model) && !extras.has(model));
    assert.deepEqual(missing, [], `Northstar leaves these empty: ${missing.join(", ")}`);
  });

  // The workspace spec is written once, before the jobs run side by side. A
  // job writing one of its models would race the other two jobs for it.
  for (const job of JOBS) {
    test(`${job.name} leaves the workspace's own examples to the workspace spec`, () => {
      const written = modelsWritten(evaluate(job.spec).rows);
      const stray = EXAMPLE_WORKSPACE_MODEL_ORDER.filter((model) => written.has(model));
      assert.deepEqual(stray, [], `${job.name} writes workspace models: ${stray.join(", ")}`);
    });
  }

  for (const job of JOBS) {
    test(`${job.name} fills every reference board`, () => {
      const { rows } = evaluate(job.spec);
      const categories = new Set(createsOf(rows, "referenceItem").map((row) => row.category));
      // Northstar's own seeder already writes the MOOD board.
      if (!job.full) categories.add("MOOD");
      for (const category of ["MOOD", "REFERENCE", "STORYBOARD", "BRIEF", "OTHER"]) {
        assert.ok(categories.has(category), `${job.name} has no ${category} reference`);
      }
    });

    test(`${job.name} uses every treatment slide layout, each with content`, () => {
      const { rows } = evaluate(job.spec);
      const slides = createsOf(rows, "treatmentSlide");
      const layouts = new Set(slides.map((row) => row.layoutType));
      // Northstar's own seeder writes these three; lib/example-project-seed.ts
      // gives them content.
      if (!job.full) for (const layout of ["COVER", "THREE_COLUMN", "CLOSING"]) layouts.add(layout);
      for (const layout of [
        "COVER",
        "STATS_COLUMN",
        "NUMBERED_LIST",
        "TEST_ITEMS",
        "THREE_COLUMN",
        "SCHEDULE_GRID",
        "LOCATION_THREE_COL",
        "CLOSING",
      ]) {
        assert.ok(layouts.has(layout), `${job.name} has no ${layout} slide`);
      }
      for (const slide of slides) {
        const content = slide.content as Record<string, unknown> | undefined;
        assert.ok(
          content && Object.keys(content).length > 0,
          `${job.name} slide ${String(slide.layoutType)} has empty content`,
        );
      }
    });

    // The Archive page and the wrap packet keep only these categories and
    // drop any other label, so a free-text entry reads as nothing archived.
    test(`${job.name} archives in the categories the wrap packet counts`, () => {
      const { rows } = evaluate(job.spec);
      for (const record of createsOf(rows, "archiveRecord")) {
        const set = record.preserveSet as unknown[];
        assert.ok(Array.isArray(set) && set.length > 0, `${job.name} archive ${record.id} preserves nothing`);
        for (const entry of set) {
          assert.ok(
            (WRAP_PRESERVE_SET_CATEGORIES as readonly unknown[]).includes(entry),
            `${job.name} archive ${record.id} uses "${String(entry)}", not a preserve-set category`,
          );
        }
      }
    });
  }

  test("the closed job archived every category, so its packet has no gaps", () => {
    const { rows } = evaluate(mesquiteMainJob);
    const covered = new Set(createsOf(rows, "archiveRecord").flatMap((record) => record.preserveSet as string[]));
    assert.deepEqual(
      WRAP_PRESERVE_SET_CATEGORIES.filter((category) => !covered.has(category)),
      [],
    );
  });
});

describe("every example row stays inside its own job", () => {
  const seen = new Map<string, string>();
  for (const job of JOBS) {
    const { rows, keyOf } = evaluate(job.spec);
    const projectId = exampleRecordId(NAMESPACE, job.projectKey);

    test(`${job.name}: every row is an example row with its job's key prefix`, () => {
      for (const model of EXAMPLE_JOB_MODEL_ORDER) {
        for (const row of rows[model] ?? []) {
          const id = row.create.id;
          assert.ok(isExampleRecordId(id), `${model} ${id} is not an example id`);
          const key = keyOf.get(id) ?? "";
          const ownKey = key.startsWith(job.prefix) || (model === "project" && key === job.projectKey);
          assert.ok(ownKey, `${job.name} writes ${model} "${key}", outside its own ${job.prefix} keys`);
          assert.ok(!seen.has(id), `${model} "${key}" is written by both ${seen.get(id)} and ${job.name}`);
          seen.set(id, job.name);
        }
      }
    });

    test(`${job.name}: no row points at another job's project`, () => {
      for (const model of EXAMPLE_JOB_MODEL_ORDER) {
        for (const create of createsOf(rows, model)) {
          if (typeof create.projectId === "string") {
            assert.equal(create.projectId, projectId, `${job.name} ${model} ${String(create.id)} is on another project`);
          }
        }
      }
    });

    test(`${job.name}: every date is a real date`, () => {
      const walk = (value: unknown, path: string) => {
        if (value instanceof Date) assert.ok(!Number.isNaN(value.getTime()), `${path} is an invalid date`);
        else if (value && typeof value === "object") {
          for (const [key, child] of Object.entries(value)) walk(child, `${path}.${key}`);
        }
      };
      walk(rows, job.name);
    });

    // Both columns are plain strings in the schema, but the Files tab
    // (app/app/production/projects/[id]/tabs/FilesTab.tsx) validates every
    // row it loads and throws the WHOLE list away as a failed request if one
    // row carries an uploader or category outside these sets.
    test(`${job.name}: every file and portal asset passes the Files tab's own check`, () => {
      const categories = new Set<string>(PROJECT_FILE_CATEGORIES.map((category) => category.value));
      for (const row of createsOf(rows, "projectFile")) {
        assert.ok(row.uploadedBy === "producer" || row.uploadedBy === "client", `${String(row.id)} uploadedBy`);
        assert.ok(categories.has(String(row.category)), `${String(row.id)} category ${String(row.category)}`);
      }
      for (const row of createsOf(rows, "portalAsset")) {
        assert.ok(row.uploadedBy === "producer" || row.uploadedBy === "client", `${String(row.id)} uploadedBy`);
      }
    });

    test(`${job.name}: no em dash in any example string`, () => {
      assert.ok(!JSON.stringify(rows).includes(EM_DASH), `${job.name} contains U+2014`);
    });
  }
});

describe("the workspace's own examples", () => {
  const { rows, keyOf } = evaluate(workspaceExamples);

  test("fill the pipeline, gear, catalog, library, network and vendor categories", () => {
    const written = modelsWritten(rows);
    const missing = EXAMPLE_WORKSPACE_MODEL_ORDER.filter((model) => !written.has(model));
    assert.deepEqual(missing, [], `the workspace leaves these empty: ${missing.join(", ")}`);
    // Tasks go on the workspace's own Internal board (ctx.internalBoardId),
    // which belongs to no job, so they are the one job model allowed here.
    const internalBoard = new Set<ExampleJobModel>(["task", "taskChecklistItem"]);
    const stray = [...written].filter((model) => !WORKSPACE_MODELS.has(model) && !internalBoard.has(model));
    assert.deepEqual(stray, [], `the workspace spec writes job models: ${stray.join(", ")}`);
  });

  test("every row is an example row keyed ws-", () => {
    for (const model of modelsWritten(rows)) {
      for (const row of rows[model] ?? []) {
        assert.ok(isExampleRecordId(row.create.id), `${model} ${row.create.id} is not an example id`);
        assert.ok((keyOf.get(row.create.id) ?? "").startsWith("ws-"), `${model} ${row.create.id} is not keyed ws-`);
      }
    }
  });

  // The pipeline's closed-stage counts and dollars come from a groupBy over
  // the whole table (app/app/pipeline/page.tsx). An example deal sits in an
  // open stage, where the board's value totals leave examples out.
  test("every example deal is still open", () => {
    for (const row of createsOf(rows, "opportunity")) {
      assert.ok(
        (ACTIVE_OPPORTUNITY_STAGES as readonly string[]).includes(String(row.stage)),
        `${String(row.id)} is in closed stage ${String(row.stage)}`,
      );
    }
  });

  // Each of these is unique per workspace. A producer's own "camera-rental"
  // category or a gear SKU they import must never collide with an example.
  test("unique keys cannot collide with a producer's own", () => {
    for (const row of createsOf(rows, "gearItem")) {
      if (row.sku != null) assert.match(String(row.sku), /^EX-/, `${String(row.id)} sku`);
    }
    for (const row of createsOf(rows, "companyDocument")) assert.match(String(row.slug), /^example-/, `${String(row.id)} slug`);
    for (const row of createsOf(rows, "vendorCategory")) assert.match(String(row.slug), /^example-/, `${String(row.id)} slug`);
    for (const row of createsOf(rows, "networkResource")) assert.equal(row.baselineKey ?? null, null, `${String(row.id)} baselineKey`);
  });

  test("no em dash in any example string", () => {
    assert.ok(!JSON.stringify(rows).includes(EM_DASH), "the workspace examples contain U+2014");
  });

  // A listing's photos are real JPEG photos stored with the app. Drawings
  // looked like cartoons next to real work, and a borrowed image once put
  // another place on the Trinity Groves listing, so each photo must be a
  // JPEG on disk and belong to exactly one listing.
  test("every listing has a hero photo of its own", () => {
    const owner = new Map<string, string>();
    for (const row of createsOf(rows, "locationListing")) {
      const images = row.images as { url: string; isHero: boolean }[];
      assert.ok(images.some((image) => image.isHero), `${String(row.id)} has no hero photo`);
      for (const image of images) {
        assert.match(image.url, /^\/example-project\/listings\/[a-z0-9-]+\.jpg$/, `${image.url} is not a listing photo`);
        const bytes = readFileSync(join(process.cwd(), "public", image.url));
        assert.ok(bytes[0] === 0xff && bytes[1] === 0xd8, `${image.url} is not a JPEG`);
        const previous = owner.get(image.url);
        assert.ok(!previous || previous === String(row.id), `${image.url} is used by two listings`);
        owner.set(image.url, String(row.id));
      }
    }
  });
});
