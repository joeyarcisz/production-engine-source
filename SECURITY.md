# Security Policy

## Reporting a Vulnerability

If you believe you have found a security vulnerability in Production Engine, please report it by emailing intake@production-engine.com, the same address published on [production-engine.com/security](https://production-engine.com/security), or through [GitHub's private vulnerability reporting](https://github.com/joeyarcisz/production-engine-source/security/advisories/new) for this repository. Include a description of the issue, the steps to reproduce it, and its potential impact. Do not open a public GitHub issue for a security report.

We will acknowledge your report and work with you on next steps. Please give us a reasonable amount of time to investigate and address the issue before any public disclosure.

## Supported Versions

Only the production deployment is supported. Production Engine is a single continuously deployed application, not a versioned library, so there is no older release branch that receives security fixes. A reported issue is fixed against the code currently running in production.

## Incident Response Process

1. **Triage (within 24 hours).** Confirm the report, assess scope and severity, and identify which workspaces or systems are affected.
2. **Contain.** Revoke affected sessions through the session registry, and rotate any exposed secrets or credentials.
3. **Notify (within 72 hours when third-party data is involved).** Notify affected workspaces of the incident. If the incident involves data held by a connected API provider, such as Intuit QuickBooks, notify that provider as well.
4. **Post-incident review.** Once the incident is contained, document what happened, what fixed it, and what changes (code, process, or monitoring) will prevent a recurrence.

This process applies to production. It does not cover local development environments.
