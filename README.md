<p align="center">
  <img src="docs/images/banner.png" alt="Production Engine. From the bid to the last invoice. A production book open in the app." width="100%">
</p>

<p align="center">
  <a href="https://production-engine.com">Website</a>
  &nbsp;·&nbsp;
  <a href="https://production-engine.com/estimator">Sample estimates</a>
  &nbsp;·&nbsp;
  <a href="https://production-engine.com/production-resources">Field guides</a>
  &nbsp;·&nbsp;
  <a href="https://production-engine.com/developers">API docs</a>
  &nbsp;·&nbsp;
  <a href="#run-it-on-your-machine">Run it locally</a>
</p>

<p align="center">
  <a href="https://github.com/joeyarcisz/production-engine-source/actions/workflows/ci.yml"><img src="https://github.com/joeyarcisz/production-engine-source/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/license-FSL--1.1--ALv2-1f1d1a" alt="License: FSL-1.1-ALv2"></a>
  <img src="https://img.shields.io/badge/Next.js-16-1f1d1a" alt="Next.js 16">
  <img src="https://img.shields.io/badge/Postgres-16%2B-1f1d1a" alt="Postgres 16 or later">
</p>

# Production Engine

Production Engine runs a commercial film or photo production from the first bid
to the last invoice. Bids, estimates, crew, call sheets, budgets, client review,
purchase orders and invoices live in one workspace per company, and they follow
the job the way a production does: win it, prep it, shoot it, wrap it, bill it.

