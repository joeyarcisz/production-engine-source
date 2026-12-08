import assert from "node:assert/strict";
import test from "node:test";
import {
  FrameioReadError,
  listFrameioComments,
  listFrameioShares,
  readFrameioFileVersions,
  searchFrameio,
} from "../../lib/integrations/frameio";

interface Call {
  url: string;
  method: string;
  auth: string | null;
  body: unknown;
}

function stub(routes: Record<string, { status?: number; body: unknown }>) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method: init?.method ?? "GET",
      auth: headers.get("Authorization"),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    const path = url.replace("https://api.frame.io/v4", "").split("?")[0];
    const route = routes[path];
    if (!route) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify(route.body), {
      status: route.status ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const base = { accessToken: "tok", accountId: "acct-1" };

test("search posts a lexical query to the account and unwraps each result", async () => {
  const { calls, fetchImpl } = stub({
    "/accounts/acct-1/search": {
      body: {
        data: [
          {
            type: "file_result",
            matches: [],
            result: {
              id: "file-2",
              name: "Refuel Cut 2.mov",
              project_id: "proj-1",
              view_url: "https://next.frame.io/x",
              updated_at: "2026-09-01T00:00:00Z",
            },
          },
          { type: "project_result", matches: [], result: { id: "proj-1", name: "Refuel" } },
        ],
      },
    },
  });
  const out = await searchFrameio({ ...base, query: "cut 2", kind: "files" }, fetchImpl);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].auth, "Bearer tok");
  assert.deepEqual(calls[0].body, {
    engine: "lexical",
    query: "cut 2",
    filters: { files_and_version_stacks: true, folders: false, projects: false },
  });
  assert.equal(out.results[0].id, "file-2");
  assert.equal(out.results[0].type, "file");
  assert.equal(out.results[0].projectId, "proj-1");
  assert.equal(out.results[1].type, "project");
});

test("comments come back with timecode, author and text", async () => {
  const { calls, fetchImpl } = stub({
    "/accounts/acct-1/files/file-2/comments": {
      body: {
        data: [
          {
            id: "c1",
            text: "Swap the end card",
            timestamp: "00:00:42:10",
            created_at: "2026-09-02T00:00:00Z",
            completed_at: null,
            owner: { name: "Ana Reyes", email: "ana@client.test" },
          },
          { id: "c2", text: "Love it", timestamp: 12, owner: { name: null, email: "dev@client.test" } },
        ],
      },
    },
  });
  const out = await listFrameioComments({ ...base, fileId: "file-2" }, fetchImpl);
  assert.match(calls[0].url, /include=owner/);
  assert.match(calls[0].url, /timestamp_as_timecode=true/);
  assert.deepEqual(out.comments[0], {
    id: "c1",
    timecode: "00:00:42:10",
    author: "Ana Reyes",
    text: "Swap the end card",
    createdAt: "2026-09-02T00:00:00Z",
    completed: false,
  });
  assert.equal(out.comments[1].author, "dev@client.test");
  assert.equal(out.comments[1].timecode, "12");
});

test("a file in a version stack lists every version and its review fields", async () => {
  const { fetchImpl } = stub({
    "/accounts/acct-1/files/file-2": {
      body: {
        data: {
          id: "file-2",
          name: "Cut 2",
          status: "transcoded",
          parent_id: "stack-1",
          metadata: [
            { field_definition_name: "Status", value: [{ display_name: "Needs Review" }] },
          ],
        },
      },
    },
    "/accounts/acct-1/version_stacks/stack-1/children": {
      body: { data: [{ id: "file-1", name: "Cut 1" }, { id: "file-2", name: "Cut 2" }] },
    },
  });
  const out = await readFrameioFileVersions({ ...base, fileId: "file-2" }, fetchImpl);
  assert.equal(out.inVersionStack, true);
  assert.equal(out.versions.length, 2);
  assert.equal(out.versions[1].isThisFile, true);
  assert.deepEqual(out.reviewFields, { Status: ["Needs Review"] });
  assert.equal(out.mediaStatus, "transcoded");
});

test("a file in a plain folder reads as a single version", async () => {
  const { fetchImpl } = stub({
    "/accounts/acct-1/files/file-9": {
      body: { data: { id: "file-9", name: "Selects", parent_id: "folder-1" } },
    },
  });
  const out = await readFrameioFileVersions({ ...base, fileId: "file-9" }, fetchImpl);
  assert.equal(out.inVersionStack, false);
  assert.deepEqual(out.versions, []);
});

test("share links carry the short url and last viewed time", async () => {
  const { fetchImpl } = stub({
    "/accounts/acct-1/projects/proj-1/shares": {
      body: {
        data: [
          {
            id: "s1",
            name: "Client review",
            short_url: "https://f.io/abc",
            enabled: true,
            access: "public",
            expiration: null,
            last_viewed_at: "2026-09-03T00:00:00Z",
          },
        ],
      },
    },
  });
  const out = await listFrameioShares({ ...base, projectId: "proj-1" }, fetchImpl);
  assert.equal(out.shares[0].url, "https://f.io/abc");
  assert.equal(out.shares[0].enabled, true);
  assert.equal(out.shares[0].lastViewedAt, "2026-09-03T00:00:00Z");
});

test("a refused read says to reconnect instead of returning nothing", async () => {
  const { fetchImpl } = stub({
    "/accounts/acct-1/projects/proj-1/shares": { status: 403, body: {} },
  });
  await assert.rejects(
    listFrameioShares({ ...base, projectId: "proj-1" }, fetchImpl),
    (error: unknown) => error instanceof FrameioReadError && /reconnect/.test(error.message),
  );
});
