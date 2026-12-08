-- AlterTable
-- Authored FAQ pairs for a blog post. faqCount already existed and nothing
-- could ever set it, because nothing could author a post at all: the donor
-- writes posts as markdown files in content/blog and PE moved them to a table
-- for multi-tenancy without replacing the front door.
ALTER TABLE "BlogPost" ADD COLUMN     "faqJson" JSONB;
