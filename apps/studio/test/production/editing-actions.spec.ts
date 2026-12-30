import {showTray} from "./workspace-trays";
import {expect,test,type Page} from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// #127: every edit path must be discoverable and exercised end to end in a real browser.
async function openDemo(page:Page,query="?demo=sample"){
 await page.goto("./"+query);await page.getByRole("button",{name:"Try demo",exact:true}).click();
 await expect(page.getByTestId("viewport-status")).toHaveText("ready");
}
const tools=(page:Page)=>page.getByRole("toolbar",{name:"Transform tools",exact:true});
const objects=(page:Page)=>page.getByRole("list",{name:"Building objects",exact:true});
const reopen=async(page:Page,path:string)=>{
 await page.addInitScript(()=>Object.defineProperty(window,"showOpenFilePicker",{value:undefined,configurable:true}));
 await page.reload();const picker=page.waitForEvent("filechooser");await page.getByRole("button",{name:"Open .teldra",exact:true}).click();
 await(await picker).setFiles(path);await expect(page.getByTestId("viewport-status")).toHaveText("ready");
};

test("the Transform toolbar is visible before anything is selected and says what to do",async({page})=>{
 await openDemo(page);
 await page.mouse.click(700,300); // empty backdrop: the demo opens with its lamp selected
 await expect(page.getByTestId("workspace-selection-kind")).toHaveText("Nothing selected");
 await expect(tools(page)).toBeVisible();
 for(const name of ["Move","Rotate","Scale","Duplicate","Delete"])await expect(tools(page).getByRole("button",{name,exact:true})).toBeDisabled();
 await expect(tools(page).getByRole("button",{name:"Add object",exact:true})).toBeEnabled();
 const why=page.getByTestId("transform-unavailable-reason");
 await expect(why).toContainText("Nothing is selected");
 await expect(why).toContainText("Workaround");
 const a11y=await new AxeBuilder({page}).analyze();expect(a11y.violations).toEqual([]);
});

test("select, drag the 3D gizmo, apply, undo, redo, save and reopen keeps one history and exact IFC agreement",async({page},testInfo)=>{
 const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 await openDemo(page,"?demo=sample&e2e=1");
 await showTray(page);
 await objects(page).getByRole("button",{name:/^Chair furniture$/}).click();
 await tools(page).getByRole("button",{name:"Move",exact:true}).click();
 const x=page.getByLabel("Position X (m)",{exact:true});
 await expect(x).toHaveValue("1");
 await page.waitForTimeout(1000); // gizmo attaches after the edit session starts
 const pivot=await page.evaluate(()=>{const e=(window as any).__teldraE2E;const n=e.manifest.nodes.find((n:any)=>n.canonicalId.startsWith("furniture:"));return e.viewport.projectNode(n.nodeKey);});
 expect(pivot).not.toBeNull();
 // The red X axis arrow starts at the object's base, below its projected centre.
 let moved=false;
 for(const dy of [44,40,48,36,52]){
  await page.mouse.move(pivot.clientX-60,pivot.clientY+dy);await page.mouse.down();
  await page.mouse.move(pivot.clientX-120,pivot.clientY+dy,{steps:12});await page.mouse.up();
  if(Number(await x.inputValue())!==1){moved=true;break;}
 }
 expect(moved).toBe(true);
 const draggedX=Number(await x.inputValue());
 await page.getByRole("button",{name:"Apply placement",exact:true}).click();
 const save=page.getByRole("button",{name:"Save project",exact:true});
 await expect(save).toBeEnabled();
 await page.getByRole("button",{name:"Undo",exact:true}).click();
 await expect(save).toBeDisabled();
 await tools(page).getByRole("button",{name:"Move",exact:true}).click();
 await expect(x).toHaveValue("1");await page.keyboard.press("Escape");
 await page.getByRole("button",{name:"Redo",exact:true}).click();
 await expect(save).toBeEnabled();
 const pending=page.waitForEvent("download");await save.click();
 const path=testInfo.outputPath("gizmo-move.teldra");await (await pending).saveAs(path);
 await reopen(page,path);
 await showTray(page);
 await objects(page).getByRole("button",{name:/^Chair furniture$/}).click();
 await tools(page).getByRole("button",{name:"Move",exact:true}).click();
 expect(Number(await x.inputValue())).toBeCloseTo(draggedX,2);
 await page.keyboard.press("Escape");
 expect(errors).toEqual([]);
});

