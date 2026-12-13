/*
 * The host filter's options: every name the access log saw, marked with whether
 * Caddy actually has a site for it. Bots ask for names that were never
 * configured (`pop.example.com`, `sitemap.example.com`); the catch-all answers
 * them with a 404, so they show up in the log like any other host.
 */

export interface HostOption {
  host: string;
  /**
   * A site of the running config serves this name. `false` means only a
   * catch-all fallback answered it.
   */
  configured: boolean;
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
