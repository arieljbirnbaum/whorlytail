import type { Meta, StoryObj } from "@storybook/react-vite";
import { ReferenceApp } from "./reference-app";

const meta: Meta<typeof ReferenceApp> = {
  title: "Reference Scenarios",
  component: ReferenceApp,
};

export default meta;

type Story = StoryObj<typeof ReferenceApp>;

export const S01FirstRunBootstrap: Story = {
  name: "S01 First-Run Bootstrap",
  args: { scenario: "s01", mobile: false },
  globals: { viewport: { value: "desktop", isRotated: false } },
};

export const S02MultiPlanNowHud: Story = {
  name: "S02 Multi-Plan Calendar & Off-Screen Now HUD",
  args: { scenario: "s02", mobile: false },
  globals: { viewport: { value: "desktop", isRotated: false } },
};

export const S03BacklogTray: Story = {
  name: "S03 Backlog Tray & Touch + Menu",
  args: { scenario: "s03", mobile: false },
  globals: { viewport: { value: "desktop", isRotated: false } },
};

export const S04DesktopFocusPeek: Story = {
  name: "S04 Desktop Focus & Chronograph Peek",
  args: { scenario: "s04", mobile: false },
  globals: { viewport: { value: "desktop", isRotated: false } },
};

export const S05MobileFocusDrawers: Story = {
  name: "S05 Mobile Focus Symmetric Edge Drawers",
  args: { scenario: "s05", mobile: true },
  globals: { viewport: { value: "mobile", isRotated: false } },
};

export const S06MobileCalendarTray: Story = {
  name: "S06 Mobile Calendar & Backlog Tray Drawer",
  args: { scenario: "s06", mobile: true },
  globals: { viewport: { value: "mobile", isRotated: false } },
};

export const S07AutosaveModals: Story = {
  name: "S07 Unified Auto-Save Modals",
  args: { scenario: "s07", mobile: false },
  globals: { viewport: { value: "desktop", isRotated: false } },
};

export const S08CycleReview: Story = {
  name: "S08 Separate Cycle Review Flow",
  args: { scenario: "s08", mobile: false },
  globals: { viewport: { value: "desktop", isRotated: false } },
};

export const S09PandaThemesEmptyFocus: Story = {
  name: "S09 Panda Menu, Themes & Empty Focus",
  args: { scenario: "s09", mobile: false },
  globals: { viewport: { value: "desktop", isRotated: false } },
};

export const S09PandaThemesEmptyFocusMobile: Story = {
  name: "S09 Panda Menu, Themes & Empty Focus · Mobile",
  args: { scenario: "s09", mobile: true },
  globals: { viewport: { value: "mobile", isRotated: false } },
};

export const S10OfflineAndDelete: Story = {
  name: "S10 Offline Queue & Two-Tier Delete",
  args: { scenario: "s10", mobile: false },
  globals: { viewport: { value: "desktop", isRotated: false } },
};
