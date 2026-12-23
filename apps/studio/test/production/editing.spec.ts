import {expect,test} from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("Pages demo edits IFC furniture, saves atomically, and reopens with the same pose",async({page},testInfo)=>{
 const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto("./?demo=sample");await page.getByRole("button",{name:"Try demo",exact:true}).click();
 await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
 const chair=()=>page.getByRole("list",{name:"Building objects",exact:true}).getByRole("button",{name:/^Chair/});
 await chair().click();
 const tools=page.getByRole("toolbar",{name:"Transform tools",exact:true});
 await expect(tools).toBeVisible();
 for(const name of ["Move","Rotate","Scale"])await expect(tools.getByRole("button",{name,exact:true})).toBeVisible();
 await expect(tools.getByRole("button",{name:"Move",exact:true})).toHaveAttribute("aria-pressed","false");
 await tools.getByRole("button",{name:"Move",exact:true}).click();
 await expect(tools.getByRole("button",{name:"Move",exact:true})).toHaveAttribute("aria-pressed","true");
 await tools.getByRole("button",{name:"Rotate",exact:true}).click();
 await expect(tools.getByRole("button",{name:"Rotate",exact:true})).toHaveAttribute("aria-pressed","true");
 await expect(tools.getByRole("button",{name:"Move",exact:true})).toHaveAttribute("aria-pressed","false");
 await tools.getByRole("button",{name:"Move",exact:true}).click();
 const x=page.getByLabel("Position X (m)",{exact:true});await expect(x).toHaveValue("1");
 await page.getByLabel("Position snap (m, 0 off)",{exact:true}).fill("0.25");await x.fill("1.76");await page.getByLabel("Rotation (degrees)",{exact:true}).fill("45");
 await page.getByRole("button",{name:"Apply placement",exact:true}).click();
 await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeEnabled();
 await page.getByRole("button",{name:"Undo",exact:true}).click();
 await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
 await page.getByRole("button",{name:"Redo",exact:true}).click();
 const pending=page.waitForEvent("download");await page.getByRole("button",{name:"Save project",exact:true}).click();
 const download=await pending;const path=testInfo.outputPath("edited-demo.teldra");await download.saveAs(path);
 await page.addInitScript(()=>Object.defineProperty(window,"showOpenFilePicker",{value:undefined,configurable:true}));
 await page.reload();const picker=page.waitForEvent("filechooser");await page.getByRole("button",{name:"Open .teldra",exact:true}).click();
 await(await picker).setFiles(path);await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
 await chair().click();await page.getByRole("toolbar",{name:"Transform tools",exact:true}).getByRole("button",{name:"Move",exact:true}).click();
 await expect(x).toHaveValue("1.75");expect(Number(await page.getByLabel("Rotation (degrees)",{exact:true}).inputValue())).toBeCloseTo(45);
 await page.keyboard.press("Escape");await expect(page.getByRole("toolbar",{name:"Transform tools",exact:true}).getByRole("button",{name:"Move",exact:true})).toHaveAttribute("aria-pressed","false");
 expect(errors).toEqual([]);
 const a11y=await new AxeBuilder({page}).analyze();expect(a11y.violations).toEqual([]);
});

test("Transform toolbar explains unsupported selections with a workaround and never offers inert tools",async({page})=>{
 await page.goto("./?demo=sample");await page.getByRole("button",{name:"Try demo",exact:true}).click();
 await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
 const tools=page.getByRole("toolbar",{name:"Transform tools",exact:true});
 await page.getByRole("list",{name:"Building objects",exact:true}).getByRole("button",{name:/wall/i}).first().click();
 await expect(tools).toBeVisible();
 for(const name of ["Move","Rotate","Scale"])await expect(tools.getByRole("button",{name,exact:true})).toBeDisabled();
 const why=page.getByTestId("transform-unavailable-reason");
 await expect(why).toContainText("not yet supported");
 await expect(why).toContainText("Workaround");
 await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
});

