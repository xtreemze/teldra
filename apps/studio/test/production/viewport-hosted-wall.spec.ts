import { expect, test, type Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { encodeStoredZip, openTeldraArchive, SCENE_SOURCE_IFC_PATH, sha256Bytes } from "@teldra/project-format";
import type { TwinProject } from "@teldra/domain";
import type { StudioProjectController } from "../../src/StudioProjectController";
import type { TwinViewportHandle } from "../../src/TwinViewport";
import { showTray } from "./workspace-trays";

const fixture = new URL("../../../../fixtures/ifc/hosted-openings/", import.meta.url);
const building = new Uint8Array(readFileSync(new URL("building.ifc", fixture)));
const sceneManifest = new Uint8Array(readFileSync(new URL("scene.manifest.json", fixture)));
const encoder = new TextEncoder();
const names = ["A", "B", "C", "D", "Door", "Window"];
const nodes = (JSON.parse(new TextDecoder().decode(sceneManifest)) as {
  nodes: { canonicalId: string; ifcGlobalId: string; nodeKey: string }[];
}).nodes;
const twin: TwinProject = {
  schemaVersion: "0.1.0", devices: [], bindings: [],
  building: {
    ifcSchema: "IFC4",
    refs: nodes.map(({ canonicalId, ifcGlobalId }, index) => ({
      id: canonicalId, ifcGlobalId, name: names[index]!,
      kind: index < 4 ? "wall" : index === 4 ? "door" : "window",
    })),
  },
};

async function fixtureArchive() {
  const entries = [
    { path: "building.ifc", bytes: building },
    { path: "twin.json", bytes: encoder.encode(JSON.stringify(twin)) },
    { path: "building.glb", bytes: new Uint8Array(readFileSync(new URL("building.glb", fixture))) },
    { path: "scene.manifest.json", bytes: sceneManifest },
  ];
  const [buildingFile, twinFile, ...derived] = await Promise.all(entries.map(async e => ({
    path: e.path, sha256: await sha256Bytes(e.bytes),
  })));
  const manifest = { formatVersion: "0.1.0", building: buildingFile, twin: twinFile, derived };
  return encodeStoredZip([{ path: "project.json", bytes: encoder.encode(JSON.stringify(manifest)) }, ...entries]);
}

type Probe = { controller: StudioProjectController; viewport: TwinViewportHandle };

async function fillingBounds(page: Page) {
  return page.evaluate(ids => {
    const { viewport } = (window as unknown as { __teldraE2E: Probe }).__teldraE2E;
    return ids.map(id => viewport.measureFurnitureGeometry(id, { position: [0, 0, 0], yawRadians: 0 }));
  }, nodes.slice(4).map(n => n.canonicalId));
}

async function settled(page: Page) {
  await expect.poll(() => page.evaluate(() => {
    const { controller } = (window as unknown as { __teldraE2E: Probe }).__teldraE2E;
    return controller.sceneSyncStatus.state === "in-sync" && controller.renderedRevision === controller.revision;
  })).toBe(true);
}

for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 800 }]) {
  const touch = viewport.width < 1000;
  test.describe(`Hosted wall ${viewport.width}`, () => {
    test.use({ viewport, hasTouch: touch });

    test("moves both fillings through cancel, undo, redo and reopening the saved project", async ({ page }, testInfo) => {
      await page.addInitScript(() => Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true }));
      const start = testInfo.outputPath("hosted-openings.teldra");
      writeFileSync(start, await fixtureArchive());
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const open = async (path: string) => {
        await page.goto("./?e2e=1");
        const chooser = page.waitForEvent("filechooser");
        await button("Open .teldra").click();
        await (await chooser).setFiles(path);
        await expect(page.getByTestId("viewport-status")).toHaveText("ready");
        await settled(page);
      };
      const editor = page.getByRole("dialog", { name: "3D wall editor" });
      const openEditor = async () => {
        await showTray(page);
        await page.getByRole("list", { name: "Building objects" }).getByRole("button", { name: "A wall", exact: true }).click();
        if (touch) {
          if (await button("Scene").getAttribute("aria-expanded") === "true") await button("Scene").click();
        } else await showTray(page, "Inspector");
        await button("Edit wall").click();
        await expect(editor.getByRole("button", { name: "Review" })).toBeEnabled();
      };
      const history = async (action: "Undo" | "Redo") => {
        if (touch) await button("Project").click();
        await button(action).click();
        await settled(page);
      };

      await open(start);
      const initial = await fillingBounds(page);
      expect(initial[0]!.minimum[0]).toBeCloseTo(0.6, 5);
      expect(initial[1]!.minimum[0]).toBeCloseTo(2.2, 5);
      await openEditor();
      await editor.getByLabel("Height (m)").fill("1.9");
      await button("Review").click();
      await expect(editor.getByRole("alert")).toContainText("10 mm of wall");
      await button("Cancel").click();
      expect(await page.evaluate(() => (window as unknown as { __teldraE2E: Probe }).__teldraE2E.controller.history.undoDepth)).toBe(0);
      expect(await fillingBounds(page)).toEqual(initial);

      await openEditor();
      await editor.getByRole("button", { name: "Move", exact: true }).click();
      const plane = page.getByTestId("wall-plane");
      // Resolve an on-screen touch point close to a modest IFC translation in every camera aspect ratio.
      const { x, y, distance, shift } = await plane.evaluate(element => {
        const { viewport } = (window as unknown as { __teldraE2E: Probe }).__teldraE2E;
        const bounds = element.getBoundingClientRect();
        const panel = element.parentElement!.querySelector("section")!.getBoundingClientRect();
        let best = { x: 0, y: 0, distance: Infinity, shift: [0, 0] };
        for (let y = 12; y < bounds.height - 12; y += 6) {
          for (let x = 12; x < bounds.width - 12; x += 6) {
            const clientX = bounds.left + x, clientY = bounds.top + y;
            if (clientX > panel.left && clientX < panel.right && clientY > panel.top && clientY < panel.bottom) continue;
            const point = viewport.wallPoint(clientX, clientY, 0);
            if (!point) continue;
            const distance = Math.hypot(point[0] - 0.75, point[1] - 0.2);
            if (distance < best.distance) best = { x, y, distance, shift: point.map(value => Math.round(value * 20) / 20) };
          }
        }
        return best;
      });
      expect(distance).toBeLessThan(0.35);
      if (touch) await plane.tap({ position: { x, y } }); else await plane.click({ position: { x, y } });
      await button("Review").click();
      await expect(editor.getByText("2 hosted openings will stay with their walls.")).toBeVisible();
      await button("Apply wall").click();
      await expect(editor).toHaveCount(0);
      await settled(page);
      const moved = await fillingBounds(page);
      moved.forEach((value, i) => value.minimum.forEach((coord, axis) => {
        expect(coord).toBeCloseTo(initial[i]!.minimum[axis]! + (shift[axis] ?? 0), 5);
        expect(value.size[axis]).toBeCloseTo(initial[i]!.size[axis]!, 5);
      }));
      await history("Undo");
      const restored = await fillingBounds(page);
      restored.forEach((value, i) => value.minimum.forEach((coord, axis) =>
        expect(coord).toBeCloseTo(initial[i]!.minimum[axis]!, 5)));
      await history("Redo");
      expect(await fillingBounds(page)).toEqual(moved);

      const saved = testInfo.outputPath("hosted-openings-moved.teldra");
      if (touch) await button("Project").click();
      const download = page.waitForEvent("download");
      await button("Save project").click();
      await (await download).saveAs(saved);
      const archive = await openTeldraArchive(new Uint8Array(readFileSync(saved)));
      expect(archive.entries.find(entry => entry.path === "building.ifc")?.bytes).not.toEqual(building);
      expect(archive.entries.find(entry => entry.path === SCENE_SOURCE_IFC_PATH)?.bytes).toEqual(building);
      expect(JSON.parse(new TextDecoder().decode(archive.entries.find(entry => entry.path === "twin.json")!.bytes))).toEqual(twin);

      await open(saved);
      const reopened = await fillingBounds(page);
      expect(reopened).toEqual(moved);
      const refs = await page.evaluate(ids => {
        const { controller } = (window as unknown as { __teldraE2E: Probe }).__teldraE2E;
        return ids.map(id => controller.isSceneBacked(id));
      }, nodes.slice(4).map(n => n.canonicalId));
      expect(refs).toEqual([true, true]);
    });
  });
}
