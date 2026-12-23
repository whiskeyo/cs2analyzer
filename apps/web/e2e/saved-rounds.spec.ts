import { expect, test } from "@playwright/test";

test("a signed-in user can save selected rounds and open the share link", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Dev sign in" }).click();
  await page.getByLabel("Steam ID").fill("76561198000000021");
  await page.getByLabel("Display name").fill("Round Saver");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Account" })).toBeVisible();

  await page.goto("/tutorial/single");
  const skip = page.getByRole("button", { name: "Skip" });
  await skip.waitFor({ state: "visible", timeout: 30_000 }).catch(() => undefined);
  if (await skip.isVisible()) await skip.click();

  await page.getByRole("button", { name: "Save rounds" }).click();
  await page.getByLabel("Title").fill("Tutorial slice");
  await page.getByLabel("Visibility").selectOption("link");
  await page.getByRole("button", { name: "Save selected rounds" }).click();
  await expect(page.getByRole("button", { name: "Tutorial slice" })).toBeVisible({
    timeout: 20_000,
  });
  const share = page.getByRole("status").filter({ hasText: "/shared?rounds=" });
  await expect(share).toBeVisible();
  const href = (await share.textContent())?.split("Share link: ")[1]?.trim();
  expect(href).toBeTruthy();

  await page.goto(href!);
  await expect(page.locator(".radar-stage")).toBeVisible({ timeout: 30_000 });
});