test("Pages routes and compact onboarding remain usable without direct file access",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>Object.defineProperty(window,"showOpenFilePicker",{value:undefined,configurable:true}));
 await page.goto("./?demo=sample");await expect(page.getByRole("button",{name:"Open .teldra",exact:true})).toBeEnabled();
 await page.getByRole("button",{name:"Try demo",exact:true}).click();await expect(page.getByTestId("viewport-status")).toHaveText("ready");

 await expect(page.getByText("Save downloads a copy",{exact:true})).toBeHidden();
 await page.getByRole("button",{name:"Project",exact:true}).click();
 await expect(page.getByRole("group",{name:"Mobile project menu"}).getByText("Saving downloads a project copy; it does not overwrite the opened file.",{exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Project",exact:true}).click();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 const a11y=await new AxeBuilder({page}).analyze();expect(a11y.violations).toEqual([]);
});

test("Blender G/R modal keys create canonical IFC edits; S cannot apply a mesh-only scale", async ({page}) => {
 await page.goto("./?demo=sample");
 await page.getByRole("button",{name:"Try demo",exact:true}).click();
 await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
 await page.getByRole("list",{name:"Building objects",exact:true}).getByRole("button",{name:/^Chair/}).click();
 const canvas=page.getByTestId("twin-canvas");
 await canvas.focus();
 await page.keyboard.press("g");
 await page.keyboard.press("x");
 await page.keyboard.type("0.75");
 await expect(page.getByLabel("Position X (m)",{exact:true})).toHaveValue("1.75");
 await page.keyboard.press("Enter");
 await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeEnabled();
 await canvas.focus();
 await page.keyboard.press("r");
 await page.keyboard.press("x");
 await expect(page.getByTestId("transform-shortcut-status")).toContainText("world Z");
 await page.keyboard.press("z");
 await page.keyboard.type("45");
 await expect(page.getByLabel("Rotation (degrees)",{exact:true})).toHaveValue("45");
 await page.keyboard.press("Enter");
 await canvas.focus();
 await page.keyboard.press("s");
 await expect(page.getByTestId("transform-shortcut-status")).toContainText("not available");
 await page.keyboard.press("ControlOrMeta+z");
 await page.keyboard.press("ControlOrMeta+z");
 await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
 await page.keyboard.press("g");
 await page.keyboard.press("z");
 await page.keyboard.press("1");
 await page.keyboard.press("Escape");
 await expect(page.getByTestId("transform-shortcut-status")).toContainText("cancelled");
 await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
});

test("CAD wall draft previews dimensions and exports an intent without mutating the canonical project", async ({page}) => {
  await page.goto("./?demo=sample");
  await page.getByRole("button", {name:"Try demo",exact:true}).click();
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
  await page.getByRole("button",{name:"Wall draft (2D)"}).click();
  const panel = page.getByRole("region",{name:"Wall plan draft"});
  await expect(panel).toBeVisible();
  await panel.getByLabel("Start X (m)").fill("0");
  await panel.getByLabel("End X (m)").fill("4");
  await expect(panel.getByText("Length: 4.000 m")).toBeVisible();
  await expect(panel.getByRole("button",{name:"Apply to IFC (not yet supported)"})).toBeDisabled();
  await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
  const pending = page.waitForEvent("download");
  await panel.getByRole("button",{name:"Export wall draft JSON"}).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe("teldra-wall-draft.json");
  await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
});

test("human review accepts a proposal into an isolated draft without IFC mutation", async ({page}) => {
  await page.goto("./?demo=sample");
  await page.getByRole("button", {name:"Try demo",exact:true}).click();
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
  await page.getByRole("button", {name:"Wall draft (2D)"}).click();
  const panel = page.getByRole("region", {name:"Wall plan draft"});
  const review = panel.getByText("Review imported or agent-proposed wall draft");
  await review.click();
  const input = panel.getByRole("textbox", {name:"Wall draft JSON proposal"});
  const proposal = JSON.stringify({
    format:"teldra-wall-draft-v1",operation:"CreateWall",coordinateFrame:"ifc-world-metres-z-up",
    wall:{start:[1,2],end:[5,2],thicknessMetres:0.2,heightMetres:2.8}
  });
  await input.fill(proposal);
  await panel.getByRole("button", {name:"Preview proposal"}).click();
  await expect(panel.getByTestId("wall-proposal-footprint")).toBeVisible();
  await expect(panel.getByRole("status", {name:"Proposed wall dimensions"})).toContainText("4.000 m");
  await expect(page.getByRole("button", {name:"Save project",exact:true})).toBeDisabled();
  await panel.getByRole("button", {name:"Reject proposal"}).click();
  await expect(panel.getByTestId("wall-proposal-footprint")).toHaveCount(0);
  await input.fill(proposal);
  await panel.getByRole("button", {name:"Preview proposal"}).click();
  await panel.getByRole("button", {name:"Accept into draft"}).click();
  await expect(panel.getByText("Length: 4.000 m")).toBeVisible();
  await expect(panel.getByLabel("Start X (m)")).toHaveValue("1");
  await expect(panel.getByLabel("End X (m)")).toHaveValue("5");
  await expect(page.getByRole("button", {name:"Save project",exact:true})).toBeDisabled();
});

test("wall proposal approval rejects stale preview after canonical history advances", async ({page}) => {
  await page.goto("./?demo=sample");
  await page.getByRole("button", {name:"Try demo",exact:true}).click();
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
  await page.getByRole("list", {name:"Building objects",exact:true})
    .getByRole("button", {name:/^Chair/}).click();
  await page.getByRole("toolbar",{name:"Transform tools",exact:true})
    .getByRole("button",{name:"Move",exact:true}).click();
  const position = page.getByLabel("Position X (m)",{exact:true});
  await position.fill("1.5");
  await page.getByRole("button",{name:"Apply placement",exact:true}).click();
  await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeEnabled();

  const scene = page.getByRole("button",{name:"Scene",exact:true});
  if (await scene.getAttribute("aria-expanded") === "false") await scene.click();
  await page.getByRole("button", {name:"Wall draft (2D)"}).click();
  const panel = page.getByRole("region", {name:"Wall plan draft"});
  await panel.getByText("Review imported or agent-proposed wall draft").click();
  const proposal = JSON.stringify({
    format:"teldra-wall-draft-v1",operation:"CreateWall",coordinateFrame:"ifc-world-metres-z-up",
    wall:{start:[1,2],end:[5,2],thicknessMetres:0.2,heightMetres:2.8}
  });
  await panel.getByRole("textbox", {name:"Wall draft JSON proposal"}).fill(proposal);
  await panel.getByRole("button", {name:"Preview proposal"}).click();
  await expect(panel.getByTestId("wall-proposal-footprint")).toBeVisible();

  // Undo changes canonical revision while leaving the pending human review visible.
  await page.getByRole("button",{name:"Undo",exact:true}).click();
  await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
  await panel.getByRole("button", {name:"Accept into draft"}).click();
  await expect(panel.getByText(/project changed since this wall proposal was previewed/i)).toBeVisible();
  await expect(panel.getByTestId("wall-proposal-footprint")).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
});

test("Bonsai-style wall reference faces preserve canonical IFC geometry on mode switching", async ({page}) => {
  await page.goto("./?demo=sample");
  await page.getByRole("button",{name:"Try demo",exact:true}).click();
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
  await page.getByRole("button",{name:"Wall draft (2D)"}).click();
  const panel = page.getByRole("region",{name:"Wall plan draft"});
  const baselines = panel.getByRole("group",{name:"Wall reference baseline"});
  await baselines.getByRole("button",{name:"Exterior face"}).click();
  await panel.getByLabel("Start X (m)").fill("0");
  await panel.getByLabel("Start Y (m)").fill("0");
  await panel.getByLabel("End X (m)").fill("4");
  await panel.getByLabel("End Y (m)").fill("0");
  await panel.getByLabel("Thickness (m)").fill("0.2");
  await expect(panel.getByTestId("wall-ifc-centreline")).toContainText("(0.000, -0.100) to (4.000, -0.100)");
  await baselines.getByRole("button",{name:"Centreline"}).click();
  await expect(panel.getByTestId("wall-ifc-centreline")).toContainText("(0.000, -0.100) to (4.000, -0.100)");
  await expect(panel.getByLabel("Start Y (m)")).toHaveValue("-0.1");
  await expect(panel.getByRole("button",{name:"Apply to IFC (not yet supported)"})).toBeDisabled();
  await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
});

test("BIM authoring tool palette isolates wall drafting and disables unsupported architectural tools", async ({page}) => {
  await page.goto("./?demo=sample");
  await page.getByRole("button",{name:"Try demo",exact:true}).click();
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
  const tools = page.getByRole("toolbar",{name:"BIM authoring tools"});
  await expect(tools.getByRole("button",{name:"Explore"})).toHaveAttribute("aria-pressed","true");
  for (const name of ["Door (planned)","Window (planned)","Slab (planned)"]) {
    await expect(tools.getByRole("button",{name})).toBeDisabled();
  }
  await tools.getByRole("button",{name:"Wall draft (2D)"}).click();
  await expect(tools.getByRole("button",{name:"Wall draft (2D)"})).toHaveAttribute("aria-pressed","true");
  await expect(page.getByRole("region",{name:"Wall plan draft"})).toBeVisible();
  await tools.getByRole("button",{name:"Explore"}).click();
  await expect(page.getByRole("region",{name:"Wall plan draft"})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
});

test("selected IFC wall exports an explicit EditWall handoff without changing the project", async ({page}) => {
  await page.goto("./?demo=sample");
  await page.getByRole("button",{name:"Try demo",exact:true}).click();
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
  const wall = page.getByRole("list",{name:"Building objects",exact:true})
    .getByRole("button",{name:/wall/i}).first();
  await wall.click();
  const selected = await page.getByTestId("workspace-selected-canonical-id").textContent();
  expect(selected).toBeTruthy();
  await page.getByRole("button",{name:"Wall draft (2D)"}).click();
  const panel = page.getByRole("region",{name:"Wall plan draft"});
  await panel.getByLabel("Start X (m)").fill("1");
  await panel.getByLabel("Start Y (m)").fill("1");
  await panel.getByLabel("End X (m)").fill("4");
  await panel.getByLabel("End Y (m)").fill("1");
  const handoff = panel.getByRole("region",{name:"Selected IFC wall edit handoff"});
  await expect(handoff).toContainText("Selected IFC wall");
  const download = page.waitForEvent("download");
  await handoff.getByRole("button",{name:"Export selected wall edit JSON"}).click();
  expect((await download).suggestedFilename()).toBe("teldra-wall-edit.json");
  await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
});

test("BIM wall endpoint gizmos drag and keyboard-nudge a local draft without editing IFC", async ({page}) => {
  await page.goto("./?demo=sample");
  await page.getByRole("button",{name:"Try demo",exact:true}).click();
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
  await page.getByRole("button",{name:"Wall draft (2D)"}).click();
  const panel = page.getByRole("region",{name:"Wall plan draft"});
  await panel.getByLabel("Angle constraint").selectOption("0");
  await panel.getByLabel("Start X (m)").fill("0");
  await panel.getByLabel("Start Y (m)").fill("0");
  await panel.getByLabel("End X (m)").fill("4");
  await panel.getByLabel("End Y (m)").fill("0");
  const svg = panel.getByRole("img", {name:/Interactive metre-based wall plan/});
  const endHandle = panel.getByTestId("wall-end-handle");
  const handleBox = await endHandle.boundingBox();
  const svgBox = await svg.boundingBox();
  expect(handleBox).not.toBeNull();
  expect(svgBox).not.toBeNull();
  const x = handleBox!.x + handleBox!.width / 2;
  const y = handleBox!.y + handleBox!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + (2 * 32 * svgBox!.width / 640), y, {steps:8});
  await page.mouse.up();
  await expect(panel.getByLabel("End X (m)")).toHaveValue("6");
  await expect(panel.getByTestId("wall-ifc-centreline")).toContainText("(0.000, 0.000) to (6.000, 0.000)");
  const startHandle = panel.getByTestId("wall-start-handle");
  await startHandle.focus();
  await startHandle.press("ArrowRight");
  await expect(panel.getByLabel("Start X (m)")).toHaveValue("0.25");
  await expect(panel.getByTestId("wall-ifc-centreline")).toContainText("(0.250, 0.000) to (6.000, 0.000)");
  await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
  await expect(panel.getByRole("button",{name:"Apply to IFC (not yet supported)"})).toBeDisabled();
});

test("BIM wall centreline translates the whole draft with mouse, keyboard and Escape cancel", async ({page}) => {
  await page.goto("./?demo=sample");
  await page.getByRole("button",{name:"Try demo",exact:true}).click();
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
  await page.getByRole("button",{name:"Wall draft (2D)"}).click();
  const panel = page.getByRole("region",{name:"Wall plan draft"});
  await panel.getByLabel("Angle constraint").selectOption("0");
  await panel.getByLabel("Start X (m)").fill("0");
  await panel.getByLabel("Start Y (m)").fill("0");
  await panel.getByLabel("End X (m)").fill("4");
  await panel.getByLabel("End Y (m)").fill("0");
  const line = panel.getByTestId("wall-translate-handle");
  const bounds = await line.boundingBox();
  const svg = panel.getByRole("img",{name:/Interactive metre-based wall plan/});
  const svgBounds = await svg.boundingBox();
  expect(bounds).not.toBeNull();
  expect(svgBounds).not.toBeNull();
  const x = bounds!.x + bounds!.width / 2;
  const y = bounds!.y + bounds!.height / 2;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x + 32 * svgBounds!.width / 640,y - 16 * svgBounds!.height / 400,{steps:8});
  await page.mouse.up();
  await expect(panel.getByLabel("Start X (m)")).toHaveValue("1");
  await expect(panel.getByLabel("Start Y (m)")).toHaveValue("0.5");
  await expect(panel.getByLabel("End X (m)")).toHaveValue("5");
  await expect(panel.getByLabel("End Y (m)")).toHaveValue("0.5");
  await expect(panel.getByText("Length: 4.000 m")).toBeVisible();
  await line.focus();
  await line.press("ArrowUp");
  await expect(panel.getByLabel("Start Y (m)")).toHaveValue("0.75");
  await expect(panel.getByLabel("End Y (m)")).toHaveValue("0.75");
  const newBounds = await line.boundingBox();
  expect(newBounds).not.toBeNull();
  await page.mouse.move(newBounds!.x+newBounds!.width/2,newBounds!.y+newBounds!.height/2);
  await page.mouse.down();
  await page.mouse.move(newBounds!.x+newBounds!.width/2+32*svgBounds!.width/640,newBounds!.y+newBounds!.height/2,{steps:4});
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(panel.getByLabel("Start X (m)")).toHaveValue("1");
  await expect(panel.getByLabel("End X (m)")).toHaveValue("5");
  await expect(panel.getByLabel("Start Y (m)")).toHaveValue("0.75");
  await expect(panel.getByLabel("End Y (m)")).toHaveValue("0.75");
  await expect(panel.getByTestId("wall-ifc-centreline")).toContainText("(1.000, 0.750) to (5.000, 0.750)");
  await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
  await expect(panel.getByRole("button",{name:"Apply to IFC (not yet supported)"})).toBeDisabled();
});

