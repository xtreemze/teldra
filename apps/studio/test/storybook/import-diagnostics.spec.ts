import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const story = (id: string) => `/iframe.html?id=studio-importdiagnostics--${id}&viewMode=story`;

test("lists unsupported and source-only features, flags unclassified ones", async ({ page }) => {
  await page.goto(story("with-losses"));
  const dialog = page.getByRole("dialog", { name: "Sweet Home 3D import notes" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Unsupported" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Preserved in source only" })).toBeVisible();
  await expect(dialog.getByText("Unclassified", { exact: true })).toHaveCount(1);
  await expect(dialog.getByText(/not packaged/)).toBeVisible();
  const results = await new AxeBuilder({ page }).include("#storybook-root").disableRules(["landmark-one-main", "page-has-heading-one"]).analyze();
  expect(results.violations).toEqual([]);
});

test("shows the retained source and no unclassified flag for an informational import", async ({ page }) => {
  await page.goto(story("source-retained"));
  const dialog = page.getByRole("dialog", { name: "Sweet Home 3D import notes" });
  await expect(dialog.getByText(/packaged source\.sh3d/)).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Unsupported" })).toHaveCount(0);
  await expect(dialog.getByText("Unclassified", { exact: true })).toHaveCount(0);
});

test("renders nothing for a lossless import", async ({ page }) => {
  await page.goto(story("lossless"));
  await expect(page.getByRole("button", { name: /^Import notes/ })).toHaveCount(0);
});

test("trigger opens the dialog and Close restores focus", async ({ page }) => {
  await page.goto(story("closed"));
  const trigger = page.getByRole("button", { name: /^Import notes/ });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Sweet Home 3D import notes" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});
