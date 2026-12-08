import { headers } from "next/headers";

function configuredProductHosts(env: NodeJS.ProcessEnv = process.env): Set<string> {
  return new Set(
    (env.PROD_CO_BID_HOSTS ?? "")
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean),
  );
}

function isLocal(host: string): boolean {
  const bare = host.replace(/:\d+$/, "");
  return bare === "localhost" || bare === "127.0.0.1" || bare === "[::1]";
}

export function resolveProductOrigin(
  host: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (!host) return null;
  const normalized = host.trim().toLowerCase();
  if (!normalized || !configuredProductHosts(env).has(normalized)) return null;
  return `${isLocal(normalized) ? "http" : "https"}://${normalized}`;
}

export async function currentProductOrigin(): Promise<string | null> {
  try {
    const headerStore = await headers();
    return resolveProductOrigin(
      headerStore.get("x-forwarded-host") ?? headerStore.get("host"),
    );
  } catch {
    return null;
  }
}

export function proposalUrl(rawToken: string, productOrigin: string): string {
  const origin = new URL(productOrigin);
  if (origin.protocol !== "https:" && origin.protocol !== "http:") {
    throw new TypeError("Proposal origin is invalid.");
  }
  return `${origin.origin}/proposal/${encodeURIComponent(rawToken)}`;
}
