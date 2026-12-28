import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("shares canonical selection between viewport and device inspector without dirtying the project", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=studio-selectionworkspace--golden-home&viewMode=story",
  );

  await expect(page.getByTestId("viewport-status")).toHaveText("ready");

  const projectedX = page.getByTestId("workspace-projected-x");
  const projectedY = page.getByTestId("workspace-projected-y");
  await expect(projectedX).not.toHaveText("pending");
  await expect(projectedY).not.toHaveText("pending");

  const clientX = Number(await projectedX.textContent());
  const clientY = Number(await projectedY.textContent());
  await page.mouse.click(clientX, clientY);

  await expect(page.getByTestId("workspace-selected-canonical-id")).toHaveText(
    "wall:fixture",
  );
  await expect(page.getByTestId("workspace-selection-kind")).toHaveText(
    "Building / scene entity",
  );
  await expect(page.getByTestId("project-dirty-state")).toHaveCount(0);

  await page.getByRole("button", {name: "Scene", exact: true}).click();
  await expect(page.locator("#teldra-object-panel")).toBeHidden();
  await page
    .getByRole("list", { name: "Devices", exact: true }).getByRole("button", { name: /Living room floor lamp/ })
    .click();

  await expect(page.getByTestId("workspace-selected-canonical-id")).toHaveText(
    "device:living-room-floor-lamp",
  );
  await expect(page.getByTestId("device-canonical-id")).toHaveText(
    "device:living-room-floor-lamp",
  );
  await expect(page.getByTestId("project-dirty-state")).toHaveText("Saved");
  await expect(
    page.getByTestId("live-availability-capability:living-room-floor-lamp:light"),
  ).toHaveText("online");
  await expect(page.getByTestId("live-value-power")).toHaveText("on");
  await expect(page.getByTestId("live-value-brightness")).toHaveText(
    `${128 / 255} ratio`,
  );
  await expect(page.getByTestId("live-value-color")).toHaveText(
    `1, ${128 / 255}, 0`,
  );

  await page.getByTestId("inject-live-unavailable").click();
  await expect(
    page.getByTestId("live-availability-capability:living-room-floor-lamp:light"),
  ).toHaveText("unavailable");
  await expect(page.getByTestId("live-value-power")).toHaveText("on");
  await expect(page.getByTestId("project-dirty-state")).toHaveText("Saved");

  const input = page.getByRole("textbox", { name: "Device name" });
  await input.fill("Reading lamp");
  await page.getByRole("button", { name: "Apply name" }).click();

  await expect(page.getByTestId("canonical-device-name")).toHaveText(
    "Reading lamp",
  );
  await expect(page.getByTestId("workspace-selected-canonical-id")).toHaveText(
    "device:living-room-floor-lamp",
  );
  await expect(page.getByTestId("device-canonical-id")).toHaveText(
    "device:living-room-floor-lamp",
  );
  await expect(
    page.getByTestId("live-availability-capability:living-room-floor-lamp:light"),
  ).toHaveText("unavailable");
  await expect(page.getByTestId("live-value-power")).toHaveText("on");
  await expect(page.getByTestId("project-dirty-state")).toHaveText(
    "Unsaved changes",
  );

  await page.getByRole("button", { name: "Save project" }).click();
  await expect(page.getByTestId("project-dirty-state")).toHaveText("Saved");

  const accessibility = await new AxeBuilder({ page })
    .include("#storybook-root")
    .disableRules(["landmark-one-main", "page-has-heading-one"])
    .analyze();

  expect(accessibility.violations).toEqual([]);
});


test("dispatches authorized light power only through the semantic Studio control without dirtying canonical state", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=studio-selectionworkspace--authorized-light-control&viewMode=story",
  );

  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
  await expect(page.getByTestId("workspace-selected-canonical-id")).toHaveText(
    "device:living-room-floor-lamp",
  );
  await expect(
    page.getByTestId("live-availability-capability:living-room-floor-lamp:light"),
  ).toHaveText("online");

  await page.getByRole("button", {name: "Inspector", exact: true}).click();
  const power = page.getByRole("button", { name: "Power" });
  await expect(page.getByTestId("story-last-service-call")).toHaveText("");
  await expect(power).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("project-dirty-state")).toHaveText("Saved");

  await power.click();

  await expect(power).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("project-dirty-state")).toHaveText("Saved");

  const serviceCall = page.getByTestId("story-last-service-call");
  await expect(serviceCall).toContainText('"type":"call_service"');
  await expect(serviceCall).toContainText('"domain":"light"');
  await expect(serviceCall).toContainText('"service":"turn_off"');
  await expect(serviceCall).toContainText(
    '"entity_id":"light.living_room_floor_lamp"',
  );

  const accessibility = await new AxeBuilder({ page })
    .include("#storybook-root")
    .disableRules(["landmark-one-main", "page-has-heading-one"])
    .analyze();

  expect(accessibility.violations).toEqual([]);
});

