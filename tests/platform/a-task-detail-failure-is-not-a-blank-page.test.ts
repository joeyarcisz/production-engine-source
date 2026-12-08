/**
 * Two defects in one merge expression on /app/production/tasks.
 *
 * The cross-project list (GET /api/production/tasks) reads
 * `_count: { select: { checklist: true } }` and never the checklist rows. The
 * client typed those rows as CrossProjectTask anyway, whose `checklist` is
 * required, and TypeScript never noticed because the rows arrive through
 * `res.json()`. Two consequences, both live:
 *
 *   A FAILED DETAIL FETCH BLANKED THE PAGE. selectTask answered a non-ok
 *   response, and a network error, by handing the LIST ROW to the detail
 *   panel and toasting "Showing summary only". The panel opens with
 *   `task.checklist.filter(...)`, so the summary it promised was a TypeError
 *   and the whole page went to the client error boundary. The one path that
 *   exists to survive a bad response was the path that killed the page.
 *
 *   SELECTING A PROJECT TASK DROPPED ITS PROJECT. Both detail routes return
 *   `board` as `{ projectId }` alone. The list returns `board` as
 *   `{ id, projectId, project: { id, title } }`. `{ ...row, ...detail }`
 *   therefore replaced the rich board with the narrow one, and the panel's
 *   "Project Title ->" link, which reads `task.board.project`, disappeared on
 *   every single selection. Not an edge case: the normal path.
 *
 * So the guard has two halves. The route facts are read from the routes
 * themselves, because they are what make the client's handling necessary: if
 * the list ever starts returning checklists, or the detail routes ever start
 * returning a whole board, these assertions should be the thing that says so.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");

/**
 * Comments in this file quote the strings it bans, and the client's own doc
 * comment quotes the toast that used to lie. Match against code only.
 */
const codeOf = (file: string) =>
  read(file)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const CLIENT = "app/app/production/tasks/TasksPageClient.tsx";
const PROJECT_CLIENT =
  "app/app/production/projects/[id]/tasks/ProjectTasksClient.tsx";
const BOARD_ROUTE = "app/api/production/tasks/boards/[projectId]/route.ts";
const LIST_ROUTE = "app/api/production/tasks/route.ts";
const BOARD_TASK_ROUTE =
  "app/api/production/tasks/boards/[projectId]/tasks/[taskId]/route.ts";
const INTERNAL_TASK_ROUTE =
  "app/api/production/tasks/internal/tasks/[taskId]/route.ts";

describe("the list route is not a source of whole tasks", () => {
  test("it counts checklist items and never loads them", () => {
    const route = read(LIST_ROUTE);
    assert.match(
      route,
      /_count: \{ select: \{ checklist: true \} \}/,
      "the list is expected to carry a checklist COUNT",
    );
    assert.doesNotMatch(
      route,
      /checklist: \{ orderBy/,
      "if the list starts loading checklist rows, TaskListRow in the client " +
        "is no longer telling the truth and the panel could take a row directly",
    );
  });

  test("it carries the board the panel links through", () => {
    // This is the half the detail routes do not have, which is why every
    // merge in the client re-pins board from the row.
    const route = read(LIST_ROUTE);
    assert.match(route, /board: \{[\s\S]*?project: \{ select: \{ id: true, name: true \} \}/);
  });
});

describe("the detail routes return a narrower board than the list", () => {
  test("the project-board task route selects projectId only", () => {
    const route = read(BOARD_TASK_ROUTE);
    assert.match(
      route,
      /board: \{ select: \{ projectId: true \} \}/,
      "spreading this over a list row is what dropped the project link",
    );
  });

  test("the internal task route returns no board at all", () => {
    const route = read(INTERNAL_TASK_ROUTE);
    assert.doesNotMatch(route, /include: \{[\s\S]*?board:/);
  });
});

describe("a task that will not open leaves the page standing", () => {
  const client = codeOf(CLIENT);

  test("list rows are typed without the field they do not carry", () => {
    assert.match(
      client,
      /type TaskListRow = Omit<CrossProjectTask, "checklist">/,
      "the row type is what makes handing a row to the panel a compile error",
    );
    assert.match(client, /useState<TaskListRow\[\]>/);
  });

  test("the panel still demands a whole task", () => {
    // TaskDetailPanel dereferences task.checklist five times. If its prop
    // loosens to the row type, every one of those is a crash again.
    assert.match(client, /task: CrossProjectTask;/);
  });

  test("a failed detail read renders a failure, not a half-drawn panel", () => {
    assert.match(client, /<LoadFailureNotice/);
    assert.match(client, /kind: "error"/);
    assert.doesNotMatch(
      client,
      /Showing summary only/,
      "the summary it promised was a TypeError",
    );
  });

  test("the failure offers the retry that the toast never did", () => {
    assert.match(client, /onRetry=\{\(\) => void selectTask\(detail\.row\)\}/);
  });

  test("every merge of a server response re-pins the board", () => {
    const spreads = [...client.matchAll(/\.\.\.(loaded|updated|patch),/g)];
    assert.ok(
      spreads.length >= 4,
      `expected the detail and write merges, found ${spreads.length}`,
    );
    const pinned = [
      ...client.matchAll(/\.\.\.(?:loaded|updated|patch),\s*board: /g),
    ];
    assert.equal(
      pinned.length,
      spreads.length,
      "a server response spread without `board:` after it replaces the row's " +
        "board with { projectId }, and the panel loses its project link",
    );
  });

  test("the checklist is defaulted rather than assumed", () => {
    assert.match(client, /checklist: loaded\.checklist \?\? \[\]/);
  });
});

/**
 * The project-scoped board had the same shape of hole one level up.
 *
 * fetchBoard handled ok and 404 and fell off the end for everything else, so a
 * 500 left board null and needsSetup false, and `if (!board) return null` drew
 * the project's Tasks tab as literally nothing. A thrown fetch was worse: no
 * catch, so setLoading(false) never ran and the tab held "Loading..." forever.
 * Both are states a producer cannot tell apart from an empty project.
 */
describe("a project task board that will not load says so", () => {
  const client = codeOf(PROJECT_CLIENT);

  test("the board route really can answer something other than ok or 404", () => {
    // Without this the branch below is unreachable and the guard is theatre.
    const route = read(BOARD_ROUTE);
    assert.match(route, /status: 500/);
    assert.match(route, /status: 404/);
  });

  test("the silent null render is gone", () => {
    assert.doesNotMatch(
      client,
      /if \(!board\) return null/,
      "an unexplained blank tab is indistinguishable from a project with no tasks",
    );
    assert.match(client, /<LoadFailureNotice/);
  });

  test("a failed read is captured rather than dropped", () => {
    assert.match(client, /setLoadError\(\s*await readApiError\(/);
    assert.match(client, /catch \(err\) \{[\s\S]*?setLoadError\(loadFailureMessage\(/);
  });

  test("the spinner always ends, including on a thrown fetch", () => {
    assert.match(
      client,
      /\} finally \{\s*setLoading\(false\);\s*\}/,
      "setLoading(false) has to be unconditional or a network error hangs the tab",
    );
  });

  test("the failure points at the other place these tasks are readable", () => {
    assert.match(client, /href="\/app\/production\/tasks"/);
  });
});
