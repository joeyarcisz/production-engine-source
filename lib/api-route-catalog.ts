/**
 * Runtime catalog of every Next.js App Router API route in this repository.
 *
 * The project assistant uses this catalog to discover the same internal API
 * surface exposed to a signed-in producer. Results are cached after the first
 * filesystem walk in a process.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const HTTP_METHOD_PATTERN =
  /export\s+(?:const\s+)?(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b|export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g;

export interface ApiRouteEntry {
  path: string;
  methods: string[];
}

let cached: ApiRouteEntry[] | null = null;

function fsPathToUrlPath(filePath: string, apiRoot: string): string {
  const relative = path.relative(apiRoot, filePath);
  const directory = path.dirname(relative);
  if (directory === "." || directory === "") return "/api";
  return `/api/${directory.replace(/\\/g, "/")}`;
}

function walkDirectory(
  directory: string,
  onRouteFile: (filePath: string) => void,
): void {
  let entries: string[];
  try {
    entries = readdirSync(directory);
  } catch {
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(directory, entry);
    let stat;
    try {
      stat = statSync(fullPath);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      walkDirectory(fullPath, onRouteFile);
    } else if (entry === "route.ts" || entry === "route.js") {
      onRouteFile(fullPath);
    }
  }
}

function extractMethods(content: string): string[] {
  const methods = new Set<string>();
  for (const match of content.matchAll(HTTP_METHOD_PATTERN)) {
    const method = match[1] ?? match[2];
    if (method) methods.add(method);
  }
  return Array.from(methods).sort();
}

function loadApiRouteCatalog(): ApiRouteEntry[] {
  if (cached) return cached;

  const apiRoot = path.join(process.cwd(), "app", "api");
  const routes: ApiRouteEntry[] = [];
  walkDirectory(apiRoot, (filePath) => {
    let content: string;
    try {
      content = readFileSync(filePath, "utf8");
    } catch {
      return;
    }
    const methods = extractMethods(content);
    if (methods.length === 0) return;
    routes.push({ path: fsPathToUrlPath(filePath, apiRoot), methods });
  });
  routes.sort((left, right) => left.path.localeCompare(right.path));
  cached = routes;
  return routes;
}

export function findRoutes(prefix?: string): ApiRouteEntry[] {
  const catalog = loadApiRouteCatalog();
  if (!prefix) return catalog;
  const normalized = prefix.startsWith("/") ? prefix : `/${prefix}`;
  return catalog.filter((route) => route.path.startsWith(normalized));
}

export type ActionClass =
  | "observe"
  | "update_internal"
  | "sensitive_internal"
  | "commit_external"
  | "destructive_or_sensitive"
  | "forbidden_money_movement";

const COMMIT_PATH_SUFFIXES = [
  "/approve",
  "/reject",
  "/commit",
  "/finalize",
  "/send",
  "/dispatch",
  "/book",
  "/cancel",
];

const FORBIDDEN_MONEY_SUFFIXES = [
  "/pay",
  "/charge",
  "/refund",
  "/payout",
  "/submit-payroll",
];

const COMMIT_PATH_PREFIXES = ["/api/billing/"];
const SENSITIVE_INTERNAL_PREFIXES = ["/api/finance/"];
const GATE_PATH_PATTERN = /\/chat\/proposals\/[^/]+\/(approve|deny)$/;

export function classifyRoute(
  pathname: string,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
): ActionClass {
  if (method === "GET") return "observe";
  if (GATE_PATH_PATTERN.test(pathname)) return "update_internal";
  if (method === "DELETE") return "destructive_or_sensitive";
  if (FORBIDDEN_MONEY_SUFFIXES.some((suffix) => pathname.endsWith(suffix))) {
    return "forbidden_money_movement";
  }
  if (COMMIT_PATH_SUFFIXES.some((suffix) => pathname.endsWith(suffix))) {
    return "commit_external";
  }
  if (COMMIT_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return "commit_external";
  }
  if (SENSITIVE_INTERNAL_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return "sensitive_internal";
  }
  return "update_internal";
}

export const __testing = { extractMethods };
