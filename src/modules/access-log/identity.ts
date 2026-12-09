/*
 * Address ranges that name who is calling: a crawler, an image proxy, a
 * service's own network. A list is plain text, one address or CIDR per line,
 * the shape the lists those services publish (`discord.txt`, `ips.txt`) have.
 * Blank lines and `#` comments are ignored, so a pasted file works as it is.
 *
 * Ranges are compared as numbers, not text: `1.2.3.4/24` and
 * `1.2.3.4` and `1.2.3.0/24` are the same network, and an IPv6 range never
 * matches because two spellings happen to look different.
 */

export type Address =
  { family: 4; value: number } | { family: 6; value: bigint };

export interface V4Range {
  /** Canonical text, e.g. `1.2.3.0/24` or `1.2.3.4` for a single address. */
  cidr: string;
  family: 4;
  start: number;
  end: number;
}

export interface V6Range {
  cidr: string;
  family: 6;
  start: bigint;
  end: bigint;
}

export type IpRange = V4Range | V6Range;

export interface ParsedList {
  /** Distinct ranges, in the order they were written. */
  ranges: IpRange[];
  /** Tokens that are neither an address nor a CIDR; the caller reports them. */
  errors: string[];
  /** Set when the list is longer than the cap; only the first ranges are kept. */
  truncated: boolean;
}

/** A source list is a machine's text file; a bigger one is a mistake. */
export const MAX_SOURCE_BYTES = 512 * 1024;
/** Ranges kept per list; a bigger one is refused rather than truncated. */
export const MAX_RANGES = 20_000;
/** Longer names are not service names; they would only bloat the badge. */
export const MAX_NAME = 60;
/** Longest list of bad tokens echoed back to the form. */
const MAX_ERRORS = 12;

/**
 * Parses a pasted list (or a downloaded text file) into ranges. Commas and
 * whitespace separate entries, so a one-line list works too; everything after
 * a `#` on a line is a comment.
 */
export function parseRangeList(
  text: string,
  { limit = MAX_RANGES }: { limit?: number } = {},
): ParsedList {
  const ranges: IpRange[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  let truncated = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split("#")[0] ?? "";
    for (const token of line.split(/[\s,]+/)) {
      if (token === "") continue;
      const range = parseRangeToken(token);
      if (range === null) {
        if (errors.length < MAX_ERRORS) errors.push(token);
        continue;
      }
      const key = `${range.family}:${range.start}-${range.end}`;
      if (seen.has(key)) continue;
      if (ranges.length >= limit) {
        truncated = true;
        continue;
      }
      seen.add(key);
      ranges.push(range);
    }
  }
  return { ranges, errors, truncated };
}

/** The canonical text of a parsed list: what is stored and shown. */
export function formatRangeList(ranges: IpRange[]): string {
  return ranges.map((range) => range.cidr).join("\n");
}

/** A compiled set of ranges, ready to label a page full of addresses. */
export interface RangeMatcher {
  /** Number of distinct ranges; 0 means nothing can match. */
  count: number;
  matches(address: Address | null): boolean;
}

const EMPTY_MATCHER: RangeMatcher = { count: 0, matches: () => false };

/**
 * Compiles one identity's lists (manual plus fetched) into a matcher. The
 * ranges are copied into flat arrays so a scan touches no objects.
 */
