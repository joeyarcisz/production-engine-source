/**
 * Donor-path alias. GLM Admin files this sweep under /api/traffic/cron, and
 * docs/parity/tenant-ready-saas-manifest.json records that path, so the URL
 * keeps resolving. The scheduled route, and the one every cron gate reads, is
 * /api/cron/rights-lookahead: vercel.json crons paths must sit under that
 * prefix (tests/platform/cron-schedule.test.ts).
 */
export { GET } from "@/app/api/cron/rights-lookahead/route";
