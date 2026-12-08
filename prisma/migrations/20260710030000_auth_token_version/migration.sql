-- Session epoch for instant revocation: bumping tokenVersion invalidates every
-- existing session cookie for that AuthUser (signed into the token, re-checked
-- per request). Default 0 so existing sessions stay valid until first bump.
ALTER TABLE "AuthUser" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
