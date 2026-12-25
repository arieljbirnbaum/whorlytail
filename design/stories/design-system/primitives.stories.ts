import type { Meta, StoryObj } from "@storybook/vue3-vite";
import PrimitivesCanvas from "./PrimitivesCanvas.vue";

const meta = {
  title: "Design System/Primitives & Tokens",
  component: PrimitivesCanvas,
} satisfies Meta<typeof PrimitivesCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Catalog: Story = {};
