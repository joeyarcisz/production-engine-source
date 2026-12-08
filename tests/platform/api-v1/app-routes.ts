/**
 * Loads an app route module (a session-authenticated /api/production route)
 * for the parity suites, with only the session boundary stubbed: the signed-in
 * admin comes from globalThis.__parityUser, and the route runs inside the
 * tenant scope the test enters. The database, the tenant extension, the
 * activity log, the closed-project guard and every lib/ write path stay real,
 * so a parity snapshot taken before the service extraction still holds after
 * it.
 *
 * Not a test file itself: the runner only picks up `*.test.ts`.
 */
import { createRequire } from "node:module";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const requireHere = createRequire(import.meta.url);

/**
 * The session boundary. assertRelationTenant and assertRelationTenantOrThrow
 * are the real functions' bodies (lib/admin-auth.ts): the stub replaces the module, and the relation check
 * is part of the behavior under test.
 */
const FIXTURE = `
export const authorizeRequest = async () => null;
export const requireAdminUser = async () => globalThis.__parityUser;
export const getSessionUserFromRequest = async () => globalThis.__parityUser;
export const assertProjectTenant = async () => null;
export async function assertRelationTenant(delegate, id) {
  if (id === null || id === undefined || id === "") return null;
  const row = await delegate.findFirst({ where: { id }, select: { id: true } });
  if (!row) return Response.json({ error: "Not found" }, { status: 404 });
  return null;
}
export async function assertRelationTenantOrThrow(delegate, id, label) {
  if (id === null || id === undefined || id === "") return null;
  const row = await delegate.findFirst({ where: { id }, select: { id: true } });
  if (!row) throw new Error(label + " " + id + " was not found in this workspace.");
  return id;
}
export const withTenantRoute = (handler) => handler;
export const logError = () => {};
export const logWarn = () => {};
export const trackServerEvent = () => {};
`;
const STUBBED = /^(@\/lib\/|\.\/|\.\.\/)(admin-auth|route-tenant|logger|server-analytics)$/;

export type RouteModule = Record<string, (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>>;

export async function appRouteLoader() {
  const directory = await mkdtemp(join(tmpdir(), "api-v1-parity-"));
  async function load(route: string): Promise<RouteModule> {
    const compiled = await build({
      entryPoints: [resolve(route)],
      bundle: true,
      platform: "node",
      format: "esm",
      write: false,
      logLevel: "silent",
      plugins: [
        {
          name: "parity-route-fixture",
          setup(builder) {
            builder.onResolve({ filter: STUBBED }, (args) => ({ path: args.path, namespace: "fixture" }));
            builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: FIXTURE }));
            // One Prisma client and one tenant scope for the route and the test.
            builder.onResolve({ filter: /^(@\/lib\/prisma|\.\/prisma|\.\.\/prisma)$/ }, () => ({ path: resolve("lib/prisma.ts"), external: true }));
            builder.onResolve({ filter: /^@prisma\/client$/ }, () => ({ path: requireHere.resolve("@prisma/client"), external: true }));
            builder.onResolve({ filter: /^next\/server$/ }, () => ({ path: "response", namespace: "response" }));
            // `after` work (the Google Calendar mirror) is dropped: it runs after the response in Next.
            builder.onLoad({ filter: /.*/, namespace: "response" }, () => ({ contents: "export const NextResponse = Response;\nexport const after = () => {};" }));
          },
        },
      ],
    });
    const modulePath = join(directory, `${route.replace(/[^\w]+/g, "-")}.mjs`);
    await writeFile(modulePath, compiled.outputFiles[0]!.text);
    return (await import(pathToFileURL(modulePath).href)) as RouteModule;
  }
  return { load, cleanup: () => rm(directory, { recursive: true, force: true }) };
}

/** Calls one exported handler with a JSON body, as Next would. */
export async function callRoute(
  mod: RouteModule,
  method: string,
  params: Record<string, string>,
  body?: unknown,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- response bodies are asserted field by field
): Promise<{ status: number; body: any }> {
  const handler = mod[method];
  if (!handler) throw new Error(`route does not export ${method}`);
  const request = new Request("http://localhost/api/production", {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const res = await handler(request, { params: Promise.resolve(params) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
