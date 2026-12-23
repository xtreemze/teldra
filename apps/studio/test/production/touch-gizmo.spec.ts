import {expect,test,type CDPSession,type Page} from "@playwright/test";

// #127: touch-simulated certification of select -> drag gizmo -> apply -> undo. Real touch hardware is certified separately.
test.use({hasTouch:true,isMobile:false});

async function touchDrag(cdp:CDPSession,from:{x:number;y:number},to:{x:number;y:number},steps=12){
 await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{...from,id:1}]});
 for(let i=1;i<=steps;i++)await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:from.x+(to.x-from.x)*i/steps,y:from.y+(to.y-from.y)*i/steps,id:1}]});
 await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
}
const pointerTypes=(page:Page)=>page.evaluate(()=>(window as any).__pointerTypes as string[]);

test("touch: select, drag the 3D gizmo with a finger, apply, undo",async({page})=>{
 const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 await page.addInitScript(()=>{(window as any).__pointerTypes=[];
  addEventListener("pointerdown",e=>(window as any).__pointerTypes.push(e.pointerType),true);});
 await page.goto("./?demo=sample&e2e=1");await page.getByRole("button",{name:"Try demo",exact:true}).click();
 await expect(page.getByTestId("viewport-status")).toHaveText("ready");
 await page.getByRole("list",{name:"Building objects",exact:true}).getByRole("button",{name:/^Chair furniture$/}).click();
 const tools=page.getByRole("toolbar",{name:"Transform tools",exact:true});
 await tools.getByRole("button",{name:"Move",exact:true}).click();
 const x=page.getByLabel("Position X (m)",{exact:true});
 await expect(x).toHaveValue("1");
 await page.waitForTimeout(1000); // gizmo attaches after the edit session starts
 const pivot=await page.evaluate(()=>{const e=(window as any).__teldraE2E;const n=e.manifest.nodes.find((n:any)=>n.canonicalId.startsWith("furniture:"));return e.viewport.projectNode(n.nodeKey);});
 expect(pivot).not.toBeNull();
 await page.evaluate(()=>{(window as any).__pointerTypes.length=0;}); // only the gizmo drag below is counted
 const cdp=await page.context().newCDPSession(page);
 let moved=false;
 for(const dy of [44,40,48,36,52,32,56]){
  await touchDrag(cdp,{x:pivot.clientX-60,y:pivot.clientY+dy},{x:pivot.clientX-120,y:pivot.clientY+dy});
  if(Number(await x.inputValue())!==1){moved=true;break;}
 }
 expect(moved).toBe(true);
 const types=await pointerTypes(page);
 expect(types.length).toBeGreaterThan(0);
 expect(new Set(types)).toEqual(new Set(["touch"]));
 await page.getByRole("button",{name:"Apply placement",exact:true}).click();
 const save=page.getByRole("button",{name:"Save project",exact:true});
 await expect(save).toBeEnabled();
 await page.getByRole("button",{name:"Undo",exact:true}).click();
 await expect(save).toBeDisabled();
 await tools.getByRole("button",{name:"Move",exact:true}).click();
 await expect(x).toHaveValue("1");
 expect(errors).toEqual([]);
});

test("compact viewport tap exposes Move and Rotate without opening the scene or inspector", async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto("./?demo=sample&e2e=1");
  await page.getByRole("button", {name: "Try demo", exact: true}).tap();
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");

  const chair = await page.evaluate(() => {
    const {manifest, viewport} = (window as any).__teldraE2E;
    const node = manifest.nodes.find((entry: {canonicalId: string}) => entry.canonicalId.startsWith("furniture:"));
    return viewport.projectNode(node.nodeKey) as {clientX: number; clientY: number} | null;
  });
  expect(chair).not.toBeNull();
  await page.touchscreen.tap(chair!.clientX, chair!.clientY);
  const actions = page.getByRole("group", {name: "Mobile selection actions"});
  await expect(actions).toContainText("Chair");
  await expect(page.locator("#teldra-scene-panel")).toBeHidden();
  await expect(page.locator("#teldra-object-panel")).toBeHidden();
  await expect(actions.getByRole("button", {name: "Rotate", exact: true})).toBeEnabled();
  await actions.getByRole("button", {name: "Move", exact: true}).tap();
  const toolbar = page.getByRole("group", {name: "Touch editing mode"});
  await expect(toolbar.getByRole("button", {name: "Move", exact: true})).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#teldra-object-panel")).toBeHidden();

  // An unrelated contact during explicit editing may navigate, but cannot
  // select a different object or throw away the staged transform.
  const background = await page.getByTestId("twin-canvas").evaluate(canvas => {
    const {viewport} = (window as any).__teldraE2E;
    const rect = canvas.getBoundingClientRect();
    for (const [xRatio, yRatio] of [[.15,.42],[.85,.42],[.15,.28],[.85,.28]]) {
      const x = rect.left + rect.width * xRatio;
      const y = rect.top + rect.height * yRatio;
      if (document.elementFromPoint(x, y) === canvas && !viewport.pick(x, y)) return {x, y};
    }
    return null;
  });
  expect(background).not.toBeNull();
  await page.touchscreen.tap(background!.x, background!.y);
  await expect(toolbar).toBeVisible();
  await toolbar.getByRole("button", {name: "Rotate", exact: true}).tap();
  await expect(toolbar.getByRole("button", {name: "Rotate", exact: true})).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("group", {name: "Touch transform actions"})
    .getByRole("button", {name: "Cancel", exact: true}).tap();
  await expect(actions).toContainText("Chair");
  await page.getByRole("button", {name: "Project", exact: true}).tap();
  await expect(page.getByRole("group", {name: "Mobile project menu"})
    .getByRole("button", {name: "Save project", exact: true})).toBeDisabled();
});
