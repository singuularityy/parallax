import { createHmac } from "node:crypto";
import type { LookupAddress } from "node:dns";
import { lookup as dnsLookup } from "node:dns/promises";
import {
  CARD_ERROR_CODES,
  isBlockedHostname,
  isDocumentationAddress,
  isValidSaEndpoint,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import { Agent } from "undici";

export type SaExecuteAction = "map" | "browser_release" | "browser_handoff" | "browser_approval";

type SaExecutionRequest = {
  endpoint: string;
  sessionId: string;
  cardId: string;
  cardVersion: number;
  action: SaExecuteAction;
  idempotencyKey: string;
  payload: Record<string, unknown>;
};

export type SaIsolation = {
  /** Normalized public HTTPS origin, or null when isolation is not configured. */
  endpoint: string | null;
  execute(request: SaExecutionRequest): Promise<void>;
};

type ResolveAddresses = (hostname: string) => Promise<LookupAddress[]>;

const resolveAddresses: ResolveAddresses = (hostname) =>
  dnsLookup(hostname, { all: true, verbatim: true });

export async function resolvePublicSaAddresses(
  hostname: string,
  resolve: ResolveAddresses = resolveAddresses,
): Promise<LookupAddress[]> {
  const addresses = await resolve(hostname);
  if (
    !addresses.length ||
    addresses.some(({ address }) => isBlockedHostname(address) || isDocumentationAddress(address))
  ) {
    throw new Error("SA endpoint DNS must resolve only to public addresses");
  }
  return addresses;
}

const saFetch: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input.toString());
  const dispatcher = new Agent({
    connect: {
      lookup(hostname, options, callback) {
        const fail = (cause?: unknown) => {
          const error = Object.assign(new Error("SA endpoint DNS is not public or unavailable"), {
            cause,
            code: "EACCES",
          });
          if (options.all) callback(error, []);
          else callback(error, "", 0);
        };
        if (hostname !== url.hostname) {
          fail();
          return;
        }
        void resolvePublicSaAddresses(hostname).then(
          (addresses) => {
            const matching = options.family
              ? addresses.filter(({ family }) => family === options.family)
              : addresses;
            if (!matching.length) {
              fail();
              return;
            }
            if (options.all) callback(null, matching);
            else {
              const address = matching[0];
              if (!address) {
                fail();
                return;
              }
              callback(null, address.address, address.family);
            }
          },
          (error: unknown) => fail(error),
        );
      },
    },
  });
  try {
    const request = { ...init, dispatcher, redirect: "error" as const };
    const response = await fetch(input, request);
    await response.body?.cancel();
    return response;
  } finally {
    await dispatcher.close();
  }
};

/**
 * Client for the isolated `sa` browser endpoint. The endpoint is validated once at startup and
 * again for every request. DNS answers are validated and pinned to the connection; loopback,
 * private and absent endpoints are always refused. There is deliberately no fallback to the host
 * application or localhost.
 */
export function createSaIsolation(options: {
  endpoint?: string | null;
  fetch?: typeof fetch;
  secret: string;
}): SaIsolation {
  const endpoint = isValidSaEndpoint(options.endpoint);
  const transport = options.fetch ?? saFetch;
  const secret = options.secret;
  return {
    endpoint,
    async execute(request) {
      const base = isValidSaEndpoint(request.endpoint);
      if (!endpoint || !base || base !== endpoint || !secret) {
        throw new ClientError(
          "FORBIDDEN",
          "The isolated sa endpoint is not available",
          CARD_ERROR_CODES.capabilityDenied,
        );
      }
      const url = new URL("/v1/sa/execute", base);
      // Defense in depth: the resolved request URL must stay on the validated public origin.
      if (url.origin !== endpoint || url.protocol !== "https:") {
        throw new ClientError(
          "FORBIDDEN",
          "The isolated sa endpoint is not available",
          CARD_ERROR_CODES.capabilityDenied,
        );
      }
      const token = createHmac("sha256", secret)
        .update(`sa-session:${request.sessionId}`)
        .digest("base64url");
      let response: Response;
      try {
        response = await transport(url.href, {
          method: "POST",
          redirect: "error",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            sessionId: request.sessionId,
            cardId: request.cardId,
            cardVersion: request.cardVersion,
            action: request.action,
            idempotencyKey: request.idempotencyKey,
            payload: request.payload,
          }),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (error) {
        throw new ClientError(
          "SERVICE_UNAVAILABLE",
          "The isolated sa endpoint could not be reached",
          CARD_ERROR_CODES.saUnavailable,
          { cause: error },
        );
      }
      if (!response.ok) {
        throw new ClientError(
          "SERVICE_UNAVAILABLE",
          "The isolated sa endpoint refused the action",
          CARD_ERROR_CODES.saUnavailable,
        );
      }
    },
  };
}