test("translating an angle-constrained wall preserves the visible direction and restores raw coordinates on cancel", async ({page}) => {
  await page.goto("./?demo=sample");
  await page.getByRole("button",{name:"Try demo",exact:true}).click();
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
  await page.getByRole("button",{name:"Wall draft (2D)"}).click();
  const panel = page.getByRole("region",{name:"Wall plan draft"});
  await panel.getByLabel("Angle constraint").selectOption("90");
  await panel.getByLabel("Start X (m)").fill("0");
  await panel.getByLabel("Start Y (m)").fill("0");
  await panel.getByLabel("End X (m)").fill("4");
  await panel.getByLabel("End Y (m)").fill("1");
  await expect(panel.getByTestId("wall-ifc-centreline")).toContainText("(0.000, 0.000) to (4.123, 0.000)");
  const line = panel.getByTestId("wall-translate-handle");
  const svg = panel.getByRole("img",{name:/Interactive metre-based wall plan/});
  const bounds = (await line.boundingBox())!;
  const svgBounds = (await svg.boundingBox())!;
  const x = bounds.x + bounds.width/2, y = bounds.y + bounds.height/2;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+32*svgBounds.width/640,y,{steps:4});
  await expect(panel.getByTestId("wall-ifc-centreline")).toContainText("(1.000, 0.000) to (5.123, 0.000)");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(panel.getByLabel("End X (m)")).toHaveValue("4");
  await expect(panel.getByLabel("End Y (m)")).toHaveValue("1");
  await expect(panel.getByLabel("Angle constraint")).toHaveValue("90");
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+32*svgBounds.width/640,y,{steps:4});
  await page.mouse.up();
  await expect(panel.getByTestId("wall-ifc-centreline")).toContainText("(1.000, 0.000) to (5.123, 0.000)");
  await expect(panel.getByText("Length: 4.123 m")).toBeVisible();
  await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
});

