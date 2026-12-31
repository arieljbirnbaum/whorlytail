import { useEffect, useLayoutEffect, useRef } from "react";

type Layer = { readonly dismiss: () => void };

const layers: Layer[] = [];

function onKeyDown(event: KeyboardEvent): void {
  const top = layers.at(-1);
  if (
    top === undefined ||
    event.key !== "Escape" ||
    event.defaultPrevented ||
    event.isComposing ||
    document.querySelector("dialog:modal, [popover]:popover-open") !== null
  ) {
    return;
  }
  event.preventDefault();
  top.dismiss();
}

function pushLayer(dismiss: () => void): () => void {
  const layer: Layer = { dismiss };
  if (layers.length === 0) {
    window.addEventListener("keydown", onKeyDown);
  }
  layers.push(layer);
  return () => {
    layers.splice(layers.indexOf(layer), 1);
    if (layers.length === 0) {
      window.removeEventListener("keydown", onKeyDown);
    }
  };
}

/** Escape dismisses the layer opened last. */
export function useEscape(dismiss: () => void): void {
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;
  useEffect(
    () =>
      pushLayer(() => {
        dismissRef.current();
      }),
    [],
  );
}

/** Joins the stack while `isActive`, above the layers already open. */
export function useEscapeWhile(isActive: boolean, dismiss: () => void): void {
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;
  useLayoutEffect(() => {
    if (!isActive) {
      return;
    }
    return pushLayer(() => {
      dismissRef.current();
    });
  }, [isActive]);
}
