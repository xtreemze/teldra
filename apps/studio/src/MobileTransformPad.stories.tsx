import {createSignal} from "solid-js";
import type {Meta, StoryObj} from "storybook-solidjs-vite";
import type {FurnitureGeometryScale, FurnitureWorldPose} from "@teldra/application";
import {MobileTransformPad} from "./MobileTransformPad";

function Harness(props: {mode: "translate" | "rotate" | "scale"; startExpanded?: boolean}) {
  const [mode, setMode] = createSignal(props.mode);
  const [pose, setPose] = createSignal<FurnitureWorldPose>({position: [1, 2, 3], yawRadians: 0});
  const [scale, setScale] = createSignal<FurnitureGeometryScale>([1, 1, 1]);
  return <div style={{position: "relative", width: "min(390px, 100vw)", height: "min(700px, 100dvh)", background: "#14202b", color: "#e7edf4"}}>
    <output data-testid="mobile-transform-pose">{JSON.stringify(pose())}</output>
    <output data-testid="mobile-transform-scale">{JSON.stringify(scale())}</output>
    <MobileTransformPad mode={mode()} onModeChange={setMode} scaleAvailable={true} startExpanded={props.startExpanded ?? false} pose={pose} scale={scale} onPreview={setPose} onScalePreview={setScale}
      translationSnap={0.05} rotationSnap={Math.PI / 12}
      onApply={() => {}} onCancel={() => {setPose({position: [1, 2, 3], yawRadians: 0}); setScale([1, 1, 1]);}} />
  </div>;
}
const meta = {title: "Studio/MobileTransformPad", component: Harness,
  parameters: {layout: "fullscreen", viewport: {defaultViewport: "mobile1"}}} satisfies Meta<typeof Harness>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Move: Story = {args: {mode: "translate", startExpanded: true}};
export const Rotate: Story = {args: {mode: "rotate", startExpanded: true}};
export const Scale: Story = {args: {mode: "scale", startExpanded: true}};
export const Collapsed: Story = {args: {mode: "translate", startExpanded: false}};