test("furniture lifecycle: select, duplicate, move, apply, delete, undo, redo, save and reopen", async ({page},testInfo) => {
 const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto("./?demo=sample");await page.getByRole("button",{name:"Try demo",exact:true}).click();
 await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
 const objects=page.getByRole("list",{name:"Building objects",exact:true});
 const chair=objects.getByRole("button",{name:/^Chair furniture$/});
 const copy=objects.getByRole("button",{name:/^Chair \(copy\) furniture$/});
 const save=page.getByRole("button",{name:"Save project",exact:true});
 await chair.click();
 const tools=page.getByRole("toolbar",{name:"Transform tools",exact:true});
 // Duplicate with Shift+D: the copy is selected and Move starts.
 await page.getByTestId("twin-canvas").focus();
 await page.keyboard.press("Shift+D");
 await expect(copy).toBeVisible();
 await expect(copy).toHaveAttribute("aria-pressed","true");
 await expect(tools.getByRole("button",{name:"Move",exact:true})).toHaveAttribute("aria-pressed","true");
 await expect(page.getByTestId("workspace-selected-canonical-id")).not.toHaveText("chair");
 const x=page.getByLabel("Position X (m)",{exact:true});
 await expect(x).toHaveValue("1.5");
 await x.fill("3");
 await page.getByRole("button",{name:"Apply placement",exact:true}).click();
 await expect(save).toBeEnabled();
 // The original did not move.
 await chair.click();
 await tools.getByRole("button",{name:"Move",exact:true}).click();
 await expect(x).toHaveValue("1");
 await page.keyboard.press("Escape");
 // Delete the copy with confirmation.
 await copy.click();
 await tools.getByRole("button",{name:"Delete",exact:true}).click();
 const confirm=page.getByRole("alertdialog",{name:"Confirm delete"});
 await expect(confirm).toBeVisible();
 await confirm.getByRole("button",{name:"Cancel",exact:true}).click();
 await expect(copy).toBeVisible();
 await tools.getByRole("button",{name:"Delete",exact:true}).click();
 await page.getByRole("alertdialog",{name:"Confirm delete"}).getByRole("button",{name:/^Delete Chair/}).click();
 await expect(copy).toHaveCount(0);
 // Undo restores it with its placement; redo removes it again.
 await page.getByRole("button",{name:"Undo",exact:true}).click();
 await expect(copy).toBeVisible();
 await page.getByRole("button",{name:"Redo",exact:true}).click();
 await expect(copy).toHaveCount(0);
 await page.getByRole("button",{name:"Undo",exact:true}).click();
 await expect(copy).toBeVisible();
 // Save, reopen: the copy, with its moved pose, is canonical in the saved project.
 const pending=page.waitForEvent("download");await save.click();
 const path=testInfo.outputPath("lifecycle.teldra");await (await pending).saveAs(path);
 await page.addInitScript(()=>Object.defineProperty(window,"showOpenFilePicker",{value:undefined,configurable:true}));
 await page.reload();const picker=page.waitForEvent("filechooser");await page.getByRole("button",{name:"Open .teldra",exact:true}).click();
 await(await picker).setFiles(path);await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
 await expect(chair).toBeVisible();
 await expect(copy).toBeVisible();
 await copy.click();
 await tools.getByRole("button",{name:"Move",exact:true}).click();
 await expect(x).toHaveValue("3");
 await page.keyboard.press("Escape");
 // Delete the original, save, reopen: it stays gone.
 await chair.click();
 await tools.getByRole("button",{name:"Delete",exact:true}).click();
 await page.getByRole("alertdialog",{name:"Confirm delete"}).getByRole("button",{name:/^Delete Chair/}).click();
 await expect(chair).toHaveCount(0);
 const second=page.waitForEvent("download");await save.click();
 const path2=testInfo.outputPath("lifecycle2.teldra");await (await second).saveAs(path2);
 await page.reload();const picker2=page.waitForEvent("filechooser");await page.getByRole("button",{name:"Open .teldra",exact:true}).click();
 await(await picker2).setFiles(path2);await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
 await expect(chair).toHaveCount(0);
 await expect(copy).toBeVisible();
 expect(errors).toEqual([]);
});

