/**
 * Independent acceptance gate over real ephemeral PostgreSQL persistence.
 * PGlite is one session: this proves rollback, stale-base checks, scoped
 * cloning and retry identity, not overlapping multi-connection row locks.
 * All rows and files are fictional; no provider or external database is used.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { CANONICAL_SLOTS, emptyContentFor } from "../../lib/treatment-slides";
import { withTenant } from "../../lib/tenant-context";
import { startDatabase } from "./helpers/ephemeral-db";

const copyFields = ["title", "clientName", "partnershipCredit", "directorName", "directorRole", "tagline", "content", "revisionNotes"] as const;

function slideContent(slide: Record<string, unknown>) {
  const content = { ...slide };
  for (const field of ["id", "tenantId", "treatmentId", "createdAt", "updatedAt"]) delete content[field];
  return content;
}

function fileContent(file: Record<string, unknown>) {
  return { fileName: file.fileName, fileUrl: file.fileUrl, fileType: file.fileType, fileSize: file.fileSize };
}

function hasStatus(expected: number) {
  return (error: unknown) => {
    assert.equal((error as { status?: number }).status, expected);
    return true;
  };
}

test("treatment versions preserve actual work and reject unsafe saves", { timeout: 120_000 }, async (t) => {
  // Force the same local PGlite pattern as the repo helper without adopting
  // an inherited TEST_DATABASE_URL that could point at external data.
  const inheritedTestDatabaseUrl = process.env.TEST_DATABASE_URL;
  delete process.env.TEST_DATABASE_URL;
  let db: Awaited<ReturnType<typeof startDatabase>>;
  try {
    db = await startDatabase();
  } finally {
    if (inheritedTestDatabaseUrl !== undefined) process.env.TEST_DATABASE_URL = inheritedTestDatabaseUrl;
  }
  assert.ok(db, "the independent acceptance gate requires an ephemeral database; absence is not a pass");
  assert.equal(db.kind, "pglite-socket");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  try {
    const { createTreatmentVersion, treatmentFingerprint } = await import("../../lib/treatment-versions");
    const suffix = randomUUID();
    const tenantA = await prismaUnsafe.tenant.create({ data: { slug: `treatment-check-a-${suffix}`, name: "Fictional Treatment A" } });
    const tenantB = await prismaUnsafe.tenant.create({ data: { slug: `treatment-check-b-${suffix}`, name: "Fictional Treatment B" } });
    const asA = <T>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenantA.id, writable: true }, fn);
    const asB = <T>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenantB.id, writable: true }, fn);
    const clientA = await asA(() => prisma.client.create({ data: { tenantId: tenantA.id, name: "Fictional Client A" } }));
    const clientB = await asB(() => prisma.client.create({ data: { tenantId: tenantB.id, name: "Fictional Client B" } }));

    async function seedBase(label: string, options: { tenantB?: boolean; legacyOnly?: boolean } = {}) {
      const tenant = options.tenantB ? tenantB : tenantA;
      const client = options.tenantB ? clientB : clientA;
      const scoped = options.tenantB ? asB : asA;
      const project = await scoped(() => prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, clientName: client.name, name: `Fictional ${label}` } }));
      const base = await scoped(() => prisma.treatment.create({
        data: {
          tenantId: tenant.id, projectId: project.id, version: 1, title: `Authored ${label}`, status: "SUBMITTED",
          content: "Original legacy treatment prose. Preserve this exact text.", revisionNotes: "Original client review note.",
          createdBy: "Fictional Original Author", clientName: client.name, partnershipCredit: "Fictional Partnership",
          directorName: "Fictional Director", directorRole: "Director", tagline: "Original approved line",
          viewToken: randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", ""), viewTokenExpiresAt: new Date("2030-09-09T12:00:00.000Z"),
          agentContext: { direction: "Original source direction", sources: [{ id: "brief-original", name: "Original brief.txt", text: "Fictional observational workshop film.", warnings: [] }], images: [], reviewNotes: ["Original private review note"], requestId: randomUUID() },
        },
      }));
      if (!options.legacyOnly) {
        await scoped(() => prisma.treatmentSlide.createMany({ data: CANONICAL_SLOTS.map((slot) => ({
          tenantId: tenant.id, treatmentId: base.id, slotKey: slot.slotKey, layoutType: slot.layoutType, sortOrder: slot.sortOrder,
          enabled: slot.slotKey !== "tests-2", kicker: `Original ${slot.slotKey}`, heading: `Authored ${slot.label}`, body: `Original body for ${slot.slotKey}.`,
          content: slot.slotKey === "vision" ? { items: ["Observe the people", "Follow the repair"], tagline: "Original creative intention" } : emptyContentFor(slot.layoutType),
          backgroundImageUrl: `https://legacy-assets.example.invalid/${label}/${slot.slotKey}.jpg`, backgroundCropPosition: "35% 50%", overlayDirection: "left",
        })) }));
      }
      await scoped(() => prisma.treatmentFile.create({ data: { tenantId: tenant.id, treatmentId: base.id, fileName: "Original authored treatment.pdf", fileUrl: "https://legacy-assets.example.invalid/original-treatment.pdf", fileType: "application/pdf", fileSize: 4321 } }));
      return { project, base: await readVersion(base.id, scoped) };
    }

    async function readVersion(id: string, scoped = asA) {
      return scoped(() => prisma.treatment.findFirstOrThrow({ where: { id }, include: { slides: { orderBy: { sortOrder: "asc" } }, files: { orderBy: { fileName: "asc" } } } }));
    }

    await t.test("clone copies metadata, actual slides, image framing and legacy attachments while retaining the submitted parent", async () => {
      const { project, base } = await seedBase("real-clone");
      const requestId = randomUUID();
      const saved = await asA(() => createTreatmentVersion({ projectId: project.id, createdBy: "Fictional New Author", requestId, baseTreatmentId: base.id, baseFingerprint: treatmentFingerprint(base) }));
      const cloned = await readVersion(saved.id);
      assert.notEqual(cloned.id, base.id);
      assert.equal(cloned.version, 2);
      assert.equal(cloned.status, "DRAFT");
      assert.equal(cloned.viewToken, null);
      assert.equal(cloned.viewTokenExpiresAt, null);
      assert.equal(cloned.createdBy, "Fictional New Author");
      for (const field of copyFields) assert.deepEqual(cloned[field], base[field], `${field} must copy exactly`);
      assert.deepEqual(cloned.slides.map(slideContent), base.slides.map(slideContent));
      assert.deepEqual(cloned.files.map(fileContent), base.files.map(fileContent));
      assert.deepEqual((cloned.agentContext as { sources: unknown }).sources, (base.agentContext as { sources: unknown }).sources);
      assert.equal((cloned.agentContext as { requestId: string }).requestId, requestId);
      assert.deepEqual(await readVersion(base.id), base, "cloning must not update the parent, its token, its status, its files, or its timestamps");
      assert.equal(saved.fingerprint, treatmentFingerprint(cloned));
    });

    await t.test("a legacy-only treatment stays intact and opens as a real cloned version", async () => {
      const { project, base } = await seedBase("legacy-only", { legacyOnly: true });
      const saved = await asA(() => createTreatmentVersion({ projectId: project.id, createdBy: "Fictional Producer", requestId: randomUUID(), baseTreatmentId: base.id, baseFingerprint: treatmentFingerprint(base) }));
      const cloned = await readVersion(saved.id);
      assert.equal(cloned.content, base.content);
      assert.deepEqual(cloned.files.map(fileContent), base.files.map(fileContent));
      assert.equal(cloned.slides.length, 0, "an actual legacy clone must not replace its document with a new empty eleven-page deck");
      assert.deepEqual(await readVersion(base.id), base);
    });

    await t.test("a selected-page revision ignores changes to unselected pages and metadata, and keeps its existing image", async () => {
      const { project, base } = await seedBase("selected-page");
      const requestId = randomUUID();
      const draft = {
        title: "Unrequested title replacement", clientName: "Unrequested client", partnershipCredit: null, directorName: null, directorRole: null, tagline: null,
        reviewNotes: ["Shortened the selected page only."], sourceIds: ["brief-original"],
        slides: base.slides.map((slide) => ({ slotKey: slide.slotKey, enabled: slide.enabled, kicker: "Unrequested kicker", heading: slide.slotKey === "vision" ? "Follow the repair" : "Unrequested heading", body: slide.slotKey === "vision" ? "Observe the repair and the people who carry it forward." : "Unrequested replacement body.", content: slide.slotKey === "vision" ? { items: ["Follow one repair.", "Let the team explain."] } : slide.content })),
      };
      const saved = await asA(() => createTreatmentVersion({ projectId: project.id, createdBy: "Fictional Producer", requestId, baseTreatmentId: base.id, baseFingerprint: treatmentFingerprint(base), slotKey: "vision", draft }));
      const revised = await readVersion(saved.id);
      for (const field of copyFields) assert.deepEqual(revised[field], base[field], `selected-page revision must preserve ${field}`);
      assert.deepEqual(revised.files.map(fileContent), base.files.map(fileContent));
      for (const original of base.slides) {
        const current = revised.slides.find((slide) => slide.slotKey === original.slotKey)!;
        assert.ok(current, `${original.slotKey} must still exist`);
        if (original.slotKey !== "vision") assert.deepEqual(slideContent(current), slideContent(original), `${original.slotKey} changed outside the selection`);
        else {
          assert.equal(current.layoutType, original.layoutType);
          assert.equal(current.heading, "Follow the repair");
          assert.deepEqual(current.content, { items: ["Follow one repair.", "Let the team explain."] });
          assert.equal(current.backgroundImageUrl, original.backgroundImageUrl);
          assert.equal(current.backgroundCropPosition, original.backgroundCropPosition);
          assert.equal(current.overlayDirection, original.overlayDirection);
        }
      }
      assert.deepEqual(await readVersion(base.id), base);
    });

    for (const proposal of [
      { label: "a different authorized image and framing", imageId: "authorized-alternative", backgroundCropPosition: "80% 20%", overlayDirection: "right" },
      { label: "explicit null image, crop and overlay fields", imageId: null, backgroundCropPosition: null, overlayDirection: null },
    ]) {
      await t.test(`selected-page text revision retains original visuals despite ${proposal.label}`, async () => {
        const { project, base } = await seedBase(`locked-visuals-${proposal.imageId ?? "null"}`);
        const requestId = randomUUID();
        const alternative = { id: "authorized-alternative", name: "Fictional alternative.png", key: `tenants/${tenantA.id}/treatment/${project.id}/${randomUUID()}.png` };
        const agentContext = {
          direction: "Original source direction",
          sources: [{ id: "brief-original", name: "Original brief.txt", text: "Fictional observational workshop film.", warnings: [] }],
          images: [alternative], reviewNotes: ["Original private review note"], requestId,
        };
        const draft = {
          title: "Unrequested title replacement", clientName: "Unrequested client", partnershipCredit: null, directorName: null, directorRole: null, tagline: null,
          reviewNotes: ["Shortened the selected page only."], sourceIds: ["brief-original"],
          slides: [{ slotKey: "vision", enabled: true, kicker: "Creative approach", heading: "One repair, clearly told", body: "Follow the people carrying one repair forward.", content: { items: ["Observe the handoff.", "Keep the explanation short."] }, imageId: proposal.imageId, backgroundCropPosition: proposal.backgroundCropPosition, overlayDirection: proposal.overlayDirection }],
        };
        const saved = await asA(() => createTreatmentVersion({ projectId: project.id, createdBy: "Fictional Producer", requestId, baseTreatmentId: base.id, baseFingerprint: treatmentFingerprint(base), slotKey: "vision", draft, agentContext }));
        const revised = await readVersion(saved.id);
        const original = base.slides.find((slide) => slide.slotKey === "vision")!;
        const selected = revised.slides.find((slide) => slide.slotKey === "vision");
        assert.ok(selected, "the selected page must still exist");
        assert.equal(selected.heading, "One repair, clearly told");
        assert.equal(selected.body, "Follow the people carrying one repair forward.");
        assert.deepEqual(selected.content, { items: ["Observe the handoff.", "Keep the explanation short."] });
        assert.equal(selected.layoutType, original.layoutType);
        assert.deepEqual(
          { image: selected.backgroundImageUrl, crop: selected.backgroundCropPosition, overlay: selected.overlayDirection },
          { image: original.backgroundImageUrl, crop: original.backgroundCropPosition, overlay: original.overlayDirection },
          "selected-page model output has no authority to replace or clear the producer's image, framing or shading",
        );
        for (const field of copyFields) assert.deepEqual(revised[field], base[field], `selected-page revision must preserve ${field}`);
        assert.deepEqual(revised.files.map(fileContent), base.files.map(fileContent));
        assert.deepEqual(revised.slides.filter((slide) => slide.slotKey !== "vision").map(slideContent), base.slides.filter((slide) => slide.slotKey !== "vision").map(slideContent));
        assert.deepEqual(await readVersion(base.id), base, "the submitted source version and all its fields remain untouched");
      });
    }

    await t.test("fingerprints cover child edits and legacy fields even when the parent timestamp does not change", async () => {
      const { base } = await seedBase("fingerprint");
      const fingerprint = treatmentFingerprint(base);
      assert.equal(fingerprint, treatmentFingerprint(structuredClone(base)));
      assert.equal(fingerprint, treatmentFingerprint({ ...base, fingerprint: "display-only" }));
      const changes = [
        { ...base, title: "Changed title" },
        { ...base, content: "Changed legacy body" },
        { ...base, files: base.files.map((file) => ({ ...file, fileSize: file.fileSize + 1 })) },
        { ...base, slides: base.slides.map((slide, index) => index === 0 ? { ...slide, content: { titleTop: "Changed copy" } } : slide) },
        { ...base, slides: base.slides.map((slide, index) => index === 0 ? { ...slide, backgroundImageUrl: "https://legacy-assets.example.invalid/changed.jpg" } : slide) },
        { ...base, slides: base.slides.map((slide, index) => index === 0 ? { ...slide, sortOrder: 99 } : slide) },
        { ...base, slides: base.slides.map((slide, index) => index === 0 ? { ...slide, enabled: !slide.enabled } : slide) },
        { ...base, slides: base.slides.map((slide, index) => index === 0 ? { ...slide, updatedAt: new Date(slide.updatedAt.getTime() + 1000) } : slide) },
      ];
      for (const changed of changes) assert.notEqual(treatmentFingerprint(changed), fingerprint);
    });

    await t.test("a stale fingerprint returns a recoverable conflict and leaves no partial version", async () => {
      const { project, base } = await seedBase("stale");
      const fingerprint = treatmentFingerprint(base);
      await asA(() => prisma.treatmentSlide.update({ where: { id: base.slides[0].id }, data: { heading: "Another producer saved this" } }));
      const changed = await readVersion(base.id);
      assert.equal(changed.updatedAt.getTime(), base.updatedAt.getTime(), "the fixture changes only a child row");
      await assert.rejects(() => asA(() => createTreatmentVersion({ projectId: project.id, createdBy: "Fictional Producer", requestId: randomUUID(), baseTreatmentId: base.id, baseFingerprint: fingerprint })), hasStatus(409));
      assert.equal(await asA(() => prisma.treatment.count({ where: { projectId: project.id } })), 1);
      assert.deepEqual(await readVersion(base.id), changed);
    });

    await t.test("retrying a completed request returns the same saved version, including after the base changes", async () => {
      const { project, base } = await seedBase("retry");
      const input = { projectId: project.id, createdBy: "Fictional Producer", requestId: randomUUID(), baseTreatmentId: base.id, baseFingerprint: treatmentFingerprint(base) };
      const first = await asA(() => createTreatmentVersion(input));
      const frozenSaved = await readVersion(first.id);
      await asA(() => prisma.treatmentSlide.update({ where: { id: base.slides[0].id }, data: { body: "A later parent edit" } }));
      const second = await asA(() => createTreatmentVersion(input));
      assert.equal(second.id, first.id);
      assert.equal(second.version, first.version);
      assert.equal(await asA(() => prisma.treatment.count({ where: { projectId: project.id } })), 2);
      assert.deepEqual(await readVersion(first.id), frozenSaved);
    });

    await t.test("foreign-tenant and different-project bases are indistinguishable from missing records", async () => {
      const { project, base } = await seedBase("scope");
      const other = await seedBase("other-project");
      const input = { projectId: project.id, createdBy: "Fictional Producer", requestId: randomUUID(), baseTreatmentId: base.id, baseFingerprint: treatmentFingerprint(base) };
      await assert.rejects(() => asB(() => createTreatmentVersion(input)), hasStatus(404));
      await assert.rejects(() => asA(() => createTreatmentVersion({ ...input, projectId: other.project.id })), hasStatus(404));
      await assert.rejects(() => createTreatmentVersion(input));
      assert.deepEqual(await readVersion(base.id), base);
      assert.equal(await asA(() => prisma.treatment.count({ where: { projectId: project.id } })), 1);
      assert.equal(await asA(() => prisma.treatment.count({ where: { projectId: other.project.id } })), 1);
      assert.equal(await asB(() => prisma.treatment.count()), 0);
    });

    await t.test("request identity is scoped to its project and tenant", async () => {
      const a = await seedBase("request-a");
      const otherA = await seedBase("request-other-a");
      const b = await seedBase("request-b", { tenantB: true });
      const requestId = randomUUID();
      const save = (item: typeof a) => createTreatmentVersion({ projectId: item.project.id, createdBy: "Fictional Producer", requestId, baseTreatmentId: item.base.id, baseFingerprint: treatmentFingerprint(item.base) });
      const savedA = await asA(() => save(a));
      const savedOtherA = await asA(() => save(otherA));
      const savedB = await asB(() => save(b));
      assert.equal(new Set([savedA.id, savedOtherA.id, savedB.id]).size, 3);
      assert.equal((await readVersion(savedB.id, asB)).tenantId, tenantB.id);
      assert.equal(await asA(() => prisma.treatment.findFirst({ where: { id: savedB.id } })), null);
    });

    await t.test("a database failure during slide copying rolls back the new treatment and attached files", async () => {
      const { project, base } = await seedBase("atomic");
      const victim = base.slides.find((slide) => slide.slotKey === "vision")!;
      await asA(() => prisma.treatmentSlide.update({ where: { id: victim.id }, data: { heading: "CHECKER_FORCE_ATOMIC_FAILURE" } }));
      const original = await readVersion(base.id);
      // NOT VALID preserves the authored source row while rejecting a new
      // copied slide after the helper has started writing its new version.
      await prismaUnsafe.$executeRawUnsafe('ALTER TABLE "TreatmentSlide" ADD CONSTRAINT "checker_treatment_atomic_failure" CHECK ("heading" IS DISTINCT FROM \'CHECKER_FORCE_ATOMIC_FAILURE\') NOT VALID');
      try {
        await assert.rejects(() => asA(() => createTreatmentVersion({ projectId: project.id, createdBy: "Fictional Producer", requestId: randomUUID(), baseTreatmentId: base.id, baseFingerprint: treatmentFingerprint(original) })));
        assert.equal(await asA(() => prisma.treatment.count({ where: { projectId: project.id } })), 1);
        assert.equal(await asA(() => prisma.treatmentFile.count({ where: { treatment: { projectId: project.id } } })), 1);
        assert.deepEqual(await readVersion(base.id), original);
      } finally {
        await prismaUnsafe.$executeRawUnsafe('ALTER TABLE "TreatmentSlide" DROP CONSTRAINT "checker_treatment_atomic_failure"');
      }
    });

    assert.equal(await prismaUnsafe.portalNotification.count(), 0, "version creation must not notify clients");
  } finally {
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
