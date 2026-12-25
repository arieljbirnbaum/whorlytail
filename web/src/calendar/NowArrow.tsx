export function NowArrow(props: { readonly direction: "up" | "down" }) {
  return (
    <svg
      className="wt-now-arrow"
      data-dir={props.direction}
      viewBox="0 0 16 16"
      width="22"
      height="22"
      aria-hidden="true"
    >
      <path
        d="M8 2.2c.45 0 .88.2 1.18.56l4.15 4.85c.57.67.1 1.69-.78 1.69h-2.1v3.3c0 .88-.72 1.6-1.6 1.6h-1.7c-.88 0-1.6-.72-1.6-1.6V9.3h-2.1c-.88 0-1.35-1.02-.78-1.69l4.15-4.85c.3-.36.73-.56 1.18-.56Z"
        fill="currentColor"
      />
    </svg>
  );
}