test("a device-bound fixture cannot be deleted by keyboard either: the veto is explained and nothing changes", async ({page}) => {
 await page.goto("./?demo=sample");await page.getByRole("button",{name:"Try demo",exact:true}).click();
 await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
 const objects=page.getByRole("list",{name:"Building objects",exact:true});
 await objects.getByRole("button",{name:/lamp/i}).first().click();
 await page.getByTestId("twin-canvas").focus();
 await page.keyboard.press("Delete");
 await expect(page.getByRole("alertdialog")).toHaveCount(0);
 await expect(page.getByTestId("transform-shortcut-status")).toContainText("attached to it");
 await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
});

test("scene regeneration on the sample: the render set follows IFC without inventing geometry the IFC does not have, and never goes stale", async ({page},testInfo) => {
 // The sample's chair is a placement-only IFC element (no IFC-authored geometry); its mesh comes from the baked GLB. Regeneration
 // must leave baked meshes alone and must not fabricate a mesh for a copy that has nothing to tessellate. Mesh-level lifecycle on
 // IFC that does carry geometry is covered by furniture-lifecycle-21d.spec.ts and the Babylon/NullEngine tests.
 const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto("./?demo=sample&e2e=1");await page.getByRole("button",{name:"Try demo",exact:true}).click();
 await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
 const objects=page.getByRole("list",{name:"Building objects",exact:true});
 const chair=objects.getByRole("button",{name:/^Chair furniture$/});
 const copy=objects.getByRole("button",{name:/^Chair \(copy\) furniture$/});
 const tools=page.getByRole("toolbar",{name:"Transform tools",exact:true});
 const sync=page.getByTestId("scene-sync");
 const probe=(canonicalId:string)=>page.evaluate((id)=>{
  const e2e=(window as any).__teldraE2E;const ref=e2e.controller.twin.building.refs.find((r:any)=>r.id===id);
  if(!ref)return {ref:false,point:null};
  const point=e2e.viewport.projectNode(`ifc:${ref.ifcGlobalId}:body`)??e2e.viewport.projectNode(`ifc:${ref.ifcGlobalId}:body:0`);
  return {ref:true,point};
 },canonicalId);
 const settled=async()=>{await expect(sync).toHaveAttribute("data-state","in-sync");
  await expect.poll(async()=>(await sync.getAttribute("data-model-revision"))===(await sync.getAttribute("data-rendered-revision"))).toBe(true);};
 await chair.click();
 const chairId=(await page.getByTestId("workspace-selected-canonical-id").textContent())!.trim();
 expect((await probe(chairId)).point).not.toBeNull();
 await page.getByTestId("twin-canvas").focus();
 await page.keyboard.press("Shift+D");
 await expect(copy).toBeVisible();await settled();
 const copyId=(await page.getByTestId("workspace-selected-canonical-id").textContent())!.trim();
 expect((await probe(copyId)).ref).toBe(true);
 expect((await probe(copyId)).point).toBeNull(); // nothing to tessellate: no invented mesh
 expect((await probe(chairId)).point).not.toBeNull(); // the baked original is untouched
 await expect(page.getByTestId("scene-stale")).toHaveCount(0);
 const x=page.getByLabel("Position X (m)",{exact:true});
 await x.fill("3");await page.getByRole("button",{name:"Apply placement",exact:true}).click();
 await copy.click();
 await tools.getByRole("button",{name:"Delete",exact:true}).click();
 await page.getByRole("alertdialog",{name:"Confirm delete"}).getByRole("button",{name:/^Delete Chair/}).click();
 await expect(copy).toHaveCount(0);await settled();
 expect((await probe(chairId)).point).not.toBeNull();
 await page.getByRole("button",{name:"Undo",exact:true}).click();await expect(copy).toBeVisible();await settled();
 await page.getByRole("button",{name:"Redo",exact:true}).click();await expect(copy).toHaveCount(0);await settled();
 await page.getByRole("button",{name:"Undo",exact:true}).click();await settled();
 const pending=page.waitForEvent("download");await page.getByRole("button",{name:"Save project",exact:true}).click();
 const path=testInfo.outputPath("regen.teldra");await (await pending).saveAs(path);
 await page.addInitScript(()=>Object.defineProperty(window,"showOpenFilePicker",{value:undefined,configurable:true}));
 await page.reload();const picker=page.waitForEvent("filechooser");await page.getByRole("button",{name:"Open .teldra",exact:true}).click();
 await(await picker).setFiles(path);await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
 await expect(copy).toBeVisible();
 await expect(page.getByTestId("scene-stale")).toHaveCount(0);
 expect((await probe(chairId)).point).not.toBeNull();
 await copy.click();await tools.getByRole("button",{name:"Move",exact:true}).click();
 await expect(x).toHaveValue("3");
 expect(errors).toEqual([]);
});
