/*
 * The visitor IP of one access log line, and whether the line went through
 * Cloudflare. Caddy sees a Cloudflare edge or a local proxy (cloudflared, a
 * sidecar) as `remote_ip`, so the real client is read from `Cf-Connecting-Ip`
 * or `X-Forwarded-For` — but only from addresses trusted as proxies.
 */

import { isCloudflare } from "./cloudflare";
import { addressOf, compileMatcher, type RangeMatcher } from "./identity";

/**
 * Proxies on the same host or in a private network, e.g. a cloudflared
 * tunnel, a sidecar reverse proxy or Caddy itself reached through localhost.
 * Their forwarding headers are trusted like Cloudflare's edge.
 */
const LOCAL_PROXIES = [
  "127.0.0.0/8",
  "::1/128",
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "169.254.0.0/16",
  "fc00::/7",
  "fe80::/10",
].join("\n");

/** Checks whether a `remote_ip` is a proxy whose headers may be trusted. */
export type ProxyChecker = (ip: string) => boolean;

/** Builds the checker from the built-in local ranges plus operator ranges. */
export function proxyChecker(extraRanges?: string): ProxyChecker {
  const matcher: RangeMatcher = compileMatcher(LOCAL_PROXIES, extraRanges);
  return (ip) => {
    if (isCloudflare(ip)) return true;
    return matcher.matches(addressOf(ip));
  };
}

const DEFAULT_TRUST = proxyChecker();

export interface Visitor {
  /** IPv4 or IPv6 as Caddy logged it; null when the line has no usable one. */
  ip: string | null;
  /** The line arrived through Cloudflare (edge in front of Caddy). */
  viaCloudflare: boolean;
}

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6 = /^[0-9a-f:.]*:[0-9a-f:.]*$/;

/** `null` for an address this app will not store. */
export function normalizeIp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let ip = value.trim().toLowerCase();
  if (ip.startsWith("[")) {
    const end = ip.indexOf("]");
    if (end < 0) return null;
    ip = ip.slice(1, end);
  }
  // Port suffixes only appear on IPv4 or on unbracketed IPv6 names.
  if (IPV4.test(ip)) return ip;
  if (IPV6.test(ip) && ip !== "::" && !ip.endsWith(":")) return ip;
  return null;
}

/**
 * Cloudflare hands the client IP over in a header; every other proxy and the
 * direct connections carry it in `remote_ip`. Without an edge address the
 * header is not trustworthy, so it is ignored there.
 */
export function visitorOf(
  remoteIp: unknown,
  headers: Record<string, unknown> | null,
  { isTrustedProxy = DEFAULT_TRUST }: { isTrustedProxy?: ProxyChecker } = {},
): Visitor {
  const remote = normalizeIp(remoteIp);
  if (remote === null) return { ip: null, viaCloudflare: false };
  const edge = isCloudflare(remote);
  if (!isTrustedProxy(remote)) return { ip: remote, viaCloudflare: false };
  const header = headerValue(headers, "Cf-Connecting-Ip");
  const forwarded = header !== null ? firstIp(header) : null;
  if (forwarded !== null) return { ip: forwarded, viaCloudflare: true };
  // Cloudflare's edge (or cloudflared) forwards the country and ray headers;
  // their presence identifies the hop as Cloudflare even when the tunnel sends
  // the client only in `X-Forwarded-For`.
  const cloudflare = edge || hasCloudflareHeaders(headers);
  const xff = headerValue(headers, "X-Forwarded-For");
  const first = xff !== null ? clientFromForwarded(xff, isTrustedProxy) : null;
  return { ip: first ?? remote, viaCloudflare: cloudflare };
}

/** First usable address of a comma-separated header value. */
function firstIp(value: string): string | null {
  for (const part of value.split(",")) {
    const ip = normalizeIp(part);
    if (ip !== null) return ip;
  }
  return null;
}

/**
 * Picks the client from `X-Forwarded-For` right to left, skipping trusted
 * proxies, so a client cannot prepend a fake address to the chain.
 */
function clientFromForwarded(
  value: string,
  isTrustedProxy: ProxyChecker,
): string | null {
  const chain = value
    .split(",")
    .map((part) => normalizeIp(part))
    .filter((ip): ip is string => ip !== null);
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const ip = chain[i]!;
    if (!isTrustedProxy(ip)) return ip;
  }
  return chain[0] ?? null;
}

function hasCloudflareHeaders(
  headers: Record<string, unknown> | null,
): boolean {
  return (
    headerValue(headers, "Cf-Ray") !== null ||
    headerValue(headers, "Cf-Ipcountry") !== null
  );
}

/** Header names are case-insensitive in the log; the first match wins. */
function headerValue(
  headers: Record<string, unknown> | null,
  name: string,
): string | null {
  if (!headers) return null;
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== lower) continue;
    if (Array.isArray(value)) return value.length > 0 ? String(value[0]) : null;
    return typeof value === "string" ? value : null;
  }
  return null;
}
