import { expect, test } from "@playwright/test";

test("failed, overlapping and disposed loads leave no published scene", async ({page}) => {
  await page.goto("/iframe.html?id=studio-rendererlifecycle--failure-and-disposal");
  await expect(page.getByTestId("lifecycle-result")).toHaveText(JSON.stringify({
    overlap: "rejected", failed: "rejected", repeated: "rejected", meshParts: 0,
    layers: 0, disposed: "rejected",
  }));
});

test("init faults are deterministic and a synthetic context loss recovers without changing identity", async ({page}) => {
  const errors: string[] = [];
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/iframe.html?id=studio-rendererlifecycle--initialization-faults-and-synthetic-loss&viewMode=story");
  const output = page.getByTestId("recovery-result");
  await expect(output).not.toHaveText("pending", {timeout: 30000});
  const text = await output.innerText();
  expect(text.startsWith("error:"), text).toBe(false);
  const report = JSON.parse(text);
  await test.info().attach("renderer-recovery", {body: text, contentType: "application/json"});
  if (process.env.TELDRA_REQUIRE_WEBGPU === "1") expect(report.backend).toBe("webgpu");
  // A programming error is never converted into a WebGL fallback.
  expect(report.programmingFault).toContain("Injected programming error");
  expect(report.fallback).toEqual({backend: "webgl", from: "webgpu", hasReason: true});
  expect(report.noFallbackTier).toContain("adapter");
  expect(report.stateAfterLoad).toBe("ready");
  expect(report.lossInjected).toBe(true);
  expect(report.recovered).toBe(true);
  expect(report.stateAfterRecovery).toBe("ready");
  expect(report.identity.manifestUnchanged).toBe(true);
  expect(report.identity.pickedBefore).toBe("wall:fixture");
  expect(report.identity.pickedAfter).toBe("wall:fixture");
  expect(report.framebufferReadable).toBe(true);
  expect(report.stoppedStates).toEqual(["stopped", "stopped"]);
  expect(report.resumed).toBe("ready");
  expect(report.disposed).toBe("disposed");
  const lost = report.events.filter((e: {to: string}) => e.to === "recovering");
  expect(lost).toHaveLength(2);
  expect(lost.every((e: {synthetic: boolean}) => e.synthetic)).toBe(true);
  expect(errors.filter(e => /validation|GPUValidationError/i.test(e))).toEqual([]);
});
