import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("Solid light control is interactive and accessible", async ({ page }) => {
  await page.goto("/iframe.html?id=studio-lightcontrol--interactive&viewMode=story");

  const control = page.getByRole("button", { name: /floor lamp/i });
  await expect(control).toHaveAttribute("aria-pressed", "true");

  await control.click();
  await expect(control).toHaveAttribute("aria-pressed", "false");

  const accessibility = await new AxeBuilder({ page })
    .include("#storybook-root")
    .disableRules(["landmark-one-main", "page-has-heading-one"])
    .analyze();

  expect(accessibility.violations).toEqual([]);
});

test("keyboard activation follows the owner and never invents a physical acknowledgement", async ({page}) => {
  const control = page.getByRole("button", { name: /floor lamp/i });
  await page.goto("/iframe.html?id=studio-lightcontrol--interactive&viewMode=story");
  await control.press("Space");
  await expect(control).toHaveAttribute("aria-pressed", "false");
  await control.press("Enter");
  await expect(control).toHaveAttribute("aria-pressed", "true");
  await page.goto("/iframe.html?id=studio-lightcontrol--off&viewMode=story");
  await control.click();
  await expect(control).toHaveAttribute("aria-pressed", "false");
  await page.goto("/iframe.html?id=studio-lightcontrol--disabled&viewMode=story");
  await expect(control).toBeDisabled();
});
