import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const eslintConfig = [
  {
    // Agent worktrees, build output, and local media live inside the repo
    // directory. Without these, flat-config eslint walks tens of GB of nested
    // repo clones and `npm run lint` never finishes.
    ignores: [
      ".claude/**",
      ".codex/**",
      "**/.next/**",
      /*
       * `vercel build` writes minified bundles and launcher shims here. They are
       * gitignored, so CI never sees them and CI stays green, but lint walks the
       * working tree rather than the index: one local `vercel build` and
       * `npm run check` exits 1 forever with 19 errors about `require()` and
       * `this` aliasing at column 102723 of a generated chunk.
       *
       * The `output/**` line below does NOT cover this. It is relative, so it
       * matches ./output, not .vercel/output.
       */
      ".vercel/**",
      "output/**",
      "test-results/**",
      "videos/**",
      "video-launch-elements/**",
      "scratchpad-envs/**",
      "bench-results/**",
      // A worktree parked at the repo root rather than under .claude/. Seven
      // accumulated here, ~10 GB, hidden from review by the gitignore rule for
      // this prefix while both tools kept reading them.
      //
      // They were moved out on 2026-08-17, which fixed it once. This line fixes
      // it for the next one, because nothing stops another being created here
      // tomorrow. tsconfig.json excludes the same prefix.
      //
      // Line comments, not a block: the gitignore rule this describes ends in
      // a star and a slash, which closes a block comment early and leaves the
      // config a syntax error that eslint reports as "Oops! Something went
      // wrong!" with no mention of this file.
      "production-engine-*/**",
      // Scraped competitor sites kept as research: ~1 GB of minified Framer
      // bundles, none of them .ts, so tsc never saw them. eslint did. It read
      // all 87 and then died formatting the result, RangeError: Invalid string
      // length out of its own text-table, which reads as a broken lint install
      // rather than as too much input.
      "Production Engine/**",
    ],
  },
  ...nextVitals,
  ...nextTypescript,
];

export default eslintConfig;
