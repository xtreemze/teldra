import {expect, test} from "@playwright/test";

for (const viewport of [{width:390,height:844},{width:844,height:390},{width:1280,height:800}]) {
  test.describe("Wall tool " + viewport.width, () => {
    test.use({viewport, hasTouch:viewport.width < 1000});
    test("place, resize, cancel removal, delete and undo", async ({page}) => {
      await page.addInitScript(()=>Object.defineProperty(window,"showOpenFilePicker",{value:undefined,configurable:true}));
      await page.goto("./?demo=sample&e2e=1");
      const button = (name:string) => page.getByRole("button",{name,exact:true});
      await button("Try demo").click();
      await expect(page.getByTestId("viewport-status")).toHaveText("ready");
      const editor = page.getByRole("dialog",{name:"3D wall editor"});
      const plane = page.getByTestId("wall-plane");
      const openEdit = async () => {
        if (viewport.width >= 1000) await button("Inspector").click();
        await button("Edit wall").click();
        await expect(button("Review")).toBeEnabled();
      };
      const commit = async (label:string) => {
        await button("Review").click();
        await button(label).click();
        await expect(editor).toHaveCount(0);
        await expect(page.getByTestId("scene-sync")).toHaveAttribute("data-state","in-sync");
      };
      await button("New wall").click();
      await expect(button("Start")).toBeEnabled();
      for (const fraction of [0.32,0.51]) {
        const position = {x:Math.round(viewport.width*fraction),y:Math.round(viewport.height*0.44)};
        if (viewport.width < 1000) await plane.tap({position});
        else await plane.click({position});
      }
      await commit("Apply wall");
      await openEdit();
      await editor.getByLabel("Height (m)").fill("3.1");
      await commit("Apply wall");
      if (viewport.width >= 1000) {
        const pending = page.waitForEvent("download");
        await button("Save project").click();
        const path = test.info().outputPath("wall.teldra");
        await (await pending).saveAs(path);
        await page.reload();
        const picker = page.waitForEvent("filechooser");
        await button("Open .teldra").click();
        await (await picker).setFiles(path);
        await expect(page.getByTestId("viewport-status")).toHaveText("ready");
        await button("Scene").click();
        await page.getByRole("list",{name:"Building objects",exact:true})
          .getByRole("button",{name:/^Wall [A-Za-z0-9_$]{6} wall$/}).click();
        await button("Edit wall").click();
      } else await openEdit();
      await expect(editor.getByLabel("Height (m)")).toHaveValue("3.1");
      await editor.getByRole("button",{name:"Delete",exact:true}).click();
      await button("Review").click();
      await button("Back").click();
      await commit("Delete wall");
      if (viewport.width < 1000) await button("Project").click();
      await button("Undo").click();
      await button("Scene").click();
      await expect(page.getByRole("list",{name:"Building objects",exact:true})
        .getByRole("button",{name:/^Wall [A-Za-z0-9_$]{6} wall$/})).toHaveCount(1);
    });
  });
}
