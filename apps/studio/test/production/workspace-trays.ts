import {expect, type Page} from "@playwright/test";

export async function showTray(page: Page, name: "Scene" | "Inspector" = "Scene") {
  const trigger = page.getByRole("button", {name, exact: true});
  if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
}
