import { normalizeHost } from "./parser";

/*
 * The host filter's options: every name the access log saw, marked with whether
 * Caddy actually has a site for it. Bots ask for names that were never
 * configured (`pop.example.com`, `sitemap.example.com`); the catch-all answers
 * them with a 404, so they show up in the log like any other host.
 */

/** Reserved `host` values for the two group filters. `@` cannot appear in a logged host. */
export const HOST_FILTER_VALID = "@valid";
export const HOST_FILTER_UNSERVED = "@unserved";

/** What the host filter asks for: everything, one group, or one name. */
export type HostFilter =
  | { kind: "all" }
  | { kind: "valid" }
  | { kind: "unserved" }
  | { kind: "host"; host: string };

/**
 * Reads the `host` search param. The two group filters carry a reserved value;
 * anything else must be a host name, and junk falls back to "everything".
 */
export function parseHostFilter(raw: unknown): HostFilter {
  if (typeof raw !== "string") return { kind: "all" };
  const value = raw.trim();
  if (value === HOST_FILTER_VALID) return { kind: "valid" };
  if (value === HOST_FILTER_UNSERVED) return { kind: "unserved" };
  const host = normalizeHost(value);
  return host === null ? { kind: "all" } : { kind: "host", host };
}

/** Canonical `host` param of a filter: what links and the picker carry. */
export function hostFilterValue(filter: HostFilter): string | null {
  switch (filter.kind) {
    case "all":
      return null;
    case "valid":
      return HOST_FILTER_VALID;
    case "unserved":
      return HOST_FILTER_UNSERVED;
    case "host":
      return filter.host;
  }
}

export interface HostOption {
  host: string;
  /**
   * A site of the running config serves this name. `false` means only a
   * catch-all fallback answered it.
   */
  configured: boolean;
}

/**
 * Host names a filter includes, `null` when it includes every host. The groups
 * are read from the picker's own options, so a filter and the amber marks of
 * the list can never disagree about a name.
 */
export function hostNamesFor(
  filter: HostFilter,
  options: readonly HostOption[],
): string[] | null {
  switch (filter.kind) {
    case "all":
      return null;
    case "valid":
      return options
        .filter((option) => option.configured)
        .map(({ host }) => host);
    case "unserved":
      return options
        .filter((option) => !option.configured)
        .map(({ host }) => host);
    case "host":
      return [filter.host];
  }
}

/**
 * Whether a Caddy host matcher covers a name. Matchers are either exact or use
 * `*` (`*.example.com`, `example.*`); `*` stands for any run of characters.
 */
export function matchesHostPattern(pattern: string, host: string): boolean {
  const name = host.toLowerCase();
  const matcher = pattern.toLowerCase();
  if (!matcher.includes("*")) return matcher === name;
  const source = matcher
    .split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}$`).test(name);
}

/**
 * Every host of the log, the ones Caddy serves first and the rest (bots, typos,
 * addresses in a `Host` header) after them; alphabetical within each group.
 *
 * `matchers === null` means the running config could not be read: nothing is
 * marked, rather than flagging every host on a guess.
 */
export function hostOptions(
  hosts: readonly string[],
  matchers: readonly string[] | null,
): HostOption[] {
  const patterns = matchers?.map((matcher) => matcher.toLowerCase());
  const options = hosts.map((host) => ({
    host,
    configured: patterns
      ? patterns.some((pattern) => matchesHostPattern(pattern, host))
      : true,
  }));
  return options.sort(
    (a, b) =>
      Number(b.configured) - Number(a.configured) ||
      a.host.localeCompare(b.host),
  );
}
