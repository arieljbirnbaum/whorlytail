import type { Meta, StoryObj } from "@storybook/react-vite";
import { PrimitivesCanvas } from "./primitives";

const meta: Meta<typeof PrimitivesCanvas> = {
  title: "Design System/Primitives & Tokens",
  component: PrimitivesCanvas,
};

export default meta;

type Story = StoryObj<typeof PrimitivesCanvas>;

export const Catalog: Story = {};