for (const change of ["Revoke physical control", "Disconnect command channel"]) {
  test(`refuses light dispatch after ${change.toLowerCase()}`, async ({ page }) => {
    await page.goto(
      "/iframe.html?id=studio-selectionworkspace--authorized-light-control&viewMode=story",
    );
    await expect(page.getByTestId("viewport-status")).toHaveText("ready");
    await page.getByRole("button", { name: change, exact: true }).click();
    await page.getByRole("button", {name: "Inspector", exact: true}).click();
    const power = page.getByRole("button", { name: "Power", exact: true });
    await power.click();
    await expect(page.getByTestId("story-last-service-call")).toHaveText("");
    await expect(page.getByTestId("project-dirty-state")).toHaveText("Saved");
    await expect(power).toHaveAttribute("aria-pressed", "true");
  });
}
test("three-finger gestures use canonical project history and keep numeric editing intact", async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto("/iframe.html?id=studio-selectionworkspace--golden-home&viewMode=story");
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");

  await page.getByRole("button", {name: "Scene", exact: true}).click();
  await page.getByRole("list", {name: "Devices", exact: true})
    .getByRole("button", {name: /Living room floor lamp/}).click();
  await page.getByRole("group", {name: "Mobile selection actions"})
    .getByRole("button", {name: "Details"}).click();
  const name = page.getByRole("textbox", {name: "Device name"});
  const original = await name.inputValue();
  await name.fill("Gesture history test");
  await page.getByRole("button", {name: "Apply name"}).click();
  await expect(page.getByTestId("canonical-device-name")).toHaveText("Gesture history test");

  const swipe = async (direction: -1 | 1) => {
    await page.getByTestId("twin-canvas").evaluate((canvas, sign) => {
      const pointer = (type: string, id: number, x: number) =>
        canvas.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true,
          pointerType: "touch", pointerId: id, clientX: x, clientY: 440}));
      for (const [id, x] of [[1, 125], [2, 195], [3, 265]]) pointer("pointerdown", id, x);
      for (const [id, x] of [[1, 125], [2, 195], [3, 265]]) pointer("pointermove", id, x + 100 * sign);
      for (const [id, x] of [[1, 125], [2, 195], [3, 265]]) pointer("pointerup", id, x + 100 * sign);
    }, direction);
  };
  await swipe(-1);
  await expect(page.getByTestId("canonical-device-name")).toHaveText(original);
  await expect(page.getByTestId("transform-shortcut-status")).toContainText("Undid");
  await swipe(1);
  await expect(page.getByTestId("canonical-device-name")).toHaveText("Gesture history test");
  await expect(page.getByTestId("transform-shortcut-status")).toContainText("Redid");

  await page.getByRole("button", {name: "Project", exact: true}).click();
  await page.getByRole("button", {name: "Touch gesture guide"}).click();
  await expect(page.getByRole("group", {name: "Mobile touch gesture guide"})).toContainText("three fingers");
});


test("browser scene rebake is opt-in, blocks dirty IFC edits and reports exported copy", async ({page}) => {
  await page.goto("/iframe.html?id=studio-selectionworkspace--rebuild-copy&viewMode=story");
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
  const button=page.getByRole("group",{name:"Project actions"})
    .getByRole("button",{name:"Rebuild 3D copy"});
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page.getByTestId("workspace-rebake-count")).toHaveText("1");
  await expect(page.getByTestId("transform-shortcut-status")).toContainText("separate validated");

  await page.getByRole("button", {name: "Scene", exact: true}).click();
  await page.getByRole("list",{name:"Devices",exact:true})
    .getByRole("button",{name:/Living room floor lamp/}).click();
  await page.getByRole("textbox",{name:"Device name"}).fill("Modified for rebake");
  await page.getByRole("button",{name:"Apply name"}).click();
  await expect(button).toBeDisabled();
  await page.getByRole("group",{name:"Project actions"}).getByRole("button",{name:"Save project"}).click();
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page.getByTestId("workspace-rebake-count")).toHaveText("2");
});

