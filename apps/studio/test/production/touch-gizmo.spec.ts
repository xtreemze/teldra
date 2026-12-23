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
 await page.getByRole("button", {name: "Edit mode", exact: true}).click();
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
