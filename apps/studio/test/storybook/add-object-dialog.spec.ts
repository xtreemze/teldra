import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function axeViolations(page: Page) {
  for (let attempt = 0; ; attempt++) {
    try { return (await new AxeBuilder({page}).include("#storybook-root").analyze()).violations; }
    catch (error) {
      if (attempt >= 10 || !String(error).includes("Axe is already running")) throw error;
      await page.waitForTimeout(200);
    }
  }
}
const story = (id: string) => `/iframe.html?id=studio-addobjectdialog--${id}&viewMode=story`;

test("catalog items are grouped by category with size and licence, focus starts on the first item", async ({page}) => {
  await page.goto(story("catalog"));
  const dialog = page.getByRole("dialog", {name: "Add object"});
  await expect(dialog.getByRole("heading", {name: "Seating"})).toBeVisible();
  await expect(dialog.getByRole("button", {name: /^Add Box chair, 0.5 by 0.45 by 0.9 metres$/})).toBeFocused();
  await expect(dialog).toContainText("CC0-1.0");
  expect(await axeViolations(page)).toEqual([]);
});

test("choosing an item reports it; Escape cancels", async ({page}) => {
  await page.goto(story("catalog"));
  await page.getByRole("button", {name: /^Add Box table/}).click();
  await expect(page.getByTestId("add-result")).toHaveText("box-table");
  await page.getByRole("button", {name: /^Add Box table/}).focus();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("add-result")).toHaveText("cancelled");
});

test("a blocked catalog states the reason and offers no insertable item", async ({page}) => {
  await page.goto(story("blocked"));
  await expect(page.getByRole("alert")).toContainText("cannot insert catalog furniture");
  await expect(page.getByRole("button", {name: /^Add Box chair/})).toBeDisabled();
  expect(await axeViolations(page)).toEqual([]);
});

test("keyboard focus stays inside the open catalog", async ({page}) => {
  await page.goto(story("catalog"));
  const first = page.getByRole("button", {name: /^Add Box chair/});
  await expect(first).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("button", {name: "Cancel"})).toBeFocused();
});
