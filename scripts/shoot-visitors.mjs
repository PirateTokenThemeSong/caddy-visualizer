/**
 * Screenshots of the visitors page for both designs, both themes and both
 * groupings (countries and cities), plus a zoomed map.
 *   node scripts/shoot-visitors.mjs [range]
 */
import { chromium } from "playwright-core";

const BASE = "http://localhost:3000";
const OUT = "docs";
const range = process.argv[2] ?? "7d";
const MAP = 'svg[role="img"][aria-label]';

const browser = await chromium.launch({
  executablePath: `${process.env.LOCALAPPDATA}/ms-playwright/chromium-1248/chrome-win64/chrome.exe`,
});

const shots = [
  {
    file: "visitors-light.png",
    design: "schematic",
    theme: "light",
    view: "countries",
  },
  {
    file: "visitors-dark.png",
    design: "schematic",
    theme: "dark",
    view: "countries",
  },
  {
    file: "visitors-classic.png",
    design: "classic",
    theme: "light",
    view: "countries",
  },
  {
    file: "visitors-cities-light.png",
    design: "schematic",
    theme: "light",
    view: "cities",
  },
  {
    file: "visitors-cities-dark.png",
    design: "schematic",
    theme: "dark",
    view: "cities",
  },
  {
    file: "visitors-cities-classic.png",
    design: "classic",
    theme: "light",
    view: "cities",
  },
];

const issues = [];

for (const shot of shots) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1100 },
    deviceScaleFactor: 2,
    colorScheme: shot.theme,
  });
  await context.addCookies([
    { name: "cv_design", value: shot.design, domain: "localhost", path: "/" },
  ]);
  const page = await context.newPage();
  page.on("pageerror", (e) =>
    issues.push(`${shot.file}: ${e.message.slice(0, 120)}`),
  );
  page.on("console", (m) => {
    if (m.type() === "error")
      issues.push(`${shot.file}: ${m.text().slice(0, 120)}`);
  });
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill('input[name="username"]', "admin");
  await page.fill('input[name="password"]', "devpassword123");
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  const view = shot.view === "cities" ? "&view=cities" : "";
  await page.goto(`${BASE}/visitors?range=${range}${view}`, {
    waitUntil: "networkidle",
  });
  if (shot.theme === "dark") {
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.waitForTimeout(400);
  }
  await page.screenshot({ path: `${OUT}/${shot.file}`, fullPage: true });
  const filled = await page.$$eval(`${MAP} path[aria-label]`, (n) => n.length);
  const borders = await page.$$eval(`${MAP} path`, (n) => n.length);
  const dots = await page.$$eval(`${MAP} circle`, (n) => n.length);
  console.log(`${shot.file}: borders=${borders} filled=${filled} dots=${dots}`);
  await context.close();
}

// A zoomed map, to show the controls actually do something.
{
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1100 },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill('input[name="username"]', "admin");
  await page.fill('input[name="password"]', "devpassword123");
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await page.goto(`${BASE}/visitors?range=7d&view=cities`, {
    waitUntil: "networkidle",
  });
  const box = await page.locator(MAP).boundingBox();
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.42);
  await page.mouse.wheel(0, -520);
  await page.waitForTimeout(350);
  await page
    .locator("section[aria-labelledby='visitors-map-heading']")
    .screenshot({ path: `${OUT}/visitors-map-zoomed.png` });
  console.log(
    "visitors-map-zoomed.png",
    await page.$eval(`${MAP} > g[transform]`, (g) =>
      g.getAttribute("transform"),
    ),
  );
  await context.close();
}

console.log(issues.length === 0 ? "no console errors" : issues);
await browser.close();
