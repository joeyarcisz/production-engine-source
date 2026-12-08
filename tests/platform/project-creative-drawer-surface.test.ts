import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import {
  Children,
  createElement,
  isValidElement,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";
import ts from "typescript";

// CR4 follow-up: inspect the actual private drawer's rendered element tree.
// Only its outer surface and sticky header may change. This checks palette
// binding and callback/link contracts, not computed CSS, contrast, viewport
// coverage, focus, or browser reachability. Parent owns that real-browser proof.
// The seven-kind control includes the existing private script compatibility
// branch; it does not introduce a new route. No request or write handler runs.
const ROOT = path.resolve(import.meta.dirname, "../..");
const componentPath = "app/app/production/projects/[id]/tabs/CreativeTab.tsx";
const source = readFileSync(path.join(ROOT, componentPath), "utf8");
const runtimeRequire = createRequire(import.meta.url);
type Props = {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  href?: string;
  src?: string;
  target?: string;
  onClick?: () => void;
  [key: string]: unknown;
};
type Element = ReactElement<Props>;
type Component = (props: Props) => ReactNode;
type Kind =
  | "script"
  | "storyboard"
  | "references"
  | "moodboards"
  | "shot_list"
  | "notes"
  | "client_feedback";
const titles: Record<Kind, string> = {
  script: "Script",
  storyboard: "Storyboard",
  references: "Visual References",
  moodboards: "Moodboards",
  shot_list: "Shot List",
  notes: "Creative Notes",
  client_feedback: "Client Feedback",
};
const kinds = Object.keys(titles) as Kind[];
const linkHost = (props: Props) => createElement("a", props);
function DialogHost(props: Props) {
  return createElement("section", { role: "dialog" }, props.children);
}
const drawerModule = {
  exports: {} as { CreativeDetailDrawer: (props: Props) => Element },
};
const output = ts.transpileModule(
  `${source}\nexport { CreativeDetailDrawer };`,
  {
    fileName: componentPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  },
).outputText;
new Function("require", "module", "exports", "fetch", output)(
  (specifier: string) => {
    if (["react", "react/jsx-runtime"].includes(specifier))
      return runtimeRequire(specifier);
    if (
      ["next/link", "@/components/admin/LocalResourceLink"].includes(specifier)
    )
      return linkHost;
    if (specifier === "@/components/admin/DialogShell") return DialogHost;
    // These boundaries belong to the parent tab or to non-healthy states, not
    // this palette-only gate. Access fails instead of executing an external path.
    if (
      [
        "@/components/admin/ConfirmDialog",
        "@/components/admin/FileUpload",
        "@/components/app/EmptyState",
        "@/components/admin/AddSheetParts",
        "@/components/app/LoadFailureNotice",
        "@/lib/admin-fetch",
        "@/lib/failure-honesty",
        "@/lib/dates",
        "@/lib/portal-types",
        // Toasts are a write-path surface; a palette render must not raise one.
        "sonner",
      ].includes(specifier)
    )
      return {};
    // Real module, not a stub: the drawer reads REFERENCE_CATEGORIES and its
    // labels to build the control this test inspects. A stub would render an
    // empty palette and the assertions below would pass against nothing.
    if (specifier === "@/lib/production-types") {
      return runtimeRequire(path.join(ROOT, "lib/production-types"));
    }
    throw new Error(`Unexpected drawer import: ${specifier}`);
  },
  drawerModule,
  drawerModule.exports,
  () => assert.fail("Surface gate must never perform network requests"),
);

const now = "2026-09-03T09:00:00.000Z";
const projectId = "creative-surface-fixture";
function reference(category: string) {
  return {
    id: `ref-${category}`,
    title: `${category} source`,
    category,
    description: `${category} note`,
    sourceAttribution: null,
    fileUrl: `https://creative.example.test/${category}.jpg`,
    externalUrl: `https://creative.example.test/${category}`,
    fileType: "image/jpeg",
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  };
}
const refs = {
  script: reference("SCRIPT"),
  storyboard: reference("STORYBOARD"),
  references: reference("REFERENCE"),
  moodboards: reference("MOOD"),
  notes: reference("OTHER"),
};
const summary = {
  id: "list-1",
  projectId,
  title: "Scene one",
  sceneNumber: "1",
  description: null,
  scheduleDayId: null,
  createdAt: now,
  updatedAt: now,
  _count: { shots: 1 },
};
const shot = {
  id: "shot-1",
  shotNumber: "1A",
  description: "Wide frame",
  imageUrl: "https://creative.example.test/shot-1.jpg",
  equipment: null,
  lighting: null,
  locationId: null,
  estimatedDuration: null,
};

function drawer(kind: Kind, empty = false) {
  let closed = 0;
  const deleted: string[] = [];
  const shell = drawerModule.exports.CreativeDetailDrawer({
    kind,
    projectId,
    shotLists: empty ? [] : [summary],
    shotListDetails: empty ? [] : [{ ...summary, shots: [shot] }],
    scriptRefs: empty ? [] : [refs.script],
    storyboardRefs: empty ? [] : [refs.storyboard],
    moodRefs: empty ? [] : [refs.moodboards],
    visualRefs: empty ? [] : [refs.references],
    noteRefs: empty ? [] : [refs.notes],
    totalShotCount: empty ? 0 : 1,
    uncoveredShotCount: 0,
    storyboardShotCount: empty ? 0 : 1,
    linkedShootDays: 0,
    linkedLocations: 0,
    gearSignals: 0,
    collectionsIncomplete: false,
    coverageIncomplete: false,
    loading: false,
    recoveryError: null,
    onRetry: () => assert.fail("Healthy drawer must not retry"),
    onClose: () => {
      closed += 1;
    },
    onDeleteReference: (id: string) => {
      deleted.push(id);
    },
  });
  assert.equal(shell.props.variant, "drawer");
  assert.equal(shell.props.maxWidthClass, "max-w-2xl");
  assert.equal(shell.props.title, `Creative Detail: ${titles[kind]}`);
  assert.ok(
    isValidElement<Props>(shell.props.children),
    "drawer has one owned outer surface",
  );
  const outer = shell.props.children;
  const header = Children.toArray(outer.props.children)[0];
  assert.ok(isValidElement<Props>(header), "owned sticky header stays first");
  return { shell, outer, header, closed: () => closed, deleted };
}

function nodes(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!isValidElement<Props>(node)) return [];
  if (typeof node.type === "function")
    return nodes((node.type as Component)(node.props));
  return [node, ...nodes(node.props.children)];
}
function words(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(words).join(" ");
  return isValidElement<Props>(node) ? words(node.props.children) : "";
}
const text = (node: ReactNode) => words(node).replace(/\s+/g, " ").trim();
const classes = (node: Element) => (node.props.className ?? "").split(/\s+/);

