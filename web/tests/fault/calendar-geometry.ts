import type { Locator, Page } from "@playwright/test";

export async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error(`${String(locator)} has no box`);
  }
  return {
    ...box,
    right: box.x + box.width,
    bottom: box.y + box.height,
    centerY: box.y + box.height / 2,
  };
}

/** The line halfway between the track headers and the calendar's bottom. */
export async function referenceY(page: Page): Promise<number> {
  const host = await boxOf(page.locator(".wt-calendar"));
  const headers = await boxOf(page.locator(".wt-track-headers"));
  return (headers.bottom + host.bottom) / 2;
}

export const DESKTOP_CALENDAR_WIDTH = 1440 + 380 + 7;
