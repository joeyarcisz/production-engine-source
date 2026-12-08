# Contributing to Production Engine

Thank you for taking the time to help. Production Engine is a small, actively
developed product, so a short conversation before a large change saves work on
both sides.

## How this repository works

This repository is a published copy of the repository the hosted service at
production-engine.com is built from. Issues and pull requests are read and
answered here. An accepted pull request is applied to that repository and
reaches this one with the next sync, so it does not merge here directly. The
pull request stays open until then and remains the record of your
contribution.

## Before you start

- For a bug, open an issue with the steps to reproduce it, what you expected
  and what happened. The bug report form asks for each of these.
- For a new feature or a change to how something works, open an issue first
  and describe the production problem it solves: who on the crew or in the
  office runs into it, and when in the job. A pull request that arrives
  without one may be closed if it does not fit the product.
- For a security problem, do not open an issue. Follow [SECURITY.md](SECURITY.md).

## Making a change

1. Fork the repository and create a branch from `main`.
2. Get a working copy with `docker compose up -d postgres` and `npm run setup`,
   as the [README](README.md#for-development) describes. You get a Demo Studio
   workspace with four example jobs to test against.
3. Keep the change focused on one problem. Add or update tests that prove it.
4. Run `npm run check` and `npm test` before you open the pull request. A few
   concurrency tests fail on purpose without a real Postgres; the README
   explains them.
5. In the pull request, say what changed, why, and how you checked it.

Pull requests from forks run the same CI checks as any other branch. A
maintainer approves the workflow run before it starts.

## What the checks enforce

`npm run check` runs lint, the type checker and a set of guard scripts in
`scripts/`. The ones contributors meet most often:

| Guard | What it stops |
| --- | --- |
| `check:tenancy` | A query that could read or write another company's data: an unscoped unique lookup, the unscoped Prisma client outside its allowlist, or raw SQL without a tenant predicate |
| `check:sections` | A page or route on a URL that the section permission map does not classify |
| `check:de-glm` | Branding and defaults from the app this one started from, and dash punctuation in product copy and prose |
| `check:send-honesty` | Copy that reports a document as sent when the server says nothing went out |
| `check:fetch-methods` | A `fetch()` whose method the target route does not export |
| `review:money` | Client-facing estimate figures that disagree, and a currency formatter that skips the cents-to-dollars step |

## Words you will see in the code

| Word | Meaning |
| --- | --- |
| Workspace, tenant | One company's account. Every tenant-owned row carries its `tenantId`. |
| Book, Production Book | A job's binder: the project page with a tab for every department. |
| GLM | The production company this codebase started in. Comments, tests and guard names still use it. |
| Donor, parity, clone notes | Production Engine began as a copy of that company's internal admin app. Parity tests and the ledgers in `docs/build-package-v2` record what was carried over and what was rewritten. |
| Doctrine, NDT | The design and UX rules in `docs/doctrine`, which comments cite by number. |
| JEV | An optional meaning-based search service. See the README. |
| Example rows | The built-in example jobs. Their ids start with `pe-example-`, and money totals leave them out. |

## Writing style

Product copy and documentation use plain, direct sentences and production
vocabulary. Do not use the em dash character (U+2014) or a double hyphen as
punctuation; the repository guard scripts reject both in product files.

## License of contributions

By submitting a contribution, you agree that it is licensed under the same
terms as the project, the [Functional Source License, Version 1.1, ALv2 Future
License](LICENSE.md), and that you have the right to submit it.
