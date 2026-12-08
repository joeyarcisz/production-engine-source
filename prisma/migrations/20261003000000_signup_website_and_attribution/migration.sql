-- AlterTable
ALTER TABLE "TenantConfig" ADD COLUMN "websiteUrl" TEXT,
ADD COLUMN "heardAboutUs" TEXT;

-- AlterTable
ALTER TABLE "SignupRequest" ADD COLUMN "companyWebsite" TEXT,
ADD COLUMN "heardAboutUs" TEXT;
