import assert from "node:assert/strict";
import test from "node:test";
import { inheritedCallSheetCrew, resolveCallSheetCrew, crewIdentity } from "../../lib/call-sheet-editor-roster";
import { unionCrewRows } from "../../lib/call-sheet-key-contacts";

const person = { id: "day-alex", crewMemberId: "alex", name: "Alex Fixture", role: "Camera", callTime: "07:30", notes: "PRIVATE rate negotiation", dayRateCents: 95000, crewMember: { phone: "555-0100", email: "alex@example.invalid" } };

test("inherited editor data excludes internal notes and rates before serialization", () => {
  const rows = inheritedCallSheetCrew({ scheduleDay: { crewAssignments: [person] }, project: { projectCrew: [{ ...person, id: "project-alex" }] } });
  assert.deepEqual(rows, [
    { id: "sca:day-alex", crewMemberId: "alex", name: "Alex Fixture", role: "Camera", callTime: "07:30", notes: null, phone: "555-0100", email: "alex@example.invalid" },
    { id: "pc:project-alex", crewMemberId: "alex", name: "Alex Fixture", role: "Camera", callTime: null, notes: null, phone: "555-0100", email: "alex@example.invalid" },
  ]);
  assert.doesNotMatch(JSON.stringify(rows), /PRIVATE|95000|dayRate/);
});

test("editor matches output precedence, manual identity and blank-value behavior", () => {
  const inheritedCrew = inheritedCallSheetCrew({ scheduleDay: { crewAssignments: [person, { ...person, id: "manual", crewMemberId: null, name: "  Pat Fixture ", role: " Gaffer " }] }, project: { projectCrew: [{ ...person, id: "project-alex" }, { ...person, id: "project-manual", crewMemberId: null, name: "pat fixture", role: "gaffer" }] } });
  const crewCalls = [{ id: "override", crewMemberId: "alex", name: "Alex Fixture", role: "DP", callTime: "07:45", notes: "Bring slate", phone: null, email: null }];
  const expected = unionCrewRows([[{ ...crewCalls[0], id: "cc:override" }], inheritedCrew]);
  assert.deepEqual(resolveCallSheetCrew({ crewCalls, inheritedCrew }), expected);
  assert.equal(expected.length, 2);
  assert.equal(expected[0].callTime, "07:45");
  assert.equal(expected[0].notes, "Bring slate");
  assert.equal(expected[0].email, "alex@example.invalid");
  assert.equal(resolveCallSheetCrew({ crewCalls: [{ ...crewCalls[0], callTime: "" }], inheritedCrew })[0].callTime, "");
  assert.notEqual(crewIdentity(person), crewIdentity({ ...person, crewMemberId: null }));
  assert.equal(crewIdentity({ ...person, crewMemberId: null, name: " PAT ", role: " Gaffer " }), crewIdentity({ ...person, crewMemberId: null, name: "pat", role: "gaffer" }));
});

test("an absent schedule day and empty project roster are genuinely empty", () => {
  assert.deepEqual(inheritedCallSheetCrew({ project: { projectCrew: [] }, scheduleDay: null }), []);
  assert.deepEqual(resolveCallSheetCrew({ crewCalls: [] }), []);
});
