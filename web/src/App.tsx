import { CalendarViewport } from "./calendar/CalendarViewport.tsx";

export function App(props: { readonly nowMs: number }) {
  return (
    <div className="wt-app">
      <header className="wt-topbar">Whorlytail</header>
      <CalendarViewport nowMs={props.nowMs} />
    </div>
  );
}
