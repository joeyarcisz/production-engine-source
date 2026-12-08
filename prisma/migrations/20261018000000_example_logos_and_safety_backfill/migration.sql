-- The example projects in workspaces that already exist get the fixes the
-- seed now writes for new ones.
--
-- lib/example-project-seed.ts and lib/example-calendar-seed.ts now give each
-- of the three example projects a fictional client logo, write the Northstar
-- safety plan's emergency contacts in the { name, role, phone } shape the
-- Safety tab reads, and give the Northstar treatment's three slides real
-- content. Those are source changes, so they only reach a workspace seeded
-- after this merges. This carries the three of them to the rest.
--
-- Data only. No schema change, no new column, nothing dropped.
--
-- Two guards on every statement, as in 20260904000000_example_copy_em_dash_backfill:
--
--   1. `id LIKE 'pe-example-%'` plus the seed key suffix. A row a producer
--      created cannot carry the prefix.
--   2. The old value has to still be what the seed first wrote (a NULL logo,
--      the old contact shape, an empty `{}` slide). If anybody changed it, the
--      guard fails and their value stands. That also makes this safe to re-run.

UPDATE "Project"
SET "clientLogoUrl" = '/example-project/logos/northstar-home-energy.svg'
WHERE "id" LIKE 'pe-example-%'
  AND "id" LIKE '%project-walkthrough'
  AND "clientLogoUrl" IS NULL;

UPDATE "Project"
SET "clientLogoUrl" = '/example-project/logos/harbor-and-pine-coffee.svg'
WHERE "id" LIKE 'pe-example-%'
  AND "id" LIKE '%project-harbor-pine'
  AND "clientLogoUrl" IS NULL;

UPDATE "Project"
SET "clientLogoUrl" = '/example-project/logos/ridgeline-outdoor.svg'
WHERE "id" LIKE 'pe-example-%'
  AND "id" LIKE '%project-ridgeline'
  AND "clientLogoUrl" IS NULL;

UPDATE "SafetyPlan"
SET "emergencyContacts" = '[
  {"name": "Morgan Ellis", "role": "Producer", "phone": "+1 214 555 0100"},
  {"name": "Jordan Lee", "role": "Gaffer / set electrical lead", "phone": "+1 214 555 0107"},
  {"name": "Casey Park", "role": "Location contact, North Loop Workshop", "phone": "+1 214 555 0131"},
  {"name": "Example Regional Medical Center", "role": "Nearest emergency room (8 minutes)", "phone": "+1 214 555 0199"}
]'::jsonb
WHERE "id" LIKE 'pe-example-%'
  AND "id" LIKE '%safety-plan'
  AND "emergencyContacts"::jsonb = '[{"label": "Producer", "name": "Morgan Ellis", "phone": "+1 214 555 0100"}]'::jsonb;

UPDATE "TreatmentSlide"
SET "content" = '{
  "titleTop": "Northstar",
  "titleAccent": "Human Energy",
  "titleBottom": "Launch film, 60 seconds",
  "primaryTagline": "Energy confidence, made human.",
  "secondaryTagline": "Directed by Taylor Grant (Example) for Field Notes Creative (Example)"
}'::jsonb
WHERE "id" LIKE 'pe-example-%'
  AND "id" LIKE '%treatment-cover'
  AND "content"::jsonb = '{}'::jsonb;

UPDATE "TreatmentSlide"
SET "content" = '{"columns": [
  {"title": "Natural contrast", "text": "East-window daylight does the work. Negative fill shapes faces; practicals stay warm and visible."},
  {"title": "Deliberate movement", "text": "Short pushes and tracking moves that follow a hand or a decision. Nothing orbits for its own sake."},
  {"title": "Credible detail", "text": "Macro on the real connection and indicator. The product is shown doing its job, never floating."}
]}'::jsonb
WHERE "id" LIKE 'pe-example-%'
  AND "id" LIKE '%treatment-vision'
  AND "content"::jsonb = '{}'::jsonb;

UPDATE "TreatmentSlide"
SET "content" = '{"closingHeading": "Controlled, clear,", "closingHeadingLine2": "and human."}'::jsonb
WHERE "id" LIKE 'pe-example-%'
  AND "id" LIKE '%treatment-closing'
  AND "content"::jsonb = '{}'::jsonb;

-- The Files tab validates every row it loads and throws the whole list away
-- as a failed request when one row names an uploader other than `producer` or
-- `client`. The walkthrough's four files were written as `example-seed`, so
-- that tab has read "failed request" on every Northstar example.
UPDATE "ProjectFile"
SET "uploadedBy" = 'producer'
WHERE "id" LIKE 'pe-example-%'
  AND "uploadedBy" = 'example-seed';
