import iconsUrl from "../../design/src/icons.svg?url&no-inline";
import type { IconName } from "../../design/src/icons.ts";

export function iconHref(name: IconName): string {
  return `${iconsUrl}#wt-icon-${name}`;
}

export function Icon(props: {
  readonly name: IconName;
  readonly sizePx: number;
}) {
  return (
    <svg width={props.sizePx} height={props.sizePx} aria-hidden="true">
      <use href={iconHref(props.name)} />
    </svg>
  );
}
