import {expect,test} from "@playwright/test";

// #127 follow-up: the top-left AI-agent / WebMCP notices must never cover the viewport's view controls.
type Box={x:number;y:number;width:number;height:number};
const overlaps=(a:Box,b:Box)=>a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height;

for(const [name,width,height] of [["desktop",1440,1000],["laptop",1024,768],["tablet",800,900],["compact",390,844]] as const){
 test(`agent and WebMCP notices do not overlap the view controls (${name}, e2e=1)`,async({page})=>{
  await page.setViewportSize({width,height});
  await page.goto("./?demo=sample&e2e=1");await page.getByRole("button",{name:"Try demo",exact:true}).click();
  await expect(page.getByTestId("viewport-status")).toHaveText("ready");
  const strip=page.locator(".teldra-browser-studio__file");
  const controls=page.locator(".teldra-view-controls :is(.teldra-view-controls__bar,button,summary,select,.teldra-orientation)");
  const notices=await strip.isVisible()?await strip.locator("label, small, span, strong").all():[];
  const controlBoxes:Box[]=[];
  for(const handle of await controls.all())if(await handle.isVisible())controlBoxes.push((await handle.boundingBox())!);
  if(await strip.isVisible()){expect(controlBoxes.length).toBeGreaterThan(0);expect(notices.length).toBeGreaterThan(0);}
  for(const notice of [strip,...notices]){
   if(!await notice.isVisible())continue;
   const box=(await notice.boundingBox())!;
   for(const control of controlBoxes)expect(overlaps(box,control),`${await notice.textContent()} ${JSON.stringify(box)} vs ${JSON.stringify(control)}`).toBe(false);
  }
 });
}
