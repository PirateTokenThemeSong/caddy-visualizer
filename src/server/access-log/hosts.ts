import "server-only";

import { hostOptions, type HostOption } from "@/modules/access-log/hosts";
import { listCaddyfileSites } from "@/modules/caddy/caddyfile-sites";
import { servingHostMatchers } from "@/modules/caddy/site-inventory";
import { listEnabledSites } from "@/modules/caddy/sites";
import { getDb } from "@/server/db";

import { readRunningSites } from "@/server/caddy/admin";
import { isCaddyConfigured, readMainCaddyfile } from "@/server/caddy/engine";

/*
 * Which host names Caddy has a site for, for the host filters. Taken from the
 * running config, so a name that only reaches a catch-all (the `*.example.com`
 * block answering 404, the `:443` fallback) counts as not configured.
 */

/** Every host of the log, marked against the sites Caddy runs. */
export async function loadHostOptions(
  hosts: readonly string[],
): Promise<HostOption[]> {
  return hostOptions(hosts, await configuredMatchers());
}

/**
 * Host matchers of the sites Caddy runs, `null` if that cannot be determined.
 * Without the admin API, the form sites and the site blocks of the main
 * Caddyfile stand in; if neither is available nothing is marked at all.
 */
async function configuredMatchers(): Promise<string[] | null> {
  const running = await readRunningSites();
  if (running.state === "ok") return servingHostMatchers(running.sites);

  const matchers = (await listEnabledSites(getDb())).map(
    (site) => site.hostname,
  );
  if (!isCaddyConfigured()) return matchers.length > 0 ? matchers : null;
  let caddyfile: string;
  try {
    caddyfile = await readMainCaddyfile();
  } catch {
    return matchers.length > 0 ? matchers : null;
  }
  for (const site of listCaddyfileSites(caddyfile)) {
    for (const address of site.addresses) {
      const host = addressHostname(address);
      if (host !== null) matchers.push(host);
    }
  }
  return matchers;
}

/**
 * The DNS name of a Caddyfile site address: `https://app.example.com:8443` →
 * `app.example.com`. Listen-only addresses (`:443`), wildcards and oddities are
 * dropped, since without the running config a wildcard block could be exactly
 * the catch-all that does not make a name exist.
 */
function addressHostname(address: string): string | null {
  const host = address
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .replace(/:\d+$/, "")
    .toLowerCase();
  if (host === "" || host.includes("*") || !host.includes(".")) return null;
  if (!/^[a-z0-9.-]+$/.test(host) || /^[\d.]+$/.test(host)) return null;
  return host;
}