function paletteBacked(props: Props, header = false): boolean {
  const backgrounds = (props.className ?? "")
    .split(/\s+/)
    .filter((token) => token.startsWith("bg-"));
  const fill = props.style?.backgroundColor ?? props.style?.background;
  if (backgrounds.length) {
    if (backgrounds.length !== 1 || fill !== undefined) return false;
    const token = backgrounds[0];
    if (header && token === "bg-inherit") return true;
    // The existing .admin-paper .bg-card rule installs a translucent fill;
    // use the token directly or bg-black for an opaque outer surface.
    if (!header && (token === "bg-card" || /\/(?!100$)/.test(token)))
      return false;
    return /^bg-(?:black|card|\[var\(--color-(?:black|card)\)\]|\(--color-(?:black|card)\))(?:\/(?:95|100))?$/.test(
      token,
    );
  }
  return (
    fill === "var(--color-black)" ||
    fill === "var(--color-card)" ||
    (header && fill === "inherit")
  );
}

test("Creative drawer palette source exists in both default and paper themes", () => {
  const css = readFileSync(path.join(ROOT, "app/globals.css"), "utf8");
  const blocks = [
    css.match(/@theme\s*\{([^}]+)\}/)?.[1],
    css.match(/\.admin-paper\s*\{([^}]+)\}/)?.[1],
  ];
  for (const block of blocks) {
    assert.ok(block, "both existing theme scopes must be present");
    for (const token of ["black", "card", "white", "chrome", "muted"])
      assert.match(block, new RegExp(`--color-${token}:\\s*[^;]+;`));
  }
});

