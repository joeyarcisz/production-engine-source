-- ChatGPT's plugin package names one fixed public client instead of
-- registering itself (lib/oauth/server.ts CHATGPT_CLIENT_ID). Data only.
INSERT INTO "OAuthClient" ("id", "clientName", "redirectUris")
VALUES ('production-engine-chatgpt', 'ChatGPT', ARRAY['https://chatgpt.com/connector_platform_oauth_redirect'])
ON CONFLICT ("id") DO NOTHING;
