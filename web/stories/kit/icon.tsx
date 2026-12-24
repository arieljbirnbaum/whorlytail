import type { IconName } from "../../src/design/icons";

export function Icon(props: {
  name: IconName;
  sizePx: number;
  className: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={props.sizePx}
      height={props.sizePx}
      aria-hidden="true"
      className={props.className}
    >
      <use href={`#wt-icon-${props.name}`} />
    </svg>
  );
}