test("Creative drawer surface checker accepts inherited tokens and rejects fixed dark fills", () => {
  assert.equal(paletteBacked({ className: "min-h-full bg-black" }), true);
  assert.equal(
    paletteBacked({
      style: { minHeight: "100%", backgroundColor: "var(--color-card)" },
    }),
    true,
  );
  assert.equal(paletteBacked({ className: "sticky bg-black/95" }, true), true);
  assert.equal(
    paletteBacked({ className: "bg-card" }),
    false,
    "the scoped bg-card class has a translucent override",
  );
  assert.equal(
    paletteBacked({ className: "bg-black/95" }),
    false,
    "outer background must not expose the dark shell",
  );
  assert.equal(paletteBacked({ className: "bg-[#0d0d0d]/95" }, true), false);
  assert.equal(paletteBacked({ style: { backgroundColor: "#0d0d0d" } }), false);
  assert.equal(paletteBacked({}), false);
});

test("Creative drawer outer surface covers at least the full panel, including empty content", () => {
  for (const kind of kinds)
    for (const empty of [false, true]) {
      const { outer } = drawer(kind, empty);
      assert.ok(
        classes(outer).includes("min-h-full") ||
          outer.props.style?.minHeight === "100%",
        `${kind}: outer surface must cover the panel and grow with long content`,
      );
    }
});

test("Creative drawer outer background follows the existing palette instead of exposing the dark shell", () => {
  for (const kind of kinds)
    for (const empty of [false, true]) {
      assert.ok(
        paletteBacked(drawer(kind, empty).outer.props),
        `${kind}: outer background must use --color-black or --color-card without transparency`,
      );
    }
});

test("Creative drawer sticky header follows the existing palette", () => {
  for (const kind of kinds)
    for (const empty of [false, true]) {
      const { header } = drawer(kind, empty);
      assert.ok(
        classes(header).includes("sticky") && classes(header).includes("top-0"),
        `${kind}: keep the existing sticky header`,
      );
      assert.ok(
        paletteBacked(header.props, true),
        `${kind}: fixed dark header must be replaced with an existing palette binding`,
      );
    }
});

for (const kind of kinds)
  test(`Creative drawer healthy ${kind} retains content and existing action wiring`, () => {
    drawer(kind, true); // Empty content must retain the same owned-surface contract.
    const h = drawer(kind),
      rendered = nodes(h.shell);
    assert.ok(
      rendered.some(
        (node) => node.type === "h2" && text(node) === titles[kind],
      ),
    );
    const close = rendered.find(
      (node) => node.type === "button" && text(node) === "Close",
    );
    assert.ok(close?.props.onClick);
    close.props.onClick();
    assert.equal(h.closed(), 1);
    const links = rendered.filter((node) => node.type === "a");
    if (kind === "shot_list") {
      assert.ok(
        links.some(
          (node) =>
            text(node) === "Open" &&
            node.props.href ===
              `/app/production/projects/${projectId}/shotlists/list-1`,
        ),
      );
      assert.ok(
        links.some(
          (node) =>
            text(node) === "Add shot list" &&
            node.props.href ===
              `/app/production/projects/${projectId}/shotlists/new`,
        ),
      );
    } else if (kind === "storyboard") {
      assert.ok(
        rendered.some(
          (node) =>
            node.type === "img" && node.props.src === refs.storyboard.fileUrl,
        ),
      );
      assert.ok(
        rendered.some(
          (node) => node.type === "img" && node.props.src === shot.imageUrl,
        ),
      );
      assert.ok(rendered.some((node) => text(node) === "No gaps visible"));
    } else {
      const item = kind === "client_feedback" ? refs.notes : refs[kind];
      assert.ok(text(h.outer).includes(item.title));
      assert.ok(
        links.some(
          (node) =>
            text(node) === "Open" &&
            node.props.href === item.externalUrl &&
            node.props.target === "_self",
        ),
      );
      const remove = rendered.find(
        (node) => node.type === "button" && text(node) === "Delete",
      );
      assert.ok(remove?.props.onClick);
      remove.props.onClick();
      assert.deepEqual(
        h.deleted,
        [item.id],
        "only the supplied callback spy receives the selected reference id",
      );
    }
  });
