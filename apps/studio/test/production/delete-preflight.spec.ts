import { expect, test } from "@playwright/test";

test("inspecting furniture does not prepare IFC deletion; delete still checks and waits for confirmation", async ({ page }) => {
  await page.goto("./?demo=sample&e2e=1");
  await page.getByRole("button", { name: "Try demo", exact: true }).click();
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
  await page.evaluate(() => {
    const qa = window as unknown as {
      __teldraE2E: { controller: { prepareRemovalCheck(): Promise<void>; revision: number } };
      prepareCount: number;
      releaseDeleteCheck?: () => void;
    };
    const prepare = qa.__teldraE2E.controller.prepareRemovalCheck.bind(qa.__teldraE2E.controller);
    qa.prepareCount = 0;
    qa.__teldraE2E.controller.prepareRemovalCheck = async () => {
      qa.prepareCount++;
      await new Promise<void>(resolve => { qa.releaseDeleteCheck = resolve; });
      await prepare();
    };
  });

  const chair = page.getByRole("list", { name: "Building objects", exact: true })
    .getByRole("button", { name: "Chair furniture", exact: true });
  await chair.click();
  const calls = () => page.evaluate(() => (window as unknown as { prepareCount: number }).prepareCount);
  expect(await calls()).toBe(0);
  const remove = page.getByRole("toolbar", { name: "Transform tools", exact: true })
    .getByRole("button", { name: "Delete", exact: true });
  await remove.click();
  await expect(page.getByTestId("delete-preflight-status")).toContainText("Checking");
  expect(await calls()).toBe(1);
  const confirm = page.getByRole("alertdialog", { name: "Confirm delete" });
  await expect(confirm).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { releaseDeleteCheck: () => void }).releaseDeleteCheck());
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(chair).toBeVisible();
  await expect(page.getByRole("button", { name: "Save project", exact: true })).toBeDisabled();
});

test("late delete checks cannot reopen a confirmation after selection changes", async ({ page }) => {
  await page.goto("./?demo=sample&e2e=1");
  await page.getByRole("button", { name: "Try demo", exact: true }).click();
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
  await page.evaluate(() => {
    const qa = window as unknown as {
      __teldraE2E: { controller: { prepareRemovalCheck(): Promise<void> } };
      releaseDeleteCheck?: () => void;
    };
    qa.__teldraE2E.controller.prepareRemovalCheck = () =>
      new Promise<void>(resolve => { qa.releaseDeleteCheck = resolve; });
  });
  const scene = page.getByRole("list", { name: "Building objects", exact: true });
  const chair = scene.getByRole("button", { name: "Chair furniture", exact: true });
  await chair.click();
  await page.getByRole("toolbar", { name: "Transform tools", exact: true })
    .getByRole("button", { name: "Delete", exact: true }).click();
  const status = page.getByTestId("delete-preflight-status");
  await expect(status).toBeVisible();
  await scene.getByRole("button", { name: /lamp/i }).first().click();
  await expect(status).toHaveCount(0);
  await page.evaluate(async () => {
    (window as unknown as { releaseDeleteCheck: () => void }).releaseDeleteCheck();
    await new Promise(resolve => requestAnimationFrame(resolve));
  });
  await expect(page.getByRole("alertdialog", { name: "Confirm delete" })).toHaveCount(0);
  await expect(chair).toBeVisible();
});
