CREATE TABLE "BlogPost" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "excerpt" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "draft" BOOLEAN NOT NULL DEFAULT true,
  "contentHtml" TEXT NOT NULL,
  "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "interactive" TEXT,
  "interactiveHeading" TEXT,
  "interactiveDescription" TEXT,
  "socialImage" TEXT,
  "faqCount" INTEGER NOT NULL DEFAULT 0,
  "internalLinkCount" INTEGER NOT NULL DEFAULT 0,
  "distributionLinkedIn" TEXT,
  "distributionTwitter" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "distributionInstagram" TEXT,
  "publishedViaOverride" BOOLEAN NOT NULL DEFAULT false,
  "publishedAt" TIMESTAMP(3),
  "deletedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BlogPost_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BlogPost_tenantId_slug_key" ON "BlogPost"("tenantId", "slug");
CREATE INDEX "BlogPost_tenantId_draft_date_idx" ON "BlogPost"("tenantId", "draft", "date");
CREATE INDEX "BlogPost_tenantId_deletedAt_idx" ON "BlogPost"("tenantId", "deletedAt");
