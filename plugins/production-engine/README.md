# Production Engine plugin for Claude Code

Connects Claude Code to a Production Engine workspace through its read-only MCP server at `https://production-engine.com/api/mcp`, and adds a skill that teaches Claude which tool answers which production question.

## Install

```
/plugin marketplace add joeyarcisz/production-engine
/plugin install production-engine@production-engine
```

The first time Claude uses it, run `/mcp`, choose production-engine and sign in. A browser opens on Production Engine: sign in, check the workspace, and click Allow. There is no token to copy. You must be a workspace owner or admin.

The repository is private, so the marketplace only resolves for accounts with read access to it.

## The Claude app

The Claude desktop and web apps do not need this plugin. In Production Engine, open Company Settings > Integrations and follow Connect Claude.

## What it can do

Read projects, budgets, actuals, purchase orders, vendor bills, client invoices, vendors, contacts, the connected bank feed and Saturation imports. It cannot write. Make changes in the app. Disconnect it any time under Company Settings > Integrations.
