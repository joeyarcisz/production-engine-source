import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SOURCE_ROOT = process.env.PE_CALL_SHEET_PRINT_ROLE_TEST_SOURCE_ROOT ?? ROOT;
type CrewRow = {
  id: string; crewMemberId: string | null; name: string; role: string;
  callTime: string | null; phone: string | null; email: string | null;
};
type Contact = { role: string; name: string | null; phone: string | null; email: string | null };
type Fallback = { director: string | null; producer: string | null };
type PrintBehavior = {
  classifyDept: (role: string) => string;
  pickKeyContacts: (crew: CrewRow[], fallback: Fallback) => Contact[];
  selectPrintContacts: (crew: CrewRow[], project: Fallback, keyContacts: Contact[]) => Contact[];
};

function loadPrintBehavior(): PrintBehavior {
  const file = path.join(SOURCE_ROOT, "lib/call-sheet-print.tsx");
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const shellPath = path.join(ROOT, "components/shared/PrintDocShell.tsx");
  const shell = ts.createSourceFile(shellPath, readFileSync(shellPath, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  // The key-contact scan moved to lib/call-sheet-key-contacts.ts so the
  // "Sync from crew" route can write the same people the sheet prints.
  const contactsPath = path.join(SOURCE_ROOT, "lib/call-sheet-key-contacts.ts");
  const contacts = ts.createSourceFile(contactsPath, readFileSync(contactsPath, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  function declaration(parsed: ts.SourceFile, name: string) {
    const matches = parsed.statements.filter((statement) =>
      (ts.isFunctionDeclaration(statement) && statement.name?.text === name)
      || (ts.isVariableStatement(statement) && statement.declarationList.declarations.some(
        (entry) => ts.isIdentifier(entry.name) && entry.name.text === name,
      )));
    assert.equal(matches.length, 1, "expected the actual print declaration " + name);
    return matches[0].getText(parsed).replace(/^export\s+/, "");
  }
  const body = source.statements.find((statement) => ts.isFunctionDeclaration(statement)
    && statement.name?.text === "CallSheetPrintBodyInner");
  assert.ok(body, "the shared print body must remain available");
  const selections: ts.Expression[] = [];
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
      && node.name.text === "keyContacts" && node.initializer) selections.push(node.initializer);
    ts.forEachChild(node, visit);
  }
  visit(body);
  assert.equal(selections.length, 1, "expected the shared print body's contact selection");

  // AST extraction only locates live code. The real regexes, classifiers and
  // manual-contact selection execute; no desired implementation is substituted.
  // Keeping this pure avoids database, branding and rendering dependencies.
  const executable = [
    declaration(shell, "emptyIfPlaceholder"),
    ...["DEPARTMENTS", "classifyDept"].map((name) => declaration(source, name)),
    ...["KEY_CONTACT_ROLES", "pickKeyContacts"].map((name) => declaration(contacts, name)),
    `function selectPrintContacts(crew, project, keyContacts) {
      const callSheet = { keyContacts };
      return (${selections[0].getText(source)});
    }
    export { classifyDept, pickKeyContacts, selectPrintContacts };`,
  ].join("\n");
  const { outputText } = ts.transpileModule(executable, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports: Record<string, unknown> = {};
  new Function("exports", outputText)(exports);
  for (const name of ["classifyDept", "pickKeyContacts", "selectPrintContacts"]) assert.equal(typeof exports[name], "function");
  return exports as unknown as PrintBehavior;
}

const print = loadPrintBehavior();
const noFallback: Fallback = { director: null, producer: null };
const dp: CrewRow = {
  id: "crew-dp", crewMemberId: "member-dp", name: "Avery Brooks", role: "Director of Photography",
  callTime: "07:00", phone: "555-0101", email: "dp@example.invalid",
};
const director: CrewRow = {
  id: "crew-director", crewMemberId: "member-director", name: "Riley Chen", role: "Director",
  callTime: "07:15", phone: "555-0102", email: "director@example.invalid",
};
const dpContact: Contact = { role: "DP", name: "Avery Brooks", phone: "555-0101", email: "dp@example.invalid" };
const directorContact: Contact = { role: "Director", name: "Riley Chen", phone: "555-0102", email: "director@example.invalid" };

test("print classifies existing DP role variants as Camera and never as the Director contact", () => {
  const variants = ["Director of Photography", "director of photography", "DIRECTOR OF PHOTOGRAPHY", "Director of Photography (DP)", "DP", "Cinematographer"];
  assert.deepEqual(variants.map((role) => ({
    role, department: print.classifyDept(role), contacts: print.pickKeyContacts([{ ...dp, role }], noFallback),
  })), variants.map((role) => ({ role, department: "Camera", contacts: [dpContact] })));
});

test("print keeps a real Director and DP as separate contacts regardless of crew order", () => {
  for (const crew of [[dp, director], [director, dp]]) {
    assert.deepEqual(print.pickKeyContacts(crew, noFallback), [directorContact, dpContact]);
  }
});

test("a project Director fallback carries no DP phone or email into the printed contact", () => {
  assert.deepEqual(print.selectPrintContacts([dp], { director: "Project Director", producer: null }, []), [
    { role: "Director", name: "Project Director", phone: null, email: null },
    dpContact,
  ]);
});

test("print preserves established departments, Director exclusions and producer-entered contacts", () => {
  const departments = [
    ["Director", "Production"], ["Production Coordinator", "Production"], ["1st AD", "Production"],
    ["Camera Operator", "Camera"], ["Gaffer", "Grip & Electric"], ["Sound Mixer", "Sound"],
    ["Art Director", "Art Department"], ["Set Decorator", "Art Department"], ["Production Designer", "Art Department"],
    ["Wardrobe Stylist", "Wardrobe"], ["Hair & Makeup", "Hair & Makeup"], ["Transport Driver", "Transport"],
    ["Unlisted Specialty", "Other"],
  ];
  assert.deepEqual(departments.map(([role]) => [role, print.classifyDept(role)]), departments);
  const excluded = ["Assistant Director", "Asst Director", "Art Director", "Set Decorator"];
  assert.deepEqual(print.pickKeyContacts(excluded.map((role, index) => ({ ...dp, id: "excluded-" + index, role })), noFallback), []);
  const manual: Contact[] = [
    { role: "Director", name: "Producer-entered Director", phone: "555-0110", email: "manual-director@example.invalid" },
    { role: "On-site Contact", name: "Producer-entered Contact", phone: null, email: "manual-contact@example.invalid" },
  ];
  assert.deepEqual(print.selectPrintContacts([dp, director], { director: "Fallback Director", producer: "Fallback Producer" }, manual), manual);
});
