/*
 * Cloudflare's published edge ranges (https://www.cloudflare.com/ips), used to
 * decide whether a logged `remote_ip` is the edge in front of Caddy. A CIDR
 * table rather than a host list, so a new edge address inside a known range
 * works without a code change.
 */

/** IPv4 ranges as `[network, mask]`, both unsigned 32-bit integers. */
const IPV4: readonly (readonly [number, number])[] = [
  [2918526976, 4294963200], // 173.245.48.0/20
  [1729491968, 4294966272], // 103.21.244.0/22
  [1729546240, 4294966272], // 103.22.200.0/22
  [1730085888, 4294966272], // 103.31.4.0/22
  [2372222976, 4294950912], // 141.101.64.0/18
  [1822605312, 4294950912], // 108.162.192.0/18
  [3193827328, 4294963200], // 190.93.240.0/20
  [3161612288, 4294963200], // 188.114.96.0/20
  [3320508416, 4294966272], // 197.234.240.0/22
  [3324608512, 4294934528], // 198.41.128.0/17
  [2728263680, 4294836224], // 162.158.0.0/15
  [1745879040, 4294443008], // 104.16.0.0/13
  [1746403328, 4294705152], // 104.24.0.0/14
  [2889875456, 4294443008], // 172.64.0.0/13
  [2197833728, 4294966272], // 131.0.72.0/22
];

/** IPv6 ranges by their first 32 bits (`/32` and up are all Cloudflare's). */
const IPV6_PREFIXES: readonly number[] = [
  0x2400cb00, // 2400:cb00::/32
  0x26064700, // 2606:4700::/32
  0x2803f800, // 2803:f800::/32
  0x2405b500, // 2405:b500::/32
  0x24058100, // 2405:8100::/32
  0x2a0698c0, // 2a06:98c0::/29
  0x2c0ff248, // 2c0f:f248::/32
];

export function isCloudflare(ip: string): boolean {
  if (!ip.includes(":")) {
    const value = ipv4ToInt(ip);
    if (value === null) return false;
    return IPV4.some(([network, mask]) => (value & mask) >>> 0 === network);
  }
  return IPV6_PREFIXES.includes(ipv6Prefix(ip));
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
    value = ((value << 8) | octet) >>> 0;
  }
  return value;
}

/** The first 32 bits of an IPv6 address, or -1 when it cannot be read. */
function ipv6Prefix(ip: string): number {
  const [head, tail] = ip.split("::");
  const groups = (head ? head.split(":") : []).filter((g) => g !== "");
  const rest =
    tail === undefined ? [] : tail.split(":").filter((g) => g !== "");
  const expanded = tail === undefined ? groups : [...groups, ...rest];
  if (expanded.length === 0) return -1;
  const first = parseInt(expanded[0]!, 16);
  const second = expanded[1] === undefined ? 0 : parseInt(expanded[1]!, 16);
  if (!Number.isFinite(first) || !Number.isFinite(second)) return -1;
  return (((first << 16) | second) >>> 0) >>> 0;
}
