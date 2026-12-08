const LOCAL_LLM_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function isAllowedOpenAiCompatibleBaseUrl(baseURL: string): boolean {
  try {
    const url = new URL(baseURL);
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && LOCAL_LLM_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

export function joinOpenAiCompatibleUrl(baseURL: string): string {
  return `${baseURL.replace(/\/+$/, "")}/chat/completions`;
}

export function normalizePageAgentRequestBody(
  body: Record<string, unknown>,
  model: string,
): Record<string, unknown> {
  const upstreamBody: Record<string, unknown> = {
    ...body,
    model,
    stream: false,
  };

  if (upstreamBody.verbosity === "low") {
    upstreamBody.verbosity = "medium";
  }

  return upstreamBody;
}

type PageAgentProxyInput = {
  body: Record<string, unknown>;
  model: string;
  baseURL: string;
  apiKey: string;
  fetcher?: typeof fetch;
};

export async function proxyPageAgentRequest({
  body,
  model,
  baseURL,
  apiKey,
  fetcher = fetch,
}: PageAgentProxyInput): Promise<Response> {
  const upstream = await fetcher(joinOpenAiCompatibleUrl(baseURL), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(normalizePageAgentRequestBody(body, model)),
    cache: "no-store",
    redirect: "error",
  });

  const responseBody = await upstream.arrayBuffer();
  const contentType = upstream.headers.get("content-type") ?? "application/json";

  return new Response(responseBody, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: {
      "content-type": contentType,
      "cache-control": "no-store",
    },
  });
}
