import type { JSX } from "solid-js";

// The Web adapter supports Studio's Solid 1 runtime and the portable Lit controls.
declare module "solid-js" {
  namespace JSX {
    interface IntrinsicElements {
      "ui-toolbar": JSX.HTMLAttributes<HTMLElement>;
      "ui-toolbar-button": JSX.HTMLAttributes<HTMLElement> & { disabled?: boolean; "focusable-when-disabled"?: "false" };
      "ui-input": JSX.HTMLAttributes<HTMLElement>;
      "ui-toggle": JSX.HTMLAttributes<HTMLElement> & {
        pressed: boolean;
        disabled: boolean;
        "on:pressedchange": (event: CustomEvent<{ value: boolean }>) => void;
      };
      "ui-dialog": JSX.HTMLAttributes<HTMLElement> & {
        open: boolean;
        "on:openchange": (event: CustomEvent<{ value: boolean }>) => void;
      };
      "ui-dialog-content": JSX.HTMLAttributes<HTMLElement> & { "initial-focus": string };
    }
  }
}
