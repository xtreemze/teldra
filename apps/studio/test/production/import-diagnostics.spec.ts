import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { writeFileSync } from "node:fs";
import { goldenHomeArchive } from "./golden-home-archive";

// #164: a project whose SH3D import dropped features says so in Studio. Synthetic report, synthetic fixture.
const report = {
  sourceRetained: false,
  lossReport: [
    { path: "sash", kind: "element", count: 16, status: "unsupported", classified: true },
    { path: "futureThing", kind: "element", count: 1, status: "unsupported", classified: false },
    { path: "baseboard", kind: "element", count: 75, status: "preserved-in-source-only", classified: true },
  ],
};

async function openWith(page: Page, testInfo: { outputPath(name: string): string }, entries: Parameters<typeof goldenHomeArchive>[0]) {
  const archive = testInfo.outputPath("golden-home.teldra");
  writeFileSync(archive, await goldenHomeArchive(entries));
  await page.addInitScript(() => Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true }));
  await page.goto("./");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open .teldra", exact: true }).click();
  await (await chooser).setFiles(archive);
  await expect(page.getByTestId("browser-project-file")).toHaveText(/^golden-home.*\.teldra$/);
}

for (const [name, width, height] of [["desktop", 1280, 800], ["compact", 390, 844]] as const) {
  test(`lists lost SH3D features by status (${name})`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await openWith(page, testInfo, [{ path: "import-report.json", bytes: new TextEncoder().encode(JSON.stringify(report)) }]);

    const trigger = page.getByRole("button", { name: /^Import notes/ });
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveAccessibleName(/2 unsupported, 1 source-only/);
    await trigger.click();

    const dialog = page.getByRole("dialog", { name: "Sweet Home 3D import notes" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Unsupported" })).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Preserved in source only" })).toBeVisible();
    await expect(dialog.getByText("sash", { exact: true })).toBeVisible();
    await expect(dialog.getByText("baseboard", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Unclassified", { exact: true })).toHaveCount(1);
    await expect(dialog.getByText(/not packaged/)).toBeVisible();

    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    const results = await new AxeBuilder({ page }).include("dialog[open]").analyze();
    expect(results.violations).toEqual([]);

    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}

test("a lossless project shows no import notes", async ({ page }, testInfo) => {
  await openWith(page, testInfo, []);
  await expect(page.getByRole("button", { name: /^Import notes/ })).toHaveCount(0);
});
