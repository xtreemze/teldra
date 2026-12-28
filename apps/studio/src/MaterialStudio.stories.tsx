import { finishTools } from "@teldra/runtime-babylon";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { MaterialStudio } from "./MaterialStudio";

function FinishStory() {
	return (
		<div style={{ width: "min(360px,100%)" }}>
			<MaterialStudio
				id="sample"
				api={{ ...finishTools, read: () => null, apply: () => {} }}
			/>
		</div>
	);
}
const meta = {
	title: "Studio/Material Studio",
	component: FinishStory,
} satisfies Meta<typeof FinishStory>;
export default meta;
export const Compact: StoryObj<typeof meta> = {};
