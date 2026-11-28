import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { createSignal } from "solid-js";
import { AddObjectDialog } from "./AddObjectDialog";
import { starterCatalog } from "./starterCatalog";
import "./StudioSelectionWorkspace.css";

function Harness(props: { blockedReason?: string }) {
  const [added, setAdded] = createSignal("none");
  return <main class="teldra-studio-selection-workspace" style={{ background: "#17212d", "min-height": "40rem" }}>
    <AddObjectDialog catalog={starterCatalog} blockedReason={props.blockedReason} onAdd={item => setAdded(item.id)} onCancel={() => setAdded("cancelled")} />
    <output data-testid="add-result">{added()}</output>
  </main>;
}
const meta = { title: "Studio/AddObjectDialog", component: Harness } satisfies Meta<typeof Harness>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Catalog: Story = {};
export const Blocked: Story = { args: { blockedReason: "This project's IFC editor cannot insert catalog furniture." } };
