type JawSide = "left" | "right";

const JAW_PATHS: Readonly<Record<JawSide, string>> = {
  left: "M5 0V16H.8Q2.4 13.6 2.4 11V5Q2.4 2.4 .8 0Z",
  right: "M0 0V16H4.2Q2.6 13.6 2.6 11V5Q2.6 2.4 4.2 0Z",
};

/** 2.6px thick along the pill, with tips that flare away from it. */
export function CaliperJaw(props: { readonly side: JawSide }) {
  return (
    <svg
      className="wt-caliper-jaw"
      data-side={props.side}
      viewBox="0 0 5 16"
      width="5"
      height="16"
      aria-hidden="true"
    >
      <path d={JAW_PATHS[props.side]} fill="currentColor" />
    </svg>
  );
}
