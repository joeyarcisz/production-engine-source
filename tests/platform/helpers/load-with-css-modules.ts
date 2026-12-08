/**
 * Loads a component that styles itself with a CSS module, so a node:test file
 * can server render it.
 *
 * `node --import tsx` cannot load a `.module.css` file, so the import fails
 * before the component's first line runs. This transpiles the component to
 * CommonJS and answers every `.module.css` import with a proxy that returns the
 * class name it is asked for: `site.lead` renders as `class="lead"`. Nothing
 * else is replaced. A local `.tsx` import goes through this same loader,
 * because it may style itself the same way, and every other import is the real
 * module. It is the seam tests/platform/treatment-agent-workspace.test.ts uses.
 */
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import ts from "typescript";

const root = process.cwd();
const runtimeRequire = createRequire(import.meta.url);
const loaded = new Map<string, Record<string, unknown>>();
const cssModule = { __esModule: true, default: new Proxy({}, { get: (_target, key) => String(key) }) };

export function loadWithCssModules<T>(relativePath: string): T {
  return load(path.resolve(root, relativePath)) as T;
}

function load(file: string): Record<string, unknown> {
  const cached = loaded.get(file);
  if (cached) return cached;
  const exports: Record<string, unknown> = {};
  loaded.set(file, exports);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const scopedRequire = (id: string): unknown => {
    if (id.endsWith(".module.css")) return cssModule;
    const local = id.startsWith(".") ? path.resolve(path.dirname(file), id)
      : id.startsWith("@/") ? path.resolve(root, id.slice(2))
      : null;
    if (local && existsSync(`${local}.tsx`)) return load(`${local}.tsx`);
    return runtimeRequire(local ?? id);
  };
  new Function("require", "exports", outputText)(scopedRequire, exports);
  return exports;
}
