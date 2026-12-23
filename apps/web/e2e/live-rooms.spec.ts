import { expect, test, type Page } from "@playwright/test";

const USER_A = { steamId: "76561198000000011", name: "Host A" };
const USER_B = { steamId: "76561198000000012", name: "Member B" };

async function signIn(page: Page, steamId: string, name: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Dev sign in" }).click();
  await page.getByLabel("Steam ID").fill(steamId);
  await page.getByLabel("Display name").fill(name);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Account" })).toBeVisible();
}

async function openTutorialDemo(page: Page) {
  await page.goto("/tutorial/single");
  const skip = page.getByRole("button", { name: "Skip" });
  await skip.waitFor({ state: "visible", timeout: 30_000 }).catch(() => undefined);
  if (await skip.isVisible()) await skip.click();
  await expect(page.getByRole("button", { name: "Start live session" })).toBeVisible({
    timeout: 30_000,
  });
}

async function startLinkRoom(page: Page): Promise<string> {
  await page.getByLabel("Who can join").selectOption("link");
  await page.getByRole("button", { name: "Start live session" }).click();
  const link = page.getByLabel("Join link");
  await expect(link).toBeVisible({ timeout: 30_000 });
  return link.inputValue();
}

test("a guest receives the parsed demo and follows host playback and pings", async ({
  page,
  browser,
}) => {
  await signIn(page, USER_A.steamId, USER_A.name);
  await openTutorialDemo(page);
  const joinUrl = await startLinkRoom(page);
  expect(joinUrl).toContain("/live?room=");

  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(joinUrl);
  await expect(guestPage.getByTestId("live-bar")).toBeVisible({ timeout: 30_000 });
  await expect(guestPage.getByLabel("Follow host")).toBeChecked();
  await expect(guestPage.locator(".radar-stage")).toBeVisible();

  const hostTick = page.getByTestId("live-tick");
  await page.getByRole("listitem", { name: /Round 2/ }).click();
  await expect(guestPage.getByTestId("live-round")).toHaveText(/2/, { timeout: 15_000 });
  const jumped = await hostTick.textContent();
  await expect(guestPage.getByTestId("live-tick")).toHaveText(jumped ?? "", { timeout: 15_000 });

  await page.getByRole("button", { name: "Ping map" }).click();
  await expect(guestPage.getByTestId("live-ping")).toBeVisible({ timeout: 10_000 });

  await page.getByRole("button", { name: "Chat" }).click();
  await page.getByLabel("Message the room").fill("hold mid");
  await page.getByRole("button", { name: "Send" }).click();
  await guestPage.getByRole("button", { name: "Chat" }).click();
  await expect(guestPage.getByTestId("live-chat")).toContainText("hold mid");
  await guest.close();
});

test("a following guest keeps playing while the host is playing", async ({ page, browser }) => {
  await signIn(page, USER_A.steamId, USER_A.name);
  await openTutorialDemo(page);
  const joinUrl = await startLinkRoom(page);

  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(joinUrl);
  await expect(guestPage.getByTestId("live-bar")).toBeVisible({ timeout: 30_000 });
  await expect(guestPage.getByLabel("Follow host")).toBeChecked();

  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  const first = Number(await guestPage.getByTestId("live-tick").textContent());
  await guestPage.waitForTimeout(1600);
  const second = Number(await guestPage.getByTestId("live-tick").textContent());
  expect(second).toBeGreaterThan(first + 20);
  await expect(guestPage.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await guest.close();
});

test("a team room rejects a guest and admits a team member", async ({ page, browser }) => {
  const teamName = `Live ${Date.now().toString(36)}`;
  await signIn(page, USER_A.steamId, USER_A.name);
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitem", { name: "Teams" }).click();
  const teams = page.getByRole("dialog", { name: "Teams" });
  await teams.getByLabel("Team name").fill(teamName);
  await teams.getByRole("button", { name: "Create team" }).click();
  const picker = teams.getByRole("combobox", { name: "Teams" });
  const created = picker.locator("option", { hasText: teamName });
  await expect(created).toHaveCount(1);
  const teamId = await created.getAttribute("value");
  expect(teamId).toBeTruthy();
  await picker.selectOption(teamId!);
  const invite = await teams.getByLabel("Invite code").inputValue();
  expect(invite.length).toBeGreaterThan(4);
  await teams.getByRole("button", { name: "Close" }).click();

  await openTutorialDemo(page);
  await page.getByLabel("Who can join").selectOption({ label: teamName });
  await page.getByRole("button", { name: "Start live session" }).click();
  const link = page.getByLabel("Join link");
  await expect(link).toBeVisible({ timeout: 30_000 });
  const joinUrl = await link.inputValue();

  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(joinUrl);
  await expect(
    guestPage.getByText("Sign in with Steam to open this team live session."),
  ).toBeVisible();
  await guest.close();

  const member = await browser.newContext();
  const memberPage = await member.newPage();
  await signIn(memberPage, USER_B.steamId, USER_B.name);
  await memberPage.getByRole("button", { name: "Account" }).click();
  await memberPage.getByRole("menuitem", { name: "Teams" }).click();
  const join = memberPage.getByRole("dialog", { name: "Teams" });
  await join.getByLabel("Join team").fill(invite);
  await join.getByRole("button", { name: "Join", exact: true }).click();
  await expect(join.getByLabel("Invite code")).toHaveValue(invite);
  await expect(join.getByText("Member B")).toBeVisible();
  await memberPage.goto(joinUrl);
  await expect(memberPage.getByTestId("live-bar")).toBeVisible({ timeout: 30_000 });
  await expect(memberPage.locator(".radar-stage")).toBeVisible();
  await page.getByRole("button", { name: "Ping map" }).click();
  await expect(memberPage.getByTestId("live-ping")).toBeVisible({ timeout: 10_000 });
  await member.close();
});
