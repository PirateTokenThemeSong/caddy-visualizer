/*
 * The visitor IP of one access log line, and whether the line went through
 * Cloudflare. Caddy only sees the Cloudflare edge as `remote_ip`, so the real
 * client is in `Cf-Connecting-Ip` — and only Cloudflare sets that header, so
 * it counts only from a Cloudflare address (checked against cloudflare.ts).
 */

import { isCloudflare } from "./cloudflare";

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
): Visitor {
  const remote = normalizeIp(remoteIp);
  const edge = remote !== null && isCloudflare(remote);
  if (!edge) return { ip: remote, viaCloudflare: false };
  const header = headerValue(headers, "Cf-Connecting-Ip");
  const forwarded = header !== null ? normalizeIp(header.split(",")[0]) : null;
  if (forwarded !== null) return { ip: forwarded, viaCloudflare: true };
  // `X-Forwarded-For` on a Cloudflare-fronted host is the same client, but a
  // client may append it, so only the first (leftmost) entry is used.
  const xff = headerValue(headers, "X-Forwarded-For");
  const first = xff !== null ? normalizeIp(xff.split(",")[0]) : null;
  return { ip: first ?? remote, viaCloudflare: true };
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
