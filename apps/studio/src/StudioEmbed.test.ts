import {expect, it} from "vite-plus/test";
import { trustedStudio } from "./StudioEmbed";
it("accepts only known Weeklane hosts and explicit loopback development",()=>{
  expect(trustedStudio("https://weeklane.2activedesign.com")).toBe(true);
  expect(trustedStudio("https://weeklane.2activedesign.com.example.org")).toBe(false);
  expect(trustedStudio("http://127.0.0.1:5187",true)).toBe(true);
  expect(trustedStudio("http://127.0.0.1:5187",false)).toBe(false);
  expect(trustedStudio("null")).toBe(false);
});