test("Add object: choose a catalog item, it is inserted into IFC and the twin, moved, undone, redone, saved and reopened",async({page},testInfo)=>{
 const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 await openDemo(page);
 await showTray(page);
 const before=await objects(page).getByRole("button").count();
 await tools(page).getByRole("button",{name:"Add object",exact:true}).click();
 const dialog=page.getByRole("dialog",{name:"Add object"});
 await expect(dialog).toBeVisible();
 await expect(dialog.getByText("Seating",{exact:true})).toBeVisible();
 await expect(dialog.getByText(/CC0-1.0/).first()).toBeVisible(); // licence is part of the choice
 await dialog.getByRole("button",{name:/^Add Box chair/}).click();
 const added=objects(page).getByRole("button",{name:/^Box chair furniture$/});
 await expect(page.getByLabel("Position X (m)", {exact:true})).toBeVisible({timeout:180000});
 await showTray(page);
 await expect(added).toBeVisible();
 await expect(added).toHaveAttribute("aria-pressed","true");
 await expect(objects(page).getByRole("button")).toHaveCount(before+1);
 await showTray(page, "Inspector");
 await expect(tools(page).getByRole("button",{name:"Move",exact:true})).toHaveAttribute("aria-pressed","true");
 const x=page.getByLabel("Position X (m)",{exact:true});
 await x.fill("2.5");await page.getByRole("button",{name:"Apply placement",exact:true}).click();
 const save=page.getByRole("button",{name:"Save project",exact:true});
 await expect(save).toBeEnabled();
 await page.getByRole("button",{name:"Undo",exact:true}).click();await page.getByRole("button",{name:"Undo",exact:true}).click();
 await showTray(page);
 await expect(added).toHaveCount(0);await expect(save).toBeDisabled();
 await page.getByRole("button",{name:"Redo",exact:true}).click();await page.getByRole("button",{name:"Redo",exact:true}).click();
 await expect(added).toBeVisible();
 const pending=page.waitForEvent("download");await save.click();
 const path=testInfo.outputPath("added.teldra");await (await pending).saveAs(path);
 await reopen(page,path);
 await showTray(page);
 await expect(added).toBeVisible();
 await added.click();await tools(page).getByRole("button",{name:"Move",exact:true}).click();
 await expect(x).toHaveValue("2.5");
 await page.keyboard.press("Escape");
 // Remove it again, with confirmation.
 await tools(page).getByRole("button",{name:"Delete",exact:true}).click();
 await page.getByRole("alertdialog",{name:"Confirm delete"}).getByRole("button",{name:/^Delete /}).click();
 await showTray(page);
 await expect(added).toHaveCount(0);
 expect(errors).toEqual([]);
});

test("a device-bound fixture explains before any click why it cannot be removed",async({page})=>{
 await openDemo(page);
 await showTray(page);
 await objects(page).getByRole("button",{name:/lamp/i}).first().click();
 const del=tools(page).getByRole("button",{name:"Delete",exact:true});
 await expect(del).toBeDisabled();
 const why=page.getByTestId("lifecycle-blocked-reason");
 await expect(why).toContainText("attached to it");
 await expect(why).toContainText("Remove or re-attach the device first");
 await expect(page.getByRole("alertdialog")).toHaveCount(0);
 await expect(page.getByRole("button",{name:"Save project",exact:true})).toBeDisabled();
});

test("object categories say what is editable and how to access 3D and 2D wall authoring",async({page})=>{
 await openDemo(page);
 await showTray(page);
 const summary=page.getByTestId("object-categories");
 await expect(summary).toContainText("Furniture");
 await expect(summary).toContainText("editable");
 await expect(summary.getByTestId("object-category-wall")).toContainText("editable when IFC dependencies allow");
 await summary.getByRole("button",{name:"Go to wall drafting",exact:true}).click();
 await expect(page.getByRole("button",{name:"Wall draft (2D)",exact:true})).toHaveAttribute("aria-pressed","true");
 await expect(summary).toContainText("New wall for 3D authoring");
});

test("compact layout offers Add object and explains unsupported selections without the floating toolbar",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>Object.defineProperty(window,"showOpenFilePicker",{value:undefined,configurable:true}));
 await openDemo(page);
 await page.getByTestId("mobile-scene-trigger").click();
 await page.getByRole("toolbar",{name:"BIM authoring tools"}).getByRole("button",{name:"Add object",exact:true}).click();
 await expect(page.getByRole("dialog",{name:"Add object"})).toBeVisible();
 await page.getByRole("dialog",{name:"Add object"}).getByRole("button",{name:"Cancel",exact:true}).click();
 await showTray(page);
 await objects(page).getByRole("button",{name:/wall/i}).first().click();
 await page.getByRole("button", {name:"More object actions"}).click();
 await expect(page.getByRole("group",{name:"Selected object actions"}).getByTestId("mobile-transform-unavailable-reason")).toContainText("Workaround");
});
