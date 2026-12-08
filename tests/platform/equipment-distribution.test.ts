import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
test("equipment delivery uses tenant mail configuration and a generated PDF", () => {
  const source = readFileSync(
    "app/api/production/projects/[id]/equipment/send/route.ts",
    "utf8",
  );
  assert.match(source, /assertProjectTenant/);
  assert.match(source, /RESEND_API_KEY/);
  assert.match(source, /resendSenderEmail/);
  assert.match(source, /generateEquipmentPDF/);
  assert.match(source, /sendEmail\(/);
  assert.doesNotMatch(source, /dryRun: true/);
});
test("equipment PDF uses tenant branding", () => {
  const route = readFileSync(
    "app/api/production/projects/[id]/equipment/pdf/route.ts",
    "utf8",
  );
  const generator = readFileSync("lib/equipment-pdf.ts", "utf8");
  assert.match(route, /generateEquipmentPDF/);
  assert.match(generator, /tenantConfig\.findFirst/);
  assert.match(generator, /companyName/);
});
