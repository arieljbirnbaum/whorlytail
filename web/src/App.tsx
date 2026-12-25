import { useEffect, useState } from "react";
import { CalendarViewport } from "./calendar/CalendarViewport.tsx";

export function App(props: { readonly nowMs: number }) {
  const [nowMs, setNowMs] = useState(props.nowMs);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div className="wt-app">
      <header className="wt-topbar">Whorlytail</header>
      <CalendarViewport nowMs={nowMs} />
    </div>
  );
}
