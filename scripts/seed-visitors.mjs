/**
 * Fills a development database with access-log entries that look like a real
 * small site: a scanner, some Cloudflare-proxied traffic from a handful of
 * countries, and a long tail. Used only for local screenshots; never deployed.
 *
 *   node scripts/seed-visitors.mjs [path/to/dev.db]
 */
import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { open } from "maxmind";

const dbPath = process.argv[2] ?? "./.devdata/dev.db";
const mmdb = "./.devdata/c.mmdb";
const now = Date.now();
const DAY = 86_400_000;

const hosts = [
  "srv.ltrx.lol",
  "oops.ltrx.lol",
  "immich.ltrx.lol",
  "pocketid.srv.ltrx.lol",
  "vault.srv.ltrx.lol",
  "plpe.org",
  "lux.nya.je",
  "navidrome.srv.ltrx.lol",
];

/** Address → how many requests and on which hosts; CF marks a proxied one. */
const visitors = [
  {
    ip: "45.148.10.54",
    requests: 1840,
    cf: false,
    hosts: [0, 1, 3, 4, 5],
    blocked: 0.62,
  },
  {
    ip: "185.206.53.205",
    requests: 620,
    cf: true,
    hosts: [1, 2, 7],
    blocked: 0.04,
  },
  {
    ip: "95.90.132.7",
    requests: 410,
    cf: true,
    hosts: [1, 2, 6],
    blocked: 0.02,
  },
  {
    ip: "91.198.174.192",
    requests: 260,
    cf: false,
    hosts: [0, 5],
    blocked: 0.31,
  },
  {
    ip: "162.142.125.11",
    requests: 190,
    cf: false,
    hosts: [0, 4],
    blocked: 0.88,
  },
  {
    ip: "80.117.33.196",
    requests: 150,
    cf: true,
    hosts: [1, 2],
    blocked: 0.01,
  },
  {
    ip: "193.32.162.88",
    requests: 120,
    cf: false,
    hosts: [0, 3],
    blocked: 0.5,
  },
  { ip: "8.8.4.4", requests: 96, cf: true, hosts: [1], blocked: 0.05 },
  { ip: "104.28.219.4", requests: 74, cf: false, hosts: [5], blocked: 0.12 },
  { ip: "46.101.12.203", requests: 61, cf: false, hosts: [4, 7], blocked: 0.4 },
  { ip: "212.45.104.9", requests: 48, cf: true, hosts: [2, 6], blocked: 0.02 },
  { ip: "167.94.138.32", requests: 40, cf: false, hosts: [0], blocked: 0.75 },
  { ip: "203.0.113.9", requests: 33, cf: false, hosts: [5], blocked: 0.15 },
  { ip: "77.136.44.21", requests: 27, cf: true, hosts: [1], blocked: 0.0 },
  { ip: "51.15.201.4", requests: 21, cf: false, hosts: [3], blocked: 0.3 },
  {
    ip: "2001:4860:4860::8888",
    requests: 18,
    cf: true,
    hosts: [1],
    blocked: 0.0,
  },
  { ip: "185.220.101.4", requests: 12, cf: false, hosts: [0, 4], blocked: 0.6 },
];

const paths = [
  "/",
  "/api/4/envelope/",
  "/login",
  "/.env",
  "/wp-login.php",
  "/api/ping",
  "/static/app.js",
  "/admin",
  "/index.html",
  "/.git/config",
];

const reader = await open(mmdb);
const db = new Database(dbPath);
db.pragma("journal_mode = WAL");

// Idempotent: drop the seeded window, then write it again.
db.prepare("delete from access_log_entries where ts >= ?").run(now - 13 * DAY);

let seq = 0;
const insert = db.prepare(`
  insert into access_log_entries (ts, host, method, path, status, duration_ms, bytes, upstream, client_ip, via_cloudflare, cloudflare_country)
  values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

function rand(seed) {
  seq = (seq * 1103515245 + 12345 + seed) % 2147483648;
  return seq / 2147483648;
}

db.transaction(() => {
  for (const visitor of visitors) {
    const record = reader.get(visitor.ip);
    const header = visitor.cf ? (record?.country?.iso_code ?? null) : null;
    for (let i = 0; i < visitor.requests; i++) {
      const progress = rand(visitor.ip.length + i);
      const ts = now - Math.floor(progress * 7 * DAY);
      const blocked = rand(i + 7) < visitor.blocked;
      const status = blocked
        ? rand(i) < 0.8
          ? 404
          : 403
        : rand(i) < 0.05
          ? 500
          : 200;
      insert.run(
        ts,
        hosts[visitor.hosts[i % visitor.hosts.length]],
        rand(i + 3) < 0.85 ? "GET" : "POST",
        paths[Math.floor(rand(i + 11) * paths.length)],
        status,
        Math.round(rand(i + 5) * 900) / 10,
        Math.round(rand(i + 13) * 40_000),
        null,
        visitor.ip,
        visitor.cf ? 1 : 0,
        header,
      );
    }
  }
})();

const counts = db
  .prepare(
    "select count(*) total, count(distinct client_ip) ips, sum(client_ip is null) unattributed from access_log_entries",
  )
  .get();
console.log(counts);
db.close();
