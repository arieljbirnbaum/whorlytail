export function focusFirstVisible(selectors: readonly string[]): void {
  for (const selector of selectors) {
    const element = document.querySelector<HTMLElement>(selector);
    if (element?.checkVisibility()) {
      element.focus();
      return;
    }
  }
}