test("mobile project actions expose a protected rebake-copy operation", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto("/iframe.html?id=studio-selectionworkspace--rebuild-copy&viewMode=story");
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
  await page.getByRole("button",{name:"Project",exact:true}).click();
  const mobile=page.getByRole("group",{name:"Mobile project menu"})
    .getByRole("button",{name:"Rebuild 3D copy"});
  await expect(mobile).toBeEnabled();
  await mobile.click();
  await expect(page.getByTestId("workspace-rebake-count")).toHaveText("1");
});

test("read-only architectural selection explains unsupported wall editing rather than exposing inert gizmos", async ({page}) => {
  await page.goto("/iframe.html?id=studio-selectionworkspace--golden-home&viewMode=story");
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
  const x = Number(await page.getByTestId("workspace-projected-x").textContent());
  const y = Number(await page.getByTestId("workspace-projected-y").textContent());
  await page.mouse.click(x, y);
  await expect(page.getByTestId("workspace-selected-canonical-id")).toHaveText("wall:fixture");
  const actions = page.getByRole("group", {name: "Project actions"});
  await expect(actions.getByRole("group", {name: "Start IFC furniture transform"})).toHaveCount(0);
  const tools = page.getByRole("toolbar", {name: "Transform tools"});
  for (const name of ["Move", "Rotate", "Scale"]) await expect(tools.getByRole("button", {name, exact: true})).toBeDisabled();
  await expect(page.getByTestId("transform-unavailable-reason")).toContainText("Wall, floor and opening creation or modification is not yet supported");
  await expect(page.getByTestId("transform-unavailable-reason")).toContainText("Workaround");
});

test("a project without an editable IFC scene says it is read-only and blocks Add object with a reason", async ({page}) => {
  await page.goto("/iframe.html?id=studio-selectionworkspace--golden-home&viewMode=story");
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
  await page.getByRole("button", {name: "Scene", exact: true}).click();
  await expect(page.getByTestId("read-only-project")).toContainText("Read-only project");
  await expect(page.getByTestId("object-categories")).toContainText("read-only");
  const tools = page.getByRole("toolbar", {name: "Transform tools"});
  await expect(tools.getByRole("button", {name: "Add object", exact: true})).toBeDisabled();
  await expect(page.getByTestId("add-blocked-reason")).toContainText("read-only");
});

test("Scene and Inspector share a single closed-by-default tray", async ({page}) => {
  await page.goto("/iframe.html?id=studio-selectionworkspace--golden-home&viewMode=story");
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
  const scene = page.locator("#teldra-scene-panel");
  const inspector = page.locator("#teldra-object-panel");
  await expect(scene).toBeHidden();
  await expect(inspector).toBeHidden();
  await page.getByRole("button", {name: "Scene", exact: true}).click();
  await expect(scene).toBeVisible();
  await scene.getByRole("list", {name: "Devices", exact: true})
        .getByRole("button", {name: /Living room floor lamp/}).click();
  await expect(scene).toBeHidden();
  await expect(inspector).toBeVisible();
});

test.describe("touch dock", () => {
  test.use({hasTouch: true});
  for (const viewport of [{width: 320, height: 568}, {width: 844, height: 390}]) {
    test("keeps the dock and sheets exclusive at width " + viewport.width, async ({page}) => {
      await page.setViewportSize(viewport);
      await page.goto("/iframe.html?id=studio-selectionworkspace--golden-home&viewMode=story");
      await expect(page.getByTestId("viewport-status")).toHaveText("ready");
      const dock = page.getByRole("group", {name: "Mobile selection actions"});
      await expect(dock).toBeInViewport({ratio: 1});
      await page.getByTestId("mobile-scene-trigger").tap();
      await expect(dock).toBeHidden();
      await page.locator("#teldra-scene-panel").getByRole("list", {name: "Devices", exact: true})
        .getByRole("button", {name: /Living room floor lamp/}).tap();
      await expect(dock).toBeInViewport({ratio: 1});
      await expect(dock.getByRole("button", {name: "Move"})).toHaveCount(0);
      await dock.getByRole("button", {name: "Details"}).tap();
      await expect(page.locator("#teldra-object-panel")).toBeVisible();
      await page.getByTestId("mobile-project-trigger").tap();
      await expect(page.locator("#teldra-object-panel")).toBeHidden();
      await expect(page.locator("#teldra-mobile-project-menu")).toBeVisible();
    });
  }
});
