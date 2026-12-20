import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block", viewport: { width: 412, height: 839 }, hasTouch: true });

test("Studio startup requests no project until the reader chooses one", async ({ page }) => {
  const projectRequests: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith(".teldra")) projectRequests.push(path.split("/").at(-1)!);
  });
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Open .teldra", exact: true })).toBeEnabled();
  await expect(page.getByRole("heading", { name: "Open a project" })).toBeVisible();
  expect(projectRequests).toEqual([]);

  await expect(page.getByRole("button", { name: "Open full 21D demo" })).toBeVisible();
  await page.getByRole("button", { name: "Try demo", exact: true }).click();
  await expect(page.getByTestId("viewport-status")).toHaveText("ready", { timeout: 15_000 });
  await expect(page.getByTestId("browser-project-file")).toHaveText("teldra-demo.teldra");
  expect(projectRequests).toEqual(["demo.teldra"]);
});

test("the full demo is requested only after an explicit choice", async ({ page }) => {
  let requested = false;
  await page.route("**/21D.teldra", async route => {
    requested = true;
    await route.fulfill({ status: 503, body: "Synthetic unavailable demo" });
  });
  await page.goto("./");
  const demo = page.getByRole("button", { name: "Open full 21D demo" });
  await expect(demo).toBeEnabled();
  expect(requested).toBe(false);
  await demo.click();
  await expect(page.getByText("Demo could not be loaded (503).")).toBeVisible();
  expect(requested).toBe(true);
  await expect(page.getByRole("button", { name: "Open .teldra", exact: true })).toBeEnabled();
});

test("file-association entry never auto-opens the demo", async ({ page }) => {
  let requested = false;
  page.on("request", request => { if (new URL(request.url()).pathname.endsWith(".teldra")) requested = true; });
  await page.goto("./?launch=file&demo=21d");
  await expect(page.getByRole("heading", { name: "Open a project" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open .teldra", exact: true })).toBeEnabled();
  expect(requested).toBe(false);
});
