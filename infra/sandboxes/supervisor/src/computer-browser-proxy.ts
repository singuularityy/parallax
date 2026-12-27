import { isIP } from "node:net";

/** The computer environment variable rakazo-browser reads for --proxy-pac-url. */
export const BROWSER_PROXY_PAC_ENV = "RAKAZO_BROWSER_PROXY_PAC_URL";
// Chromium takes the PAC script as one argument; a data: URL holds the whole script.
const MAX_BROWSER_PROXY_PAC_URL_LENGTH = 64 * 1024;
const BROWSER_PROXY_PAC_PROTOCOLS: Record<string, true> = {
  "http:": true,
  "https:": true,
  "data:": true,
};
const SAFE_PROXY_HOSTNAME =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
const SAFE_PROXY_IPV6 = /^[0-9a-f:]+$/;
const SAFE_PROXY_PORT = /^[1-9][0-9]{0,4}$/;

export function resolveSaBrowserProxyPacUrl(
  value = process.env.SA_BROWSER_PROXY_URL,
): string | undefined {
  const raw = (value ?? "").trim();
  if (!raw) return undefined;
  const fail = (reason: string) => new Error(`Unsupported SA_BROWSER_PROXY_URL: ${reason}`);
  let endpoint: URL;
  try {
    endpoint = new URL(raw);
  } catch {
    throw fail("expected an absolute http:// or https:// proxy URL");
  }
  if (endpoint.protocol !== "http:" && endpoint.protocol !== "https:")
    throw fail("expected an http:// or https:// proxy URL");
  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.pathname !== "/" ||
    endpoint.search ||
    endpoint.hash
  )
    throw fail("credentials, paths, queries, and fragments are not supported");
  const hostname = endpoint.hostname
    .replace(/^\[|\]$/g, "")
    .toLowerCase()
    .replace(/\.$/, "");
  const ipVersion = isIP(hostname);
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "host.docker.internal" ||
    hostname === "gateway.docker.internal" ||
    hostname === "0.0.0.0" ||
    hostname === "::" ||
    (ipVersion === 4 && hostname.startsWith("127.")) ||
    (ipVersion === 6 && (hostname === "::1" || hostname.startsWith("::ffff:")))
  )
    throw fail("loopback and Docker-host endpoints are not allowed");

  // Reconstruct the PAC authority from allowlisted components so no raw URL characters reach JS.
  const hostMatch =
    ipVersion === 0
      ? hostname.length <= 253
        ? SAFE_PROXY_HOSTNAME.exec(hostname)
        : null
      : ipVersion === 6
        ? SAFE_PROXY_IPV6.exec(hostname)
        : [hostname];
  if (!hostMatch || hostMatch[0] !== hostname)
    throw fail("expected a valid hostname or IP address");
  const rawPort = endpoint.port || (endpoint.protocol === "https:" ? "443" : "80");
  const portMatch = SAFE_PROXY_PORT.exec(rawPort);
  const portNumber = portMatch ? Number(portMatch[0]) : 0;
  if (!portMatch || portNumber < 1 || portNumber > 65535)
    throw fail("expected a port between 1 and 65535");

  const safeHost = ipVersion === 6 ? `[${hostMatch[0]}]` : hostMatch[0];
  const directive = endpoint.protocol === "https:" ? "HTTPS" : "PROXY";
  const script = `function FindProxyForURL() { return "${directive} ${safeHost}:${portNumber}"; }`;
  return `data:application/x-ns-proxy-autoconfig;base64,${Buffer.from(script).toString("base64")}`;
}

/**
 * Proxy auto-config (PAC) script for the bot browser, from SANDBOX_COMPUTER_BROWSER_PROXY_PAC_URL:
 * an absolute http://, https:// or data: URL. The script decides per request which sites go
 * through a proxy and which connect directly. Unset leaves the browser's connections as they are.
 */
export function resolveComputerBrowserProxyPacUrl(
  value = process.env.SANDBOX_COMPUTER_BROWSER_PROXY_PAC_URL,
): string | undefined {
  const raw = (value ?? "").trim();
  if (!raw) return undefined;
  const fail = (reason: string) =>
    new Error(`Unsupported SANDBOX_COMPUTER_BROWSER_PROXY_PAC_URL: ${reason}`);
  if (raw.length > MAX_BROWSER_PROXY_PAC_URL_LENGTH) throw fail("longer than 64 KiB");
  // The browser launcher passes it as a single flag, so it cannot hold spaces.
  if (/\s/.test(raw) || [...raw].some((char) => char <= " " || char === "\u007f"))
    throw fail("contains whitespace or control characters (base64-encode a data: URL)");
  let protocol: string;
  try {
    protocol = new URL(raw).protocol;
  } catch {
    throw fail("expected an absolute http://, https:// or data: URL");
  }
  if (!BROWSER_PROXY_PAC_PROTOCOLS[protocol])
    throw fail(`expected an http://, https:// or data: URL, received ${protocol}`);
  return raw;
}

/** Whether a computer's environment carries the configured PAC URL (none configured: none set). */
export function computerBrowserProxyPacMatches(
  env: string[] | null | undefined,
  desired?: string,
): boolean {
  const prefix = `${BROWSER_PROXY_PAC_ENV}=`;
  const have = (env ?? []).filter((entry) => entry.startsWith(prefix));
  if (desired === undefined) return have.length === 0;
  return have.length === 1 && have[0] === `${prefix}${desired}`;
}
