import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

// Visual smoke tests use simulated sessions; no live accounts or data are changed.
const entry = process.env.PLAYWRIGHT_ENTRY;
const url = process.env.VITE_SUPABASE_URL;
if (!entry || !url) throw new Error("Set PLAYWRIGHT_ENTRY and source .env.local before running.");
const { chromium } = await import(pathToFileURL(entry).href);
const host = new URL(url).host;
const storageKey = `sb-${host.split(".")[0]}-auth-token`;
const base = process.env.TEST_BASE_URL ?? "http://127.0.0.1:5173";
const browser = await chromium.launch({ args: ["--no-sandbox"] });
let count = 0;
function check(label, result) {
  assert.ok(result, label);
  count++;
  console.log(`PASS ${label}`);
}

async function mockWorkspace(page, role) {
  const id = "11111111-1111-4111-8111-111111111111";
  const profile = {
    id, email: "visual@example.test", full_name: "کاربر نمونه", avatar_url: null,
    role: role === "admin" ? "super_admin" : null, account_kind: role === "admin" ? "user" : role,
    account_status: "active", contact_verified_at: "2026-01-01T00:00:00Z", phone_verified_at: "2026-01-01T00:00:00Z",
    username: "visual_user", phone: "09120000000", last_seen_at: null,
    created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  };
  const token = `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.signature`;
  await page.addInitScript(({ key, accessToken, uid }) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: accessToken, refresh_token: "mock-refresh", token_type: "bearer",
      expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: uid, email: "visual@example.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} },
    }));
  }, { key: storageKey, accessToken: token, uid: id });
  await page.route(`https://${host}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data = [];
    if (path.endsWith("/profiles")) data = [profile];
    else if (path.endsWith("/auth/v1/user")) data = { id, email: profile.email, app_metadata: {}, user_metadata: {} };
    else if (path.endsWith("/rpc/admin_search_accounts_hardening")) data = { items: [profile], total: 1 };
    else if (path.endsWith("/rpc/my_improvement_overview")) data = { active_plan: null, plans: [] };
    else if (path.endsWith("/rpc/client_care_overview")) data = { invitations: [], relationships: [], paths: [], assigned_tests: [], sessions: [], reminders: [], access_logs: [] };
    else if (path.includes("/rpc/")) data = null;
    return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify(data) });
  });
}

try {
  for (const asset of ["sky-volumetric-hero.jpg", "sky-volumetric-cloudbank.jpg"]) {
    const response = await fetch(`${base}/images/${asset}`);
    check(`${asset} is served locally as an image`, response.ok && response.headers.get("content-type")?.includes("image"));
    check(`${asset} remains under 200 KB`, (await response.arrayBuffer()).byteLength < 200_000);
  }

  for (const width of [390, 768, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale: "fa-IR" });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await page.goto(base, { waitUntil: "domcontentloaded" });
    await page.locator("#top .sky-scene--hero").waitFor();
    await page.waitForTimeout(500);
    const home = await page.evaluate(() => {
      const scene = document.querySelector("#top .sky-scene--hero");
      const card = document.querySelector("#features .card-glass");
      const button = document.querySelector("#top .btn-primary");
      return {
        image: getComputedStyle(scene).backgroundImage,
        animation: getComputedStyle(scene).animationName,
        cardBlur: getComputedStyle(card).backdropFilter,
        cardShadow: getComputedStyle(card).boxShadow,
        buttonBlur: getComputedStyle(button).backdropFilter,
        buttonBorder: getComputedStyle(button).borderWidth,
        buttonShadow: getComputedStyle(button).boxShadow,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    check(`home cloud image is rendered without cloud animation at ${width}px`, home.image.includes("sky-volumetric-hero.jpg") && home.animation === "none");
    check(`glass cards and CTA have blur, edge, and depth at ${width}px`, home.cardBlur.includes("blur") && home.cardShadow !== "none" && home.buttonBlur.includes("blur") && home.buttonBorder !== "0px" && home.buttonShadow !== "none");
    check(`home has no horizontal overflow at ${width}px`, !home.overflow);

    const heroImage = await page.locator("#top .sky-scene--hero").evaluate((node) => getComputedStyle(node).backgroundImage);
    await page.mouse.move(width * .2, 260);
    await page.mouse.move(width * .7, 520);
    check(`cloud image is not cursor-reactive at ${width}px`, heroImage === await page.locator("#top .sky-scene--hero").evaluate((node) => getComputedStyle(node).backgroundImage));

    if (width === 1440) {
      const action = page.locator("#top .btn-primary").first();
      await page.evaluate(() => { document.documentElement.style.scrollBehavior = "auto"; });
      await page.waitForTimeout(850);
      const bounds = await action.boundingBox();
      await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      await page.waitForTimeout(320);
      check("hover elevates the liquid action", await action.evaluate((el) => el.matches(":hover") && parseFloat(getComputedStyle(el).translate.split(" ")[1]) < -1));
      await page.mouse.down();
      await page.waitForTimeout(320);
      check("press compresses the liquid action", await action.evaluate((el) => parseFloat(getComputedStyle(el).scale) < .99));
      await page.mouse.move(10, 850);
      await page.mouse.up();
      await page.emulateMedia({ reducedMotion: "reduce" });
      const reducedBounds = await action.boundingBox();
      await page.mouse.move(reducedBounds.x + reducedBounds.width / 2, reducedBounds.y + reducedBounds.height / 2);
      check("reduced motion keeps liquid controls stationary", await action.evaluate((el) => {
        const t = getComputedStyle(el).translate;
        return matchMedia("(prefers-reduced-motion: reduce)").matches && (t === "none" || t === "0px 0px");
      }));
      await page.emulateMedia({ reducedMotion: "no-preference" });
    }

    for (const path of ["/tests", "/library", "/articles", "/login", "/register", "/admin/login"]) {
      await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded" });
      await page.locator(".sky-scene--subtle").waitFor();
      const detail = await page.evaluate(() => ({
        image: getComputedStyle(document.querySelector(".sky-scene--subtle"), "::before").backgroundImage,
        overflow: document.documentElement.scrollWidth > innerWidth,
      }));
      check(`${path} uses static soft clouds and fits at ${width}px`, detail.image.includes("sky-volumetric-cloudbank.jpg") && !detail.overflow);
    }
    check(`no public runtime errors at ${width}px`, errors.length === 0);
    await context.close();
  }

  for (const [role, path, root] of [["user", "/account", ".panel-theme"], ["support_specialist", "/desk", ".panel-theme"], ["admin", "/admin/users", ".admin-theme"]]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "fa-IR" });
    const page = await context.newPage();
    await mockWorkspace(page, role);
    await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded" });
    await page.locator(root).waitFor();
    await page.waitForTimeout(1100);
    const visual = await page.evaluate((admin) => {
      const backdrop = admin ? document.querySelector(".admin-theme") : document.querySelector(".sky-scene--dashboard");
      const surface = document.querySelector(".card-glass, .liquid-surface");
      return {
        image: admin ? getComputedStyle(backdrop).backgroundImage : getComputedStyle(backdrop, "::before").backgroundImage,
        blur: surface ? getComputedStyle(surface).backdropFilter : null,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    }, role === "admin");
    check(`${role} workspace has quiet clouds and work glass without mobile overflow`, visual.image.includes("sky-volumetric-cloudbank.jpg") && visual.blur?.includes("blur") && !visual.overflow);
    await context.close();
  }
  console.log(`\n${count} visual liquid checks passed.`);
} finally {
  await browser.close();
}