import { expect, test, type Page } from "@playwright/test";

const USER_A = { steamId: "76561198000000001", name: "User A" };
const USER_B = { steamId: "76561198000000002", name: "User B" };

async function signIn(page: Page, steamId: string, name: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Dev sign in" }).click();
  await page.getByLabel("Steam ID").fill(steamId);
  await page.getByLabel("Display name").fill(name);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Account" })).toBeVisible();
}

async function openTeams(page: Page) {
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitem", { name: "Teams" }).click();
  await expect(page.getByRole("dialog", { name: "Teams" })).toBeVisible();
}

async function createPlaybook(page: Page, title: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Create a playbook" }).click();
  const dialog = page.getByRole("dialog", { name: "New playbook" });
  await expect(dialog.getByRole("button", { name: "Create", exact: true })).toBeEnabled();
  await dialog.getByLabel("Playbook title").fill(title);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sync playbook" })).toBeVisible();
}

async function shareActivePlaybook(page: Page, visibility: "link" | "team", teamName?: string) {
  await page.getByLabel("Visibility").selectOption(visibility);
  if (visibility === "team" && teamName) {
    const team = page.getByLabel("Team", { exact: true });
    await expect(team.locator("option", { hasText: teamName })).toHaveCount(1);
    await team.selectOption({ label: teamName });
  }
  await page.getByRole("button", { name: "Sync playbook" }).click();
  const link = page.getByLabel("Share link");
  await expect(link).toBeVisible();
  return link.inputValue();
}

test("teams, notes, and playbooks sync and honor link versus team shares", async ({
  page,
  browser,
}) => {
  const run = Date.now().toString(36);
  const teamName = `Alpha ${run}`;
  const linkTitle = `Link ${run}`;
  const teamTitle = `Team ${run}`;

  await signIn(page, USER_A.steamId, USER_A.name);
  await openTeams(page);
  const teams = page.getByRole("dialog", { name: "Teams" });
  await teams.getByLabel("Team name").fill(teamName);
  await teams.getByRole("button", { name: "Create team" }).click();
  const picker = teams.getByRole("combobox", { name: "Teams" });
  await expect(picker.locator("option:checked")).toContainText(teamName);
  const invite = await teams.getByLabel("Invite code").inputValue();
  expect(invite.length).toBeGreaterThan(4);
  await teams.getByRole("button", { name: "Close" }).click();

  await createPlaybook(page, linkTitle);
  const linkPlaybook = await shareActivePlaybook(page, "link");

  await createPlaybook(page, teamTitle);
  const teamPlaybook = await shareActivePlaybook(page, "team", teamName);

  await page.goto("/tutorial/single");
  const skip = page.getByRole("button", { name: "Skip" });
  await skip.waitFor({ state: "visible", timeout: 30_000 }).catch(() => undefined);
  if (await skip.isVisible()) await skip.click();
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  await page.getByLabel("Visibility").selectOption("team");
  const noteTeam = page.getByLabel("Team", { exact: true });
  await expect(noteTeam.locator("option", { hasText: teamName })).toHaveCount(1);
  await noteTeam.selectOption({ label: teamName });
  await page.getByRole("button", { name: "Sync notes" }).click();
  const noteLink = page.getByLabel("Share link");
  await expect(noteLink).toBeVisible();
  const teamNote = await noteLink.inputValue();

  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(linkPlaybook);
  await expect(guestPage.getByRole("heading", { name: linkTitle })).toBeVisible();
  await expect(guestPage.getByText("Read-only", { exact: true })).toBeVisible();
  await expect(guestPage.getByRole("button", { name: "Sync playbook" })).toHaveCount(0);
  await guestPage.goto(teamPlaybook);
  await expect(guestPage.getByText("Sign in with Steam to open this team share.")).toBeVisible();
  await expect(guestPage.getByRole("heading", { name: teamTitle })).toHaveCount(0);
  await guest.close();

  const member = await browser.newContext();
  const memberPage = await member.newPage();
  await signIn(memberPage, USER_B.steamId, USER_B.name);
  await openTeams(memberPage);
  const join = memberPage.getByRole("dialog", { name: "Teams" });
  await join.getByLabel("Join team").fill(invite);
  await join.getByRole("button", { name: "Join", exact: true }).click();
  await expect(join.getByLabel("Invite code")).toHaveValue(invite);
  await memberPage.goto(teamPlaybook);
  await expect(memberPage.getByRole("heading", { name: teamTitle })).toBeVisible();
  await expect(memberPage.getByText("Read-only", { exact: true })).toBeVisible();
  await memberPage.goto(teamNote);
  await expect(memberPage.getByRole("heading", { name: "Shared notes" })).toBeVisible();
  await expect(memberPage.getByText("tutorial.dem")).toBeVisible();
  await member.close();
});
