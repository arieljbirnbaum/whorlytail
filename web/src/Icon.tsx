import iconsUrl from "../../design/src/icons.svg?url&no-inline";
import type { IconName } from "../../design/src/icons.ts";

export function Icon(props: {
  readonly name: IconName;
  readonly sizePx: number;
}) {
  return (
    <svg width={props.sizePx} height={props.sizePx} aria-hidden="true">
      <use href={`${iconsUrl}#wt-icon-${props.name}`} />
    </svg>
  );
}
