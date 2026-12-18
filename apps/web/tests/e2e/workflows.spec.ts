import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const PASSWORD = "InsureCore@2026";
async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.waitForLoadState("networkidle"); // hydrated, so submit runs client-side validation
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

const ROLES: [string, string, RegExp][] = [
  ["asha.policyholder@demo.insurecore.test", "Policyholder", /Active policies/],
  ["vikram.agent@demo.insurecore.test", "Agent", /Commission/],
  ["arjun.underwriter@demo.insurecore.test", "Underwriter", /Quotes awaiting decision/],
  ["kavya.claims@demo.insurecore.test", "Claims officer", /Unassigned claims/],
  ["sara.finance@demo.insurecore.test", "Finance officer", /settlements/i],
  ["admin@demo.insurecore.test", "Administrator", /Failed background jobs/],
];

for (const [email, role, marker] of ROLES) {
  test(`${role} signs in and sees a role-specific dashboard`, async ({ page }) => {
    await login(page, email);
    await expect(page.getByText(marker).first()).toBeVisible();
  });
}

test("invalid login shows an error and stays on login", async ({ page }) => {
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email").fill("asha.policyholder@demo.insurecore.test");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Invalid email or password")).toBeVisible();
});

test("policyholder submits a claim, uploads evidence, status advances", async ({ page }) => {
  await login(page, "asha.policyholder@demo.insurecore.test");
  await page.goto("/claims");
  await page.getByRole("button", { name: "New claim" }).click();
  await page.getByLabel("Policy").selectOption({ index: 1 });
  await page.getByLabel("Cause").selectOption("THEFT");
  await page.getByLabel("Claimed amount (₹)").fill(String(20000 + Math.floor(Math.random() * 9000)));
  await page.getByLabel("What happened?").fill("Laptop stolen from the parked car overnight.");
  await page.getByRole("button", { name: "Submit claim" }).click();
  await expect(page).toHaveURL(/\/claims\/c/);
  await expect(page.getByText("Documents required").first()).toBeVisible();
  await page.setInputFiles('input[type="file"]', path.join(__dirname, "fixtures", "evidence.pdf"));
  await expect(page.getByText("evidence.pdf")).toBeVisible();
  await expect(page.getByText("Submitted").first()).toBeVisible();
});

test("agent generates a quote with an explainable premium breakdown", async ({ page }) => {
  await login(page, "vikram.agent@demo.insurecore.test");
  await page.goto("/quotes");
  await page.getByRole("button", { name: "New quote" }).click();
  await page.getByLabel("Customer").selectOption({ label: "Kabir Singh" });
  await page.getByLabel("Sum insured (₹)").fill("600000");
  await page.getByRole("button", { name: "Calculate premium" }).click();
  await expect(page.getByText("Premium calculation")).toBeVisible();
  await expect(page.getByText("Gross premium")).toBeVisible();
  await expect(page.getByText(/Rule version 2026\.2/)).toBeVisible();
});

test("a policyholder cannot open another customer's claim (server-side 404)", async ({ page }) => {
  const API = process.env.E2E_API_URL ?? "http://localhost:4000";
  const tok = (await (await fetch(`${API}/api/v1/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "rohan.policyholder@demo.insurecore.test", password: PASSWORD }) })).json()).data.accessToken;
  const rohanClaim = (await (await fetch(`${API}/api/v1/claims?pageSize=1`, { headers: { authorization: `Bearer ${tok}` } })).json()).data[0];
  await login(page, "meera.policyholder@demo.insurecore.test");
  await page.goto(`/claims/${rohanClaim.id}`);
  await expect(page.getByText("Claim not found")).toBeVisible();
});