export function compileMatcher(
  ...texts: (string | null | undefined)[]
): RangeMatcher {
  const parsed: IpRange[] = [];
  const seen = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    for (const range of parseRangeList(text).ranges) {
      const key = `${range.family}:${range.start}-${range.end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      parsed.push(range);
    }
  }
  if (parsed.length === 0) return EMPTY_MATCHER;
  const v4: { start: number; end: number }[] = [];
  const v6: { start: bigint; end: bigint }[] = [];
  for (const range of parsed) {
    if (range.family === 4) v4.push({ start: range.start, end: range.end });
    else v6.push({ start: range.start, end: range.end });
  }
  return {
    count: parsed.length,
    matches(address) {
      if (address === null) return false;
      if (address.family === 4) {
        const value = address.value;
        return v4.some(({ start, end }) => value >= start && value <= end);
      }
      const value = address.value;
      return v6.some(({ start, end }) => value >= start && value <= end);
    },
  };
}

/** The address of a logged `client_ip`; null for anything a log may carry. */
export function addressOf(ip: string): Address | null {
  const text = ip.trim();
  if (text === "") return null;
  if (!text.includes(":")) {
    const value = parseIpv4(text);
    return value === null ? null : { family: 4, value };
  }
  const value = parseIpv6(text);
  return value === null ? null : { family: 6, value };
}

function parseRangeToken(token: string): IpRange | null {
  const slash = token.indexOf("/");
  const addressText = slash < 0 ? token : token.slice(0, slash);
  const prefixText = slash < 0 ? null : token.slice(slash + 1);
  if (addressText.includes(":")) {
    const value = parseIpv6(addressText);
    if (value === null) return null;
    const prefix = prefixText === null ? 128 : parsePrefix(prefixText, 128);
    if (prefix === null) return null;
    const host = (BigInt(1) << BigInt(128 - prefix)) - BigInt(1);
    const start = value & ~host;
    const end = start | host;
    return {
      cidr:
        prefix === 128 ? formatIpv6(start) : `${formatIpv6(start)}/${prefix}`,
      family: 6,
      start,
      end,
    };
  }
  const value = parseIpv4(addressText);
  if (value === null) return null;
  const prefix = prefixText === null ? 32 : parsePrefix(prefixText, 32);
  if (prefix === null) return null;
  const host = 2 ** (32 - prefix) - 1;
  const start = (value & ~host) >>> 0;
  return {
    cidr: prefix === 32 ? formatIpv4(start) : `${formatIpv4(start)}/${prefix}`,
    family: 4,
    start,
    end: start + host,
  };
}

function parsePrefix(text: string, bits: number): number | null {
  if (!/^\d{1,3}$/.test(text)) return null;
  const prefix = Number(text);
  return prefix >= 0 && prefix <= bits ? prefix : null;
}

function parseIpv4(text: string): number | null {
  const parts = text.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = ((value << 8) | octet) >>> 0;
  }
  return value;
}

function parseIpv6(input: string): bigint | null {
  let text = input.toLowerCase();
  const zone = text.indexOf("%");
  if (zone >= 0) text = text.slice(0, zone);
  if (!text.includes(":")) return null;
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = groupsOf(halves[0] ?? "");
  const tail = halves.length === 2 ? groupsOf(halves[1] ?? "") : null;
  if (head === null) return null;
  if (tail === null && halves.length === 2) return null;
  let groups: string[];
  if (tail === null) {
    groups = head;
    if (groups.length !== 8) return null;
  } else {
    const missing = 8 - head.length - tail.length;
    // `::` stands for at least one group of zeros.
    if (missing < 1) return null;
    groups = [...head, ...Array<string>(missing).fill("0"), ...tail];
  }
  let value = BigInt(0);
  for (const group of groups) {
    value = (value << BigInt(16)) | BigInt(Number.parseInt(group, 16));
  }
  return value;
}

/** The 16-bit groups of one half of an IPv6 address; null when malformed. */
function groupsOf(part: string): string[] | null {
  if (part === "") return [];
  const groups = part.split(":");
  const last = groups.at(-1) ?? "";
  if (last.includes(".")) {
    const embedded = parseIpv4(last);
    if (embedded === null) return null;
    groups.pop();
    groups.push(
      ((embedded >>> 16) & 0xffff).toString(16),
      (embedded & 0xffff).toString(16),
    );
  }
  return groups.every((group) => /^[0-9a-f]{1,4}$/.test(group)) ? groups : null;
}

function formatIpv4(value: number): string {
  return [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ].join(".");
}

/** RFC 5952: lower case, no leading zeros, the longest zero run as `::`. */
function formatIpv6(value: bigint): string {
  const groups: number[] = [];
  const MASK = BigInt(0xffff);
  for (let i = 7; i >= 0; i -= 1) {
    groups.push(Number((value >> BigInt(i * 16)) & MASK));
  }
  let bestStart = -1;
  let bestLength = 0;
  for (let i = 0; i < groups.length;) {
    if (groups[i] !== 0) {
      i += 1;
      continue;
    }
    let end = i;
    while (end < groups.length && groups[end] === 0) end += 1;
    if (end - i > bestLength) {
      bestStart = i;
      bestLength = end - i;
    }
    i = end;
  }
  const hex = groups.map((group) => group.toString(16));
  // A single zero group is written out; `::` must stand for two or more.
  if (bestLength < 2) return hex.join(":");
  return `${hex.slice(0, bestStart).join(":")}::${hex
    .slice(bestStart + bestLength)
    .join(":")}`;
}
