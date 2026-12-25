import type { Meta, StoryObj } from "@storybook/vue3-vite";
import ReferenceApp from "./ReferenceApp.vue";

const meta = {
  title: "Reference Scenarios",
  component: ReferenceApp,
} satisfies Meta<typeof ReferenceApp>;

export default meta;
type Story = StoryObj<typeof meta>;

const desktop = { value: "desktop", isRotated: false };
const mobile = { value: "mobile", isRotated: false };

export const S01FirstRunBootstrap: Story = {
  name: "S01 First-Run Bootstrap",
  args: {
    scenario: "s01",
    mobile: false,
    nowOffscreen: false,
    modal: "none",
    trayOpen: true,
    markMenuOpen: false,
  },
  globals: { viewport: desktop },
};

export const S02MultiPlanNowHud: Story = {
  name: "S02 Multi-Plan Calendar",
  args: {
    scenario: "s02",
    mobile: false,
    nowOffscreen: false,
    modal: "none",
    trayOpen: true,
    markMenuOpen: false,
  },
  globals: { viewport: desktop },
};

export const S02bNowOffscreen: Story = {
  name: "S02b Now Off-screen",
  args: {
    scenario: "s02b",
    mobile: false,
    nowOffscreen: true,
    modal: "none",
    trayOpen: true,
    markMenuOpen: false,
  },
  globals: { viewport: desktop },
};

export const S03BacklogTray: Story = {
  name: "S03 Backlog Tray & Touch + Menu",
  args: {
    scenario: "s03",
    mobile: false,
    nowOffscreen: false,
    modal: "none",
    trayOpen: true,
    markMenuOpen: false,
  },
  globals: { viewport: desktop },
};

export const S04DesktopFocusPeek: Story = {
  name: "S04 Desktop Focus & Chronograph Peek",
  args: {
    scenario: "s04",
    mobile: false,
    nowOffscreen: false,
    modal: "none",
    trayOpen: false,
    markMenuOpen: false,
  },
  globals: { viewport: desktop },
};

export const S05MobileFocusDrawers: Story = {
  name: "S05 Mobile Focus Symmetric Edge Drawers",
  args: {
    scenario: "s05",
    mobile: true,
    nowOffscreen: false,
    modal: "none",
    trayOpen: false,
    markMenuOpen: false,
  },
  globals: { viewport: mobile },
};

export const S06MobileCalendarTray: Story = {
  name: "S06 Mobile Calendar & Backlog Tray Drawer",
  args: {
    scenario: "s06",
    mobile: true,
    nowOffscreen: true,
    modal: "none",
    trayOpen: true,
    markMenuOpen: false,
  },
  globals: { viewport: mobile },
};

export const S07AutosaveModals: Story = {
  name: "S07 Unified Auto-Save Modals",
  args: {
    scenario: "s07",
    mobile: false,
    nowOffscreen: false,
    modal: "goal",
    trayOpen: true,
    markMenuOpen: false,
  },
  globals: { viewport: desktop },
};

export const S07aGoalDetail: Story = {
  name: "S07a Goal Detail",
  args: {
    scenario: "s07a",
    mobile: false,
    nowOffscreen: false,
    modal: "goal",
    trayOpen: true,
    markMenuOpen: false,
  },
  globals: { viewport: desktop },
};

export const S07bCycleEditor: Story = {
  name: "S07b Cycle Editor",
  args: {
    scenario: "s07b",
    mobile: false,
    nowOffscreen: false,
    modal: "cycle",
    trayOpen: true,
    markMenuOpen: false,
  },
  globals: { viewport: desktop },
};

export const S07cPlanEditor: Story = {
  name: "S07c Plan Editor",
  args: {
    scenario: "s07c",
    mobile: false,
    nowOffscreen: false,
    modal: "plan",
    trayOpen: true,
    markMenuOpen: false,
  },
  globals: { viewport: desktop },
};

export const S08CycleReview: Story = {
  name: "S08 Separate Cycle Review Flow",
  args: {
    scenario: "s08",
    mobile: false,
    nowOffscreen: false,
    modal: "none",
    trayOpen: false,
    markMenuOpen: false,
  },
  globals: { viewport: desktop },
};

export const S09ThemesEmptyFocus: Story = {
  name: "S09 Themes & Empty Focus",
  args: {
    scenario: "s09",
    mobile: false,
    nowOffscreen: false,
    modal: "none",
    trayOpen: false,
    markMenuOpen: false,
  },
  globals: { viewport: desktop },
};

export const S09ThemesEmptyFocusMobile: Story = {
  name: "S09 Themes & Empty Focus · Mobile",
  args: {
    scenario: "s09",
    mobile: true,
    nowOffscreen: false,
    modal: "none",
    trayOpen: false,
    markMenuOpen: false,
  },
  globals: { viewport: mobile },
};

export const S10OfflineAndDelete: Story = {
  name: "S10 Offline Queue & Two-Tier Delete",
  args: {
    scenario: "s10",
    mobile: false,
    nowOffscreen: false,
    modal: "none",
    trayOpen: true,
    markMenuOpen: false,
  },
  globals: { viewport: desktop },
};

export const S10bBlastRadiusDelete: Story = {
  name: "S10b Blast-Radius Delete",
  args: {
    scenario: "s10b",
    mobile: false,
    nowOffscreen: false,
    modal: "delete",
    trayOpen: true,
    markMenuOpen: false,
  },
  globals: { viewport: desktop },
};
