import { test, type Page } from "@playwright/test";
import path from "node:path";

// Documentation capture of the real running app. Run with SCREENSHOTS=1.
test.skip(!process.env.SCREENSHOTS, "set SCREENSHOTS=1 to capture docs screenshots");
const OUT = path.resolve(__dirname, "../../../../docs/screenshots");
async function login(page: Page, email: string) {
  await page.goto("/login"); await page.waitForLoadState("networkidle");
  await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill("InsureCore@2026");
  await page.getByRole("button", { name: "Sign in" }).click(); await page.waitForURL(/dashboard/); await page.waitForLoadState("networkidle");
}
const shot = async (page: Page, name: string, url?: string) => {
  if (url) { await page.goto(url); await page.waitForLoadState("networkidle"); }
  await page.mouse.move(0, 0); // no chart hover tooltips in captures
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
};

test("capture", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/login"); await page.waitForLoadState("networkidle"); await shot(page, "01-login");
  await login(page, "asha.policyholder@demo.insurecore.test"); await shot(page, "02-policyholder-dashboard");
  await shot(page, "03-policies", "/policies");
  await page.getByRole("link", { name: /POL-/ }).first().click(); await page.waitForLoadState("networkidle"); await shot(page, "04-policy-detail");
  await page.goto("/claims"); await page.waitForLoadState("networkidle"); await page.getByRole("button", { name: "New claim" }).click(); await shot(page, "05-new-claim-form");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Sign out" }).click();
  await login(page, "vikram.agent@demo.insurecore.test"); await shot(page, "06-agent-dashboard");
  await shot(page, "07-customers", "/customers");
  await page.goto("/quotes"); await page.waitForLoadState("networkidle"); await page.getByRole("link", { name: /QT-/ }).first().click(); await page.waitForLoadState("networkidle"); await shot(page, "08-quote-breakdown");
  await page.getByRole("button", { name: "Sign out" }).click();
  await login(page, "arjun.underwriter@demo.insurecore.test"); await shot(page, "09-underwriter-dashboard");
  await shot(page, "10-underwriting-workbench", "/underwriting");
  await page.getByRole("button", { name: "Sign out" }).click();
  await login(page, "kavya.claims@demo.insurecore.test"); await shot(page, "11-claims-officer-dashboard");
  await page.goto("/claims?"); await page.waitForLoadState("networkidle"); await shot(page, "12-claims-queue");
  await page.getByRole("link", { name: /CLM-/ }).first().click(); await page.waitForLoadState("networkidle"); await shot(page, "13-claim-review");
  await page.screenshot({ path: `${OUT}/14-claim-review-full.png`, fullPage: true });
  await shot(page, "15-analytics", "/reports");
  await page.getByRole("button", { name: "Sign out" }).click();
  await login(page, "sara.finance@demo.insurecore.test"); await shot(page, "16-settlements", "/settlements");
  await page.getByRole("button", { name: "Sign out" }).click();
  await login(page, "admin@demo.insurecore.test"); await shot(page, "17-admin-dashboard");
  await shot(page, "18-admin-users-roles", "/admin/users");
  await shot(page, "19-admin-products-rules", "/admin/products");
  await shot(page, "20-admin-audit-jobs", "/admin/audit");
  await page.getByRole("button", { name: "Toggle dark mode" }).click(); await shot(page, "21-dark-mode", "/dashboard");
  await page.getByRole("button", { name: "Toggle dark mode" }).click();
});
