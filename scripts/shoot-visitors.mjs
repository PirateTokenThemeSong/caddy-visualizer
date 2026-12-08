/**
 * Screenshots of the visitors page for both designs and both themes.
 *   node scripts/shoot-visitors.mjs
 */
import { chromium } from "playwright-core";

const BASE = "http://localhost:3000";
const OUT = "docs";

const browser = await chromium.launch({
  executablePath: `${process.env.LOCALAPPDATA}/ms-playwright/chromium-1248/chrome-win64/chrome.exe`,
});

const shots = [
  {
    file: "visitors-light.png",
    design: "schematic",
    theme: "light",
    range: "7d",
  },
  {
    file: "visitors-dark.png",
    design: "schematic",
    theme: "dark",
    range: "7d",
  },
  {
    file: "visitors-classic.png",
    design: "classic",
    theme: "light",
    range: "7d",
  },
];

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
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill('input[name="username"]', "admin");
  await page.fill('input[name="password"]', "devpassword123");
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
    timeout: 20_000,
  });
  await page.goto(`${BASE}/visitors?range=${shot.range}`, {
    waitUntil: "networkidle",
  });
  if (shot.theme === "dark") {
    await page.evaluate(() => {
      document.documentElement.classList.add("dark");
    });
    await page.waitForTimeout(400);
  }
  await page.screenshot({ path: `${OUT}/${shot.file}`, fullPage: true });
  console.log(`${shot.file} ${await page.title()}`);
  await context.close();
}

await browser.close();
