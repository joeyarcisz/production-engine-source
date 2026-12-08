/**
 * The HTTPS POST behind every webhook send, pinned to a public address.
 *
 * lib/webhook-url.ts refuses private hosts written as literals when an
 * endpoint is saved, but a name is only an address at connect time: a public
 * name can resolve to 10.0.0.5 today, or be switched to it after the save.
 * So the send resolves the name itself and connects only to an address it has
 * checked. The lookup below is handed to the socket, which means the address
 * checked is the address connected to; there is no second resolution to race.
 *
 * Redirects are never followed, so a receiver cannot bounce the request
 * somewhere private either.
 */
import dns from "node:dns";
import https from "node:https";
import type { LookupAddress, LookupOptions } from "node:dns";
import { isPrivateAddress } from "@/lib/webhook-url";

/** The error code a refused resolution carries, so the send can name it. */
export const PRIVATE_ADDRESS_CODE = "EWEBHOOKPRIVATE";

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/**
 * A `lookup` for net/tls that answers only when every address the name
 * resolves to is public. One private answer refuses the lot: a name that
 * mixes them is a rebinding setup, not a misconfiguration.
 */
export function publicOnlyLookup(resolve: typeof dns.lookup = dns.lookup) {
  return (hostname: string, options: LookupOptions, callback: LookupCallback) => {
    resolve(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, "");
      const list = addresses as unknown as LookupAddress[];
      if (list.length === 0 || list.some((entry) => isPrivateAddress(entry.address))) {
        const refused: NodeJS.ErrnoException = new Error(`${hostname} resolves to an address that is not public`);
        refused.code = PRIVATE_ADDRESS_CODE;
        return callback(refused, "");
      }
      if (options.all) return callback(null, list);
      callback(null, list[0].address, list[0].family);
    });
  };
}

/**
 * POSTs `body` and resolves with the status code. Rejects on a network error,
 * a refused address (code PRIVATE_ADDRESS_CODE) or the timeout (name
 * TimeoutError). The response body is read and discarded.
 */
export function postPinned(url: string, headers: Record<string, string>, body: string, timeoutMs: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = https.request(url, {
      method: "POST",
      headers: { ...headers, "content-length": String(Buffer.byteLength(body)) },
      lookup: publicOnlyLookup() as unknown as https.RequestOptions["lookup"],
    });
    // One deadline for the whole exchange, as AbortSignal.timeout gave fetch.
    const timer = setTimeout(() => {
      const timedOut = new Error("The receiver did not answer in time");
      timedOut.name = "TimeoutError";
      request.destroy(timedOut);
    }, timeoutMs);
    const fail = (error: Error) => {
      clearTimeout(timer);
      reject(error);
    };
    request.on("response", (response) => {
      response.on("error", fail);
      response.on("end", () => {
        clearTimeout(timer);
        resolve(response.statusCode ?? 0);
      });
      response.resume();
    });
    request.on("error", fail);
    request.end(body);
  });
}

/**
 * The POST every send uses. A property, not a bare import, so a suite can
 * stand in for the network (the way it used to replace globalThis.fetch)
 * without the pinning being bypassed anywhere else.
 */
export const webhookTransport: { post: typeof postPinned } = { post: postPinned };