This repository is the complete source of the hosted app at
[production-engine.com](https://production-engine.com). Read it, run it on your
machine in a few minutes, or host it yourself.

<p align="center">
  <img src="docs/images/demo.webp" alt="A 26-second walkthrough of the app: the bids pipeline, an estimate as the client sees it, a production book, a call sheet, a job's budget against actuals, money, and post deliveries with rights windows." width="100%">
</p>

The walkthrough and every screenshot below come from a fresh local copy of this
repository. The jobs, people and companies in them are the app's built-in
examples, and none of them are real.

## On a job

### Win the work

<table>
  <tr>
    <td width="50%"><img src="docs/images/estimates.png" alt="The estimates list: four accepted estimates, each with its number, title, client and total."></td>
    <td width="50%"><img src="docs/images/client-estimate.png" alt="An approved estimate as the client sees it: production crew, location and permits, and talent, each with a subtotal."></td>
  </tr>
</table>

- **One pipeline for every bid**, each with its total, its state and the one
  thing it needs next.
- **Estimates priced on your own rate card.** The client opens a clean estimate
  page and approves it, or replies with changes, right there. The approved
  estimate locks and becomes the job's budget.
- **An AI estimator** that reads a brief and returns three priced options, at
  your own rates or Dallas-Fort Worth market rates.

### Prep the job

<table>
  <tr>
    <td width="50%"><img src="docs/images/pre-pro.png" alt="Pre-production for one job: start paperwork, permits, certificates of insurance and holds, each with a count of what is still open."></td>
    <td width="50%"><img src="docs/images/crew.png" alt="The crew roster: names, roles, day rates and cities, filterable by metro, department and role."></td>
  </tr>
</table>

- **Holds, bookings, permits, certificates of insurance and start paperwork**
  for each job, with what is still open counted at the top.
- **A crew roster** with roles, day rates and home cities. Availability checks
  go out as links that crew answer from their phone, showing the role, dates,
  location, rate and kit fee.
- **W-9 requests and 1099 prep**, so the paperwork is done before the shoot,
  not in January.
- **A calendar** with pencils, first and second holds, confirmed days and
  releases, which your team can subscribe to.

### Shoot it

<p align="center">
  <img src="docs/images/call-sheet.png" alt="A call sheet: general crew call, sunrise, sunset, lunch and estimated wrap, key contacts, the weather and the nearest hospital." width="100%">
</p>

- **Call sheets** built from the job's schedule, crew and locations, with crew
  call, sunrise, sunset, lunch and estimated wrap, the weather, key contacts and
  the nearest hospital. Preview it, share a link or send it to crew.
- **Talent call sheets and shot lists**, each with its own share link.
- **A shoot day view** with daily production reports, hot costs, open issues
  and safety holds.

### Wrap and get paid

<table>
  <tr>
    <td width="50%"><img src="docs/images/budget.png" alt="A job's budget: contracted, forecast, margin, committed, actuals and cash."></td>
    <td width="50%"><img src="docs/images/money.png" alt="Money: crew pay status per job, with tabs for invoices, cash, getting paid, bills, crew pay and 1099 prep."></td>
  </tr>
</table>

- **Every job's budget in one line:** contracted, forecast, margin, committed,
  actuals and cash. The budget goes out and comes back in the AICP layout, as
  an Excel file or a Google Sheet.
- **Purchase orders, vendor quotes and vendor invoices** tracked against that
  budget, and client invoices for the deposit, progress billing and the final
  balance.
- **QuickBooks and a bank feed.** Money reads live figures from QuickBooks, and
  uncoded bank spend comes in with a suggested job.
- **Wrap** that shows billing readiness, what is still owed and what has not
  been invoiced, then closes the job and keeps it on file.

### Post and delivery

<p align="center">
  <img src="docs/images/post.png" alt="Post for one job: each cut with its runtime, ratio and language, every version with its review and QC status, and what has been delivered." width="100%">
</p>

- **Versions, QC passes and deliveries** for every cut, and where each one went.
- **Usage rights windows** with alerts 60, 30 and 7 days before they run out.
- **A client portal** with your branding, where clients see the job, make
  requests and review work.

### Ask your AI assistant

Connect Claude or ChatGPT to a workspace and ask what is over budget, who is
still missing paperwork or what tomorrow's shoot day looks like. The workspace's
MCP server answers with 26 tools over your own data. ChatGPT gets read-only
access; Claude can also start an estimate if you allow it when you connect. See
[production-engine.com/connect](https://production-engine.com/connect).

## Run it on your machine

### With Docker

Docker alone runs the whole app, with nothing else to install:

```bash
git clone https://github.com/joeyarcisz/production-engine-source.git
cd production-engine-source
docker compose up
```

The first build takes a few minutes. On its first start the app applies the
migrations, creates a **Demo Studio** workspace with four example jobs (one in
pre-production, one shooting, one in wrap and one closed) and prints the owner
login in the log. Sign in at http://localhost:3000/sign-in.

The login is printed once. To get a new password:

```bash
docker compose exec app npx tsx scripts/docker-start.ts --new-password
```

The app listens on port 3000 and Postgres on 5433, both only on your machine.
Set `PE_PORT` or `PE_DB_PORT` to use other ports. `docker compose down -v`
deletes the data.

Set `TRUST_PROXY_HEADERS=1` when the app runs behind a reverse proxy that sets `X-Real-IP` or `X-Forwarded-For`. Without it, rate limits count all visitors together.

### For development

You need Node.js 22 or later and Docker. Any Postgres 16 or later on your
machine works in place of Docker.

```bash
git clone https://github.com/joeyarcisz/production-engine-source.git
cd production-engine-source
npm ci
docker compose up -d postgres   # Postgres 16 on port 5433
npm run setup
npm run dev
```

`npm run setup` gets a fresh clone to a working workspace:

1. It writes `.env.local` with the local database URL and new secrets, unless
   you already have one.
2. It refuses to continue if any database URL points off your machine.
3. It applies the migrations and seeds the plan catalog.
4. It creates the same **Demo Studio** workspace, owner login and four example
   jobs.
5. It prints the email and password to sign in with at
   http://localhost:3000/sign-in.

Running it again is safe, and prints a new password. The rest of the settings
are optional and every one is described in [`.env.example`](.env.example):

| To turn on | Set |
| --- | --- |
| The AI estimator | `AI_GATEWAY_API_KEY` (Vercel AI Gateway) |
| Sign-up, invitation and notification email | `RESEND_API_KEY` |
| Paid plans and Checkout | The `STRIPE_*` settings |
| QuickBooks and the bank feed | The `QUICKBOOKS_*` and `PLAID_*` settings |

## How it is built

- **Next.js 16** (App Router), **React 19** and **TypeScript** in strict mode,
  with Tailwind CSS v4.
- **Postgres through Prisma**: 277 models and 150 migrations. The estimator's
  knowledge base uses pgvector when you load one.
- **One database, many companies.** Every tenant-owned query runs through a
  Prisma extension that scopes it to the signed-in workspace.
  `npm run check:tenancy` fails the build on the known ways around it: an
  unscoped unique lookup, the unscoped client outside its allowlist, a nullable
  tenant column, a global unique key on a tenant-owned table, or raw SQL
  without a tenant predicate.
- **Money in integer cents**, with guard scripts that check estimate totals
  and money formatting on every `npm run check`.
- **Native sign-in**: scrypt password hashes, signed session cookies and
  optional authenticator-app two-step sign-in. No third-party auth service.
- **A public REST API** under `/api/v1` with an OpenAPI document and webhooks,
  and an **MCP server** at `/api/mcp` with OAuth for Claude and ChatGPT.
- **Tests**: about 6,900 unit and integration tests, most of which start their
  own in-process Postgres, plus Playwright end-to-end tests.

### Where things are

| Path | What it is |
| --- | --- |
| `app/` | Routes: the public site, the `/app` workspace, the public API and the client-facing token pages |
| `components/` | Shared React components |
| `lib/` | Domain logic: money, scheduling, documents, billing, permissions |
| `prisma/` | Schema and migrations |
| `tests/` | Unit, integration and Playwright tests |
| `scripts/` | Setup, repository guards and maintenance scripts |
| `docs/` | Design rules and reference records; see [docs/README.md](docs/README.md) |
| `plugins/` | The Claude and ChatGPT plugin packages |

### Tests and checks

```bash
npm run check      # lint, typecheck and the repository guard scripts
npm test           # unit and integration tests
npm run test:e2e   # Playwright
```

Most tests start their own in-process database. A few concurrency tests need a
real multi-connection Postgres and fail on purpose without one; their error
names `TEST_CONCURRENCY_DATABASE_URL`. Point that variable at a local Postgres
to run them. Do not set `TEST_DATABASE_URL` for a full run: it makes every
suite share one database.

### Host it yourself

Production Engine runs wherever a Next.js app and Postgres run. The hosted
service uses Vercel and Neon. For your own deployment, set at least
`POSTGRES_PRISMA_URL`, `POSTGRES_URL_NON_POOLING`, `SESSION_SECRET`,
`MFA_ENCRYPTION_KEY` and `RESEND_API_KEY`. File uploads use Vercel Blob
(`BLOB_READ_WRITE_TOKEN`), and `.env.example` covers the rest. Then:

```bash
npm run db:migrate
npm run build
npm start
```

### Meaning-aware search

Search boxes and pickers can add meaning-based matches on top of literal
matches, using TypeSafe JEV, an optional third-party service. To enable it, set
`TYPESAFE_API_KEY` in the server environment and set
`PE_JEV_SEARCH_ENABLED=true` on the server. Requests carry the query and the
titles and descriptions of records the user can already see, with emails, phone
numbers, URLs, money amounts and credentials redacted. Leave the
flag off, or set it to `false`, to restore ordinary search.

## License

Production Engine is source-available under the
[Functional Source License, Version 1.1, ALv2 Future License](LICENSE.md)
(FSL-1.1-ALv2). It is not an OSI-approved open source license.

- You may read, run, change and self-host the code for any purpose except a
  Competing Use: offering it to others as a commercial product or service that
  substitutes for Production Engine.
- Two years after each version is published, that version is also available
  under the Apache License, Version 2.0.
- The license grants no right to the Production Engine name or marks.

The hosted service is $49 a month for your whole team, at
[production-engine.com](https://production-engine.com/pricing).

## Contributing and security

Bug reports, fixes and ideas are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md)
first, and follow the [code of conduct](CODE_OF_CONDUCT.md). Report security
problems privately as described in [SECURITY.md](SECURITY.md), not in a public
issue.
