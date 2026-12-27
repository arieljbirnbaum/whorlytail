import { iconHref } from "../Icon.tsx";

/** The glyph is the left jaw; the stylesheet mirrors it for the right. */
export function CaliperJaw(props: { readonly side: "left" | "right" }) {
  return (
    <svg
      className="wt-caliper-jaw"
      data-side={props.side}
      width="5"
      height="16"
      aria-hidden="true"
    >
      <use href={iconHref("caliper-jaw")} />
    </svg>
  );
}
