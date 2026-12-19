import { afterEach, describe, expect, it, vi } from "vitest";
import { feedbackPattern, signalMobileFeedback, signalMobileSound, soundFrequency, stopMobileFeedback } from "./mobile-feedback";

afterEach(() => {
  stopMobileFeedback();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("optional mobile haptics", () => {
  it("defines distinct selection, confirmation and error patterns", () => {
    expect(feedbackPattern("select")).toEqual([10]);
    expect(feedbackPattern("applied")).not.toEqual(feedbackPattern("error"));
  });
  it("has bounded original UI tones and a safe disabled-browser fallback", () => {
    expect(soundFrequency("applied")).toBeGreaterThan(soundFrequency("error"));
    expect(soundFrequency("menu")).toBeGreaterThan(100);
    expect(signalMobileSound("edit", false)).toBe(false);
    expect(signalMobileSound("error", true)).toBe(false);
  });
  it("is safe without browser vibration support", () => {
    expect(signalMobileFeedback("menu")).toBe(false);
  });
});

describe("browser vibration policy", () => {
  function device({coarse = true, reduced = false, accepted = true} = {}) {
    const vibrate = vi.fn(() => accepted);
    vi.stubGlobal("navigator", {vibrate});
    vi.stubGlobal("window", {matchMedia: (query: string) => ({
      matches: query === "(pointer: coarse)" ? coarse : reduced,
    })});
    vi.spyOn(performance, "now").mockReturnValue(100);
    return vibrate;
  }
  it("uses a single brief snap and stops an accepted pattern when disabled", () => {
    const vibrate = device();
    expect(signalMobileFeedback("snap")).toBe(true);
    expect(vibrate).toHaveBeenLastCalledWith([8]);
    expect(signalMobileFeedback("applied")).toBe(true);
    expect(vibrate).toHaveBeenLastCalledWith([12, 45, 12]);
    stopMobileFeedback();
    stopMobileFeedback();
    expect(vibrate.mock.calls).toEqual([[[8]], [[12, 45, 12]], [0]]);
  });
  it("stays quiet for reduced motion, disabled preferences and non-touch devices", () => {
    expect(signalMobileFeedback("snap", false)).toBe(false);
    const reduced = device({reduced: true});
    expect(signalMobileFeedback("applied")).toBe(false);
    expect(reduced).not.toHaveBeenCalled();
    const desktop = device({coarse: false});
    expect(signalMobileFeedback("snap")).toBe(false);
    expect(desktop).not.toHaveBeenCalled();
  });
  it("does not make extra hardware calls after an expired or rejected signal", () => {
    const vibrate = device();
    expect(signalMobileFeedback("snap")).toBe(true);
    vi.mocked(performance.now).mockReturnValue(120);
    stopMobileFeedback();
    expect(vibrate).toHaveBeenCalledTimes(1);
    const rejected = device({accepted: false});
    expect(signalMobileFeedback("snap")).toBe(false);
    stopMobileFeedback();
    expect(rejected).toHaveBeenCalledTimes(1);
  });
});