import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  applyTheme,
  DEFAULT_THEME,
  type PlanAccentId,
  THEMES,
  type ThemeId,
} from "../../src/design/tokens";
import { Icon } from "../kit/icon";
import "../kit/kit.css";
import { logEntries, plansFor, tracksFor, trayGoals } from "./fixtures";
import {
  accentBg,
  accentVar,
  type GoalFixture,
  type GoalState,
  type LogEntry,
  nextState,
  type PlanFixture,
  type PlanVisibility,
  type ScenarioId,
  type Surface,
  stateIcon,
  type ToastState,
} from "./model";

const PLAN_IDS: ReadonlyArray<PlanAccentId> = [
  "teal",
  "emerald",
  "cobalt",
  "plum",
  "berry",
  "amber",
  "terracotta",
  "slate",
];

function readDocumentTheme(): ThemeId {
  const value = document.documentElement.getAttribute("data-theme");
  if (value === "bamboo" || value === "cobalt" || value === "peacock") {
    return value;
  }
  return DEFAULT_THEME;
}

function subscribeDocumentTheme(onStoreChange: () => void): () => void {
  const observer = new MutationObserver(onStoreChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  return () => {
    observer.disconnect();
  };
}

export function ReferenceApp(props: { scenario: ScenarioId; mobile: boolean }) {
  const mobile = props.mobile;
  const scenario = props.scenario;
  const calendarRef = useRef<HTMLDivElement>(null);
  const nowOffset = 520;

  const theme = useSyncExternalStore(
    subscribeDocumentTheme,
    readDocumentTheme,
    readDocumentTheme,
  );
  const [surface, setSurface] = useState<Surface>(
    scenario === "s04" || scenario === "s05" || scenario === "s09"
      ? scenario === "s04"
        ? "calendar"
        : "focus"
      : "calendar",
  );
  const [reviewFrom, setReviewFrom] = useState<Surface>("focus");
  const [plansOpen, setPlansOpen] = useState(false);
  const [pandaOpen, setPandaOpen] = useState(false);
  const [plans, setPlans] = useState<ReadonlyArray<PlanFixture>>(
    plansFor(scenario),
  );
  const [goals, setGoals] = useState<ReadonlyArray<GoalFixture>>(
    trayGoals(scenario),
  );
  const [query, setQuery] = useState("");
  const [plusOpen, setPlusOpen] = useState(false);
  const [beaconPlus, setBeaconPlus] = useState(scenario === "s01");
  const [beaconCalendar, setBeaconCalendar] = useState(scenario === "s09");
  const [nowHud, setNowHud] = useState<"hidden" | "above" | "below">("hidden");
  const [trayOpen, setTrayOpen] = useState(!mobile);
  const [logOpen, setLogOpen] = useState(
    !mobile && (scenario === "s04" || scenario === "s09"),
  );
  const [chronoPeek, setChronoPeek] = useState(0);
  const [leftDrawer, setLeftDrawer] = useState(false);
  const [rightDrawer, setRightDrawer] = useState(false);
  const [modal, setModal] = useState<
    | "none"
    | "goal"
    | "cycle"
    | "plan"
    | "settings"
    | "blast-plan"
    | "blast-track"
  >(scenario === "s07" ? "goal" : "none");
  const [toast, setToast] = useState<ToastState | null>(null);
  const [offline, setOffline] = useState(scenario === "s10");
  const [queued, setQueued] = useState(scenario === "s10" ? 2 : 0);
  const [banner, setBanner] = useState(scenario === "s10");
  const [logs, setLogs] = useState<ReadonlyArray<LogEntry>>(logEntries());
  const [logDraft, setLogDraft] = useState("");
  const [deletedGoal, setDeletedGoal] = useState<GoalFixture | null>(null);
  const [start, setStart] = useState("Dec 21");
  const [end, setEnd] = useState("Dec 28");
  const [duration, setDuration] = useState("8 days");
  const [pulseEnd, setPulseEnd] = useState(false);
  const [dstOpen, setDstOpen] = useState(false);
  const [dstPick, setDstPick] = useState("CEST (+2) · 1st");
  const [accent, setAccent] = useState<PlanAccentId>("teal");
  const [goalTitle, setGoalTitle] = useState("Fix all the jank");
  const [description, setDescription] = useState(
    "Clean up calendar track proportions, modal language consistency, and tray sequence stacking.",
  );
  const [outcome, setOutcome] = useState(
    "Locked unified auto-save modal grammar and locked mockups.",
  );
  const [wrapup, setWrapup] = useState(
    "Design system finally feels cohesive. Ready to plan the next cycle with the verification follow-up already seeded.",
  );
  const [reviewGlyphs, setReviewGlyphs] = useState<ReadonlyArray<GoalState>>([
    "active",
    "done",
    "todo",
  ]);

  const tracks = tracksFor(scenario);
  const visibleTracks = tracks.filter((track) => {
    const plan = plans.find((entry) => entry.id === track.planId);
    return plan !== undefined && plan.visibility !== "hide";
  });

  const filteredGoals = goals.filter((goal) =>
    goal.title.toLowerCase().includes(query.toLowerCase()),
  );

  const emptyFocus = scenario === "s09";

  const chronoTracks = useMemo(() => {
    const source = visibleTracks;
    if (!mobile) return source;
    return source.filter((track) => track.id === "day" || track.id === "hour");
  }, [mobile, visibleTracks]);

  function closeMenus() {
    setPlansOpen(false);
    setPandaOpen(false);
    setPlusOpen(false);
  }

  function jumpToNow() {
    const node = calendarRef.current;
    if (node === null) return;
    node.scrollTo({ top: nowOffset - 180, behavior: "smooth" });
    setNowHud("hidden");
  }

  function onCalendarScroll() {
    const node = calendarRef.current;
    if (node === null) return;
    const top = node.scrollTop;
    const bottom = top + node.clientHeight;
    if (nowOffset < top + 24) setNowHud("above");
    else if (nowOffset > bottom - 24) setNowHud("below");
    else setNowHud("hidden");
  }

  function openPlus() {
    setPlusOpen((open) => !open);
    setBeaconPlus(false);
  }

  function setVisibility(planId: string, visibility: PlanVisibility) {
    setPlans((current) =>
      current.map((plan) =>
        plan.id === planId ? { ...plan, visibility } : plan,
      ),
    );
  }

  function addGoal(title: string) {
    const created: GoalFixture = {
      id: `g-${goals.length + 1}`,
      title,
      state: "todo",
      queued: offline,
      parentId: "",
      sequence: "",
    };
    setGoals((current) => [...current, created]);
    setPlusOpen(false);
  }

  function deleteGoal(goal: GoalFixture) {
    setDeletedGoal(goal);
    setGoals((current) => current.filter((entry) => entry.id !== goal.id));
    setModal("none");
    setToast({ message: `Deleted "${goal.title}"`, undoLabel: "Undo" });
  }

  function undoToast() {
    if (deletedGoal !== null) {
      setGoals((current) => [...current, deletedGoal]);
      setDeletedGoal(null);
    }
    setToast(null);
  }

  function morph(next: Surface) {
    setSurface(next);
    if (next === "calendar") setBeaconCalendar(false);
    closeMenus();
  }

  const appClass = mobile ? "wt-app wt-mobile" : "wt-app";

  return (
    <div className={appClass} data-scenario={scenario}>
      <header className="wt-topbar">
        <div className="wt-topbar-left">
          <button
            type="button"
            className="wt-pill"
            data-open={pandaOpen ? "true" : "false"}
            onClick={() => {
              setPandaOpen((open) => !open);
              setPlansOpen(false);
            }}
          >
            <Icon name="mark" sizePx={16} className="" />
            Panda
            <Icon name="chevron" sizePx={12} className="wt-chevron" />
          </button>
          <button
            type="button"
            className="wt-pill"
            data-open={plansOpen ? "true" : "false"}
            onClick={() => {
              setPlansOpen((open) => !open);
              setPandaOpen(false);
            }}
          >
            Plans
            <Icon name="chevron" sizePx={12} className="wt-chevron" />
          </button>
          {offline ? (
            <span className="wt-offline">
              <Icon name="offline" sizePx={14} className="" />
              Offline · {queued} queued
            </span>
          ) : null}
        </div>
        <div className="wt-topbar-center">
          <div className="wt-seg">
            <button
              type="button"
              aria-pressed={surface === "calendar"}
              className={beaconCalendar ? "wt-beacon" : ""}
              onClick={() => morph("calendar")}
            >
              Calendar
            </button>
            <button
              type="button"
              aria-pressed={surface === "focus" || surface === "review"}
              onClick={() => morph("focus")}
            >
              Focus
            </button>
          </div>
        </div>
        <div className="wt-topbar-right">
          <button type="button" className="wt-icon-btn" aria-label="Undo">
            <Icon name="undo" sizePx={16} className="" />
          </button>
          <button type="button" className="wt-icon-btn" aria-label="Redo">
            <Icon name="redo" sizePx={16} className="" />
          </button>
        </div>
      </header>

      {pandaOpen ? (
        <div className="wt-menu">
          <strong>Ariel J. Birnbaum</strong>
          <div>ariel@ailurid.app</div>
          <button
            type="button"
            className="wt-row"
            onClick={() => {
              setModal("settings");
              setPandaOpen(false);
            }}
          >
            <Icon name="settings" sizePx={16} className="" />
            Settings…
          </button>
          <div className="wt-swatches">
            {THEMES.map((entry) => (
              <button
                key={entry.id}
                type="button"
                aria-label={entry.label}
                data-theme={entry.id}
                style={{ background: "var(--wt-primary)" }}
                onClick={() => applyTheme(document.documentElement, entry.id)}
              />
            ))}
          </div>
          <button type="button" className="wt-row">
            <Icon name="signout" sizePx={16} className="" />
            Sign out
          </button>
        </div>
      ) : null}

      {plansOpen ? (
        <div className="wt-menu" style={{ left: 108 }}>
          <h3>Plan visibility</h3>
          {plans.map((plan) => (
            <div key={plan.id} className="wt-plan-row">
              <span>
                <span
                  className="wt-dot"
                  style={{ background: accentVar(plan.accent) }}
                />{" "}
                {plan.title}
              </span>
              <div className="wt-vis">
                <VisibilityButton
                  plan={plan}
                  visibility="show"
                  label="Show"
                  onPick={setVisibility}
                />
                <VisibilityButton
                  plan={plan}
                  visibility="dim"
                  label="Dim"
                  onPick={setVisibility}
                />
                <VisibilityButton
                  plan={plan}
                  visibility="hide"
                  label="Hide"
                  onPick={setVisibility}
                />
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {banner ? (
        <div className="wt-banner">
          <span>
            <Icon name="warning" sizePx={16} className="" /> Couldn't reach
            server — 2 edits saved locally and waiting to sync.
          </span>
          <span>
            <button
              type="button"
              className="wt-ghost"
              onClick={() => {
                setBanner(false);
                setOffline(false);
                setQueued(0);
                setGoals((current) =>
                  current.map((goal) => ({ ...goal, queued: false })),
                );
              }}
            >
              Retry now
            </button>
            <button
              type="button"
              className="wt-icon-btn"
              onClick={() => setBanner(false)}
            >
              <Icon name="close" sizePx={14} className="" />
            </button>
          </span>
        </div>
      ) : null}

      {surface === "review" ? (
        <ReviewPane
          from={reviewFrom}
          glyphs={reviewGlyphs}
          logs={logs}
          wrapup={wrapup}
          onBack={() => setSurface(reviewFrom)}
          onGlyph={(index) =>
            setReviewGlyphs((current) =>
              current.map((state, i) =>
                i === index ? nextState(state) : state,
              ),
            )
          }
          onWrapup={setWrapup}
          onAddLog={() => {
            setLogs((current) => [
              ...current,
              {
                id: `l-${current.length + 1}`,
                stamp: "W52 · now",
                body: "Follow-up note from Review.",
              },
            ]);
          }}
          onDeleteLog={(id) =>
            setLogs((current) => current.filter((entry) => entry.id !== id))
          }
          onEditCycle={() => setModal("cycle")}
          onFollowUp={() =>
            setToast({ message: "Follow-up cycle drafted", undoLabel: "Undo" })
          }
          onCloseNext={() => {
            setSurface("calendar");
            setToast({ message: "Cycle closed", undoLabel: "Undo" });
          }}
        />
      ) : (
        <div className="wt-stage">
          {surface === "calendar" ? (
            <div
              className="wt-calendar"
              ref={calendarRef}
              onScroll={onCalendarScroll}
            >
              <div className="wt-tracks">
                {visibleTracks.map((track) => {
                  const plan = plans.find((entry) => entry.id === track.planId);
                  const accentId = plan === undefined ? "teal" : plan.accent;
                  const dim = plan !== undefined && plan.visibility === "dim";
                  return (
                    <section
                      key={track.id}
                      className="wt-track"
                      data-visibility={dim ? "dim" : "show"}
                    >
                      <div className="wt-track-label">
                        <span
                          className="wt-dot"
                          style={{ background: accentVar(accentId) }}
                        />
                        {track.label}
                      </div>
                      {track.cycles.map((cycle) => (
                        <button
                          key={cycle.id}
                          type="button"
                          className="wt-cycle"
                          style={{
                            borderColor: accentVar(accentId),
                            background: accentBg(accentId),
                          }}
                          onClick={() => {
                            if (scenario === "s08") {
                              setReviewFrom("calendar");
                              setSurface("review");
                            } else {
                              setModal("cycle");
                            }
                          }}
                        >
                          <div>{cycle.when}</div>
                          <h3>{cycle.title}</h3>
                          {cycle.goals.map((goal) => (
                            <p key={goal}>{goal}</p>
                          ))}
                          {cycle.unfinished ? (
                            <span className="wt-tag">Unfinished</span>
                          ) : null}
                        </button>
                      ))}
                    </section>
                  );
                })}
                <div className="wt-now-line" style={{ top: nowOffset }} />
              </div>
              {nowHud !== "hidden" ? (
                <button
                  type="button"
                  className="wt-now-hud"
                  style={nowHud === "above" ? { top: 12 } : { bottom: 12 }}
                  onClick={jumpToNow}
                >
                  <span className="wt-now-pill">Now · 15:30</span>
                  <span
                    className="wt-now-arrow"
                    data-dir={nowHud === "below" ? "down" : "up"}
                  >
                    <Icon name="now-arrow" sizePx={16} className="" />
                  </span>
                </button>
              ) : null}
            </div>
          ) : (
            <>
              <aside
                className="wt-chrono wt-morph"
                style={{
                  width: mobile ? (leftDrawer ? 300 : 96) : 260 + chronoPeek,
                }}
                onPointerDown={(event) => {
                  const startX = event.clientX;
                  const move = (moveEvent: PointerEvent) => {
                    const delta = Math.max(0, moveEvent.clientX - startX);
                    setChronoPeek(delta);
                    if (mobile && delta > 24) setLeftDrawer(true);
                  };
                  const up = () => {
                    window.removeEventListener("pointermove", move);
                    window.removeEventListener("pointerup", up);
                    setChronoPeek((value) => (value > 80 ? 140 : 0));
                  };
                  window.addEventListener("pointermove", move);
                  window.addEventListener("pointerup", up);
                }}
              >
                {(mobile && !leftDrawer ? chronoTracks : visibleTracks).map(
                  (track, index) => {
                    const plan = plans.find(
                      (entry) => entry.id === track.planId,
                    );
                    const accentId = plan === undefined ? "teal" : plan.accent;
                    const width = mobile
                      ? 64
                      : Math.max(36, 120 * 0.72 ** index + chronoPeek / 4);
                    const cycle = track.cycles[0];
                    return (
                      <section
                        key={track.id}
                        className={
                          mobile && !leftDrawer
                            ? "wt-track wt-sliver"
                            : "wt-track"
                        }
                        style={{ width }}
                      >
                        <div className="wt-track-label">{track.label}</div>
                        {cycle !== undefined ? (
                          <div
                            className="wt-fluid"
                            data-unfinished={
                              cycle.unfinished ? "true" : "false"
                            }
                          >
                            <div
                              className="wt-fluid-fill"
                              style={{
                                height: "46%",
                                background: accentVar(accentId),
                              }}
                            />
                            <span className="wt-fluid-remain">
                              {cycle.remaining}
                            </span>
                          </div>
                        ) : null}
                      </section>
                    );
                  },
                )}
              </aside>
              <section className="wt-focus">
                {emptyFocus ? (
                  <div className="wt-empty">
                    <Icon name="mark" sizePx={28} className="" />
                    <strong>Nothing scheduled right now</strong>
                    <p>Your active cycles are clear.</p>
                  </div>
                ) : (
                  <>
                    <div className="wt-band" data-band="finished">
                      <div className="wt-band-label">
                        <span>FINISHED · W51 RC WALKTHROUGH</span>
                        <span>3 / 3 DONE</span>
                      </div>
                    </div>
                    <div className="wt-band" data-band="unfinished">
                      <div className="wt-band-label">
                        <span>UNFINISHED · INITIAL SCROLL ANCHOR</span>
                        <button
                          type="button"
                          className="wt-ghost"
                          onClick={() => {
                            setReviewFrom("focus");
                            setSurface("review");
                          }}
                        >
                          Review cycle →
                        </button>
                      </div>
                      <button type="button" className="wt-row">
                        <Icon
                          name="state-unfinished"
                          sizePx={16}
                          className=""
                        />
                        Fix email verification link
                      </button>
                    </div>
                    <div className="wt-band" data-band="now">
                      <div className="wt-band-label">
                        <span>NOW · W52 · DESIGN FREEZE & WED DEC 23</span>
                        <span>2 ACTIVE</span>
                      </div>
                      <button type="button" className="wt-row">
                        <Icon name="state-active" sizePx={16} className="" />
                        Lock UI design language & mockups
                      </button>
                    </div>
                    <div className="wt-band" data-band="next">
                      <div className="wt-band-label">
                        <span>NEXT · THU DEC 24</span>
                      </div>
                      <button type="button" className="wt-row">
                        <Icon name="state-todo" sizePx={16} className="" />
                        Publish Alpha 1 UX spec
                      </button>
                    </div>
                    <div className="wt-band" data-band="later">
                      <div className="wt-band-label">
                        <span>LATER · JAN 2027</span>
                      </div>
                      <button type="button" className="wt-row">
                        <Icon name="state-todo" sizePx={16} className="" />
                        Open public beta signups
                      </button>
                    </div>
                  </>
                )}
              </section>
            </>
          )}

          {!mobile && surface === "calendar" ? (
            <TrayPane
              query={query}
              goals={filteredGoals}
              plusOpen={plusOpen}
              beacon={beaconPlus}
              onQuery={setQuery}
              onPlus={openPlus}
              onAdd={addGoal}
              onOpenGoal={() => setModal("goal")}
              onDelete={deleteGoal}
            />
          ) : null}

          {!mobile && surface === "focus" && logOpen ? (
            <LogPane
              logs={logs}
              draft={logDraft}
              onDraft={setLogDraft}
              onAdd={() => {
                if (logDraft.trim().length === 0) return;
                setLogs((current) => [
                  ...current,
                  {
                    id: `l-${current.length + 1}`,
                    stamp: "W52 · now",
                    body: logDraft,
                  },
                ]);
                setLogDraft("");
              }}
              onCollapse={() => setLogOpen(false)}
            />
          ) : null}

          {!mobile && surface === "focus" && !logOpen ? (
            <button
              type="button"
              className="wt-handle"
              data-edge="right"
              onClick={() => setLogOpen(true)}
            >
              <Icon name="chevron" sizePx={12} className="wt-chevron" />
            </button>
          ) : null}

          {mobile ? (
            <>
              {surface === "focus" ? (
                <button
                  type="button"
                  className="wt-handle"
                  data-edge="left"
                  onClick={() => setLeftDrawer((open) => !open)}
                >
                  <Icon name="chevron" sizePx={12} className="wt-chevron" />
                  <span className="wt-pip" />
                  W51
                </button>
              ) : null}
              <button
                type="button"
                className="wt-handle"
                data-edge="right"
                onClick={() => {
                  if (surface === "calendar") setTrayOpen((open) => !open);
                  else setRightDrawer((open) => !open);
                }}
              >
                <Icon name="chevron" sizePx={12} className="wt-chevron" />
                {surface === "calendar" ? goals.length : logs.length}
              </button>
              {surface === "focus" ? (
                <button
                  type="button"
                  className="wt-quick"
                  onClick={() => setRightDrawer(true)}
                >
                  <Icon name="log" sizePx={16} className="" />
                  Quick log
                </button>
              ) : null}
              {trayOpen && surface === "calendar" ? (
                <>
                  <button
                    type="button"
                    className="wt-scrim"
                    aria-label="Close tray"
                    onClick={() => setTrayOpen(false)}
                  />
                  <div className="wt-drawer" style={{ right: 0, width: 300 }}>
                    <TrayPane
                      query={query}
                      goals={filteredGoals}
                      plusOpen={plusOpen}
                      beacon={beaconPlus}
                      onQuery={setQuery}
                      onPlus={openPlus}
                      onAdd={addGoal}
                      onOpenGoal={() => setModal("goal")}
                      onDelete={deleteGoal}
                    />
                  </div>
                </>
              ) : null}
              {rightDrawer && surface === "focus" ? (
                <>
                  <button
                    type="button"
                    className="wt-scrim"
                    aria-label="Close cycle log"
                    onClick={() => setRightDrawer(false)}
                  />
                  <div className="wt-drawer" style={{ right: 0, width: 300 }}>
                    <LogPane
                      logs={logs}
                      draft={logDraft}
                      onDraft={setLogDraft}
                      onAdd={() => {
                        if (logDraft.trim().length === 0) return;
                        setLogs((current) => [
                          ...current,
                          {
                            id: `l-${current.length + 1}`,
                            stamp: "W52 · now",
                            body: logDraft,
                          },
                        ]);
                        setLogDraft("");
                      }}
                      onCollapse={() => setRightDrawer(false)}
                    />
                  </div>
                </>
              ) : null}
            </>
          ) : null}
        </div>
      )}

      {modal !== "none" ? (
        <button
          type="button"
          className="wt-scrim"
          aria-label="Close modal"
          onClick={() => setModal("none")}
        />
      ) : null}

      {modal === "goal" ? (
        <div className="wt-modal" role="dialog" aria-label={goalTitle}>
          <header>
            <div className="wt-crumb">
              <button type="button">My Plan</button>
              <Icon name="chevron" sizePx={12} className="wt-chevron" />
              <button type="button">Ship Alpha 1 RC</button>
              <button
                type="button"
                className="wt-icon-btn"
                aria-label="Reparent"
              >
                <Icon name="chevron" sizePx={12} className="wt-chevron" />
              </button>
              <strong>{goalTitle}</strong>
            </div>
            <button
              type="button"
              className="wt-icon-btn"
              onClick={() => setModal("none")}
            >
              <Icon name="close" sizePx={16} className="" />
            </button>
          </header>
          <div className="wt-modal-body">
            <input
              className="wt-field-wrap"
              value={goalTitle}
              onChange={(event) => setGoalTitle(event.target.value)}
            />
            <label>
              Description
              <textarea
                className="wt-area"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            <label>
              Outcome
              <textarea
                className="wt-area"
                value={outcome}
                onChange={(event) => setOutcome(event.target.value)}
              />
            </label>
            <p>Blocked by · Brand pack & tokens</p>
            <p>Blocks · Publish Alpha 1 UX spec</p>
            <p>Prev · Fix tray sequence stacking</p>
            <p>Next · Fix calendar jank</p>
            <p>Cycle · W52 · Design Freeze</p>
            <p>Due · Sun Oct 25 · 02:30 CET</p>
          </div>
          <footer>
            <button
              type="button"
              className="wt-icon-btn"
              onClick={() =>
                deleteGoal({
                  id: "g3",
                  title: goalTitle,
                  state: "active",
                  queued: false,
                  parentId: "g2",
                  sequence: "next",
                })
              }
            >
              <Icon name="trash" sizePx={16} className="" />
            </button>
          </footer>
        </div>
      ) : null}

      {modal === "cycle" ? (
        <div
          className="wt-modal"
          role="dialog"
          aria-label="Alpha 1 Design Freeze"
        >
          <header>
            <strong>Alpha 1 Design Freeze</strong>
            <button
              type="button"
              className="wt-icon-btn"
              onClick={() => setModal("none")}
            >
              <Icon name="close" sizePx={16} className="" />
            </button>
          </header>
          <div className="wt-modal-body">
            <label>
              Start
              <input
                className="wt-field-wrap"
                value={start}
                onChange={(event) => {
                  setStart(event.target.value);
                  setEnd("Dec 29");
                  setDuration("8 days");
                  setPulseEnd(true);
                }}
              />
            </label>
            <label
              className={pulseEnd ? "wt-propagate" : ""}
              data-pulse={pulseEnd ? "true" : "false"}
            >
              End
              <input
                className="wt-field-wrap"
                value={end}
                onChange={(event) => setEnd(event.target.value)}
              />
            </label>
            <label>
              Duration
              <input
                className="wt-field-wrap"
                value={duration}
                onChange={(event) => {
                  setDuration(event.target.value);
                  setPulseEnd(true);
                }}
              />
            </label>
            <button
              type="button"
              className="wt-ghost"
              onClick={() => setDstOpen((open) => !open)}
            >
              02:30
              <Icon name="chevron" sizePx={12} className="wt-chevron" />
            </button>
            {dstOpen ? (
              <div className="wt-popover" style={{ position: "relative" }}>
                <p>
                  <Icon name="warning" sizePx={14} className="" /> DST fallback
                  · 02:30 occurs twice
                </p>
                <button
                  type="button"
                  onClick={() => setDstPick("CEST (+2) · 1st")}
                >
                  CEST (+2) · 1st
                </button>
                <button
                  type="button"
                  onClick={() => setDstPick("CET (+1) · 2nd")}
                >
                  CET (+1) · 2nd
                </button>
                <p>{dstPick}</p>
              </div>
            ) : null}
          </div>
          <footer>
            <button
              type="button"
              className="wt-icon-btn"
              onClick={() => {
                setModal("none");
                setToast({
                  message: 'Deleted "Alpha 1 Design Freeze"',
                  undoLabel: "Undo",
                });
              }}
            >
              <Icon name="trash" sizePx={16} className="" />
            </button>
          </footer>
        </div>
      ) : null}

      {modal === "plan" ? (
        <div className="wt-modal" role="dialog" aria-label="My Plan">
          <header>
            <strong>My Plan</strong>
            <button
              type="button"
              className="wt-icon-btn"
              onClick={() => setModal("none")}
            >
              <Icon name="close" sizePx={16} className="" />
            </button>
          </header>
          <div className="wt-modal-body">
            <div className="wt-swatches">
              {PLAN_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-label={id}
                  style={{ background: accentVar(id) }}
                  onClick={() => setAccent(id)}
                />
              ))}
            </div>
            <p>Accent · {accent}</p>
            <p>Month · Week · Day</p>
          </div>
          <footer>
            <button
              type="button"
              className="wt-icon-btn"
              onClick={() => setModal("blast-plan")}
            >
              <Icon name="trash" sizePx={16} className="" />
            </button>
          </footer>
        </div>
      ) : null}

      {modal === "settings" ? (
        <div className="wt-modal" role="dialog" aria-label="Settings">
          <header>
            <strong>Settings</strong>
            <button
              type="button"
              className="wt-icon-btn"
              onClick={() => setModal("none")}
            >
              <Icon name="close" sizePx={16} className="" />
            </button>
          </header>
          <div className="wt-modal-body">
            <div className="wt-theme-grid">
              {THEMES.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="wt-theme-card"
                  data-theme={entry.id}
                  aria-pressed={theme === entry.id}
                  onClick={() => applyTheme(document.documentElement, entry.id)}
                >
                  <strong>{entry.label}</strong>
                </button>
              ))}
            </div>
            <p>Account · ariel@ailurid.app · Verified</p>
            <button type="button" className="wt-pill">
              Europe/Berlin (UTC+1)
              <Icon name="chevron" sizePx={12} className="wt-chevron" />
            </button>
            <button type="button" className="wt-pill">
              Monday
              <Icon name="chevron" sizePx={12} className="wt-chevron" />
            </button>
            <button type="button" className="wt-row">
              <Icon name="signout" sizePx={16} className="" />
              Sign out
            </button>
          </div>
        </div>
      ) : null}

      {modal === "blast-plan" || modal === "blast-track" ? (
        <div className="wt-modal" role="dialog" aria-label="Delete Alpha 1">
          <header>
            <strong>
              <Icon name="warning" sizePx={16} className="" /> Delete "Alpha 1"?
            </strong>
          </header>
          <div className="wt-modal-body">
            Removes 4 tracks, 12 cycles, and 18 goals in this plan. You can
            still Undo right after.
          </div>
          <footer>
            <button
              type="button"
              className="wt-ghost"
              onClick={() => setModal("none")}
            >
              Cancel
            </button>
            <button
              type="button"
              className="wt-danger-btn"
              onClick={() => {
                setModal("none");
                setToast({ message: 'Deleted "Alpha 1"', undoLabel: "Undo" });
              }}
            >
              Delete plan
            </button>
          </footer>
        </div>
      ) : null}

      {scenario === "s07" || scenario === "s10" ? (
        <div className="wt-scenario-tools">
          <button type="button" onClick={() => setModal("goal")}>
            Goal Detail
          </button>
          <button type="button" onClick={() => setModal("cycle")}>
            Cycle Editor
          </button>
          <button type="button" onClick={() => setModal("plan")}>
            Plan Editor
          </button>
          {scenario === "s10" ? (
            <>
              <button
                type="button"
                onClick={() =>
                  deleteGoal({
                    id: "g1",
                    title: "Fix email link",
                    state: "unfinished",
                    queued: true,
                    parentId: "",
                    sequence: "",
                  })
                }
              >
                Delete single goal
              </button>
              <button type="button" onClick={() => setModal("blast-plan")}>
                Delete plan
              </button>
              <button type="button" onClick={() => setModal("blast-track")}>
                Delete track
              </button>
            </>
          ) : null}
        </div>
      ) : null}

      {scenario === "s08" && surface !== "review" ? (
        <div className="wt-scenario-tools">
          <button
            type="button"
            onClick={() => {
              setReviewFrom(surface === "calendar" ? "calendar" : "focus");
              setSurface("review");
            }}
          >
            Open Review from {surface === "calendar" ? "Calendar" : "Focus"}
          </button>
        </div>
      ) : null}

      {scenario === "s02" ? (
        <button
          type="button"
          className="wt-ghost"
          style={{
            position: "absolute",
            right: 16,
            top: "calc(var(--wt-topbar-height) + 12px)",
            zIndex: 80,
          }}
          onClick={() => {
            const node = calendarRef.current;
            if (node === null) return;
            node.scrollTo({ top: 0 });
            setNowHud("below");
          }}
        >
          Scroll Now off-screen
        </button>
      ) : null}

      {toast !== null ? (
        <div className="wt-toast">
          <span>{toast.message}</span>
          <button type="button" onClick={undoToast}>
            {toast.undoLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function VisibilityButton(props: {
  plan: PlanFixture;
  visibility: PlanVisibility;
  label: string;
  onPick: (planId: string, visibility: PlanVisibility) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={props.plan.visibility === props.visibility}
      onClick={() => props.onPick(props.plan.id, props.visibility)}
    >
      {props.label}
    </button>
  );
}

function TrayPane(props: {
  query: string;
  goals: ReadonlyArray<GoalFixture>;
  plusOpen: boolean;
  beacon: boolean;
  onQuery: (value: string) => void;
  onPlus: () => void;
  onAdd: (title: string) => void;
  onOpenGoal: () => void;
  onDelete: (goal: GoalFixture) => void;
}) {
  return (
    <aside className="wt-tray">
      <div className="wt-tray-head">
        <h2>Backlog</h2>
        <label className="wt-search">
          <Icon name="search" sizePx={14} className="" />
          <input
            value={props.query}
            placeholder="Filter goals…"
            onChange={(event) => props.onQuery(event.target.value)}
          />
        </label>
        <button
          type="button"
          className={props.beacon ? "wt-plus wt-beacon" : "wt-plus"}
          onClick={props.onPlus}
        >
          <Icon name="plus" sizePx={16} className="" />
        </button>
      </div>
      <div className="wt-tray-body">
        {props.goals.length === 0 ? (
          <div className="wt-empty">
            <strong>No goals yet</strong>
            <p>Goals here can be dragged onto any cycle.</p>
          </div>
        ) : (
          props.goals.map((goal) => (
            <article
              key={goal.id}
              className="wt-goal"
              data-queued={goal.queued ? "true" : "false"}
            >
              <button
                type="button"
                className="wt-row"
                onClick={props.onOpenGoal}
              >
                <Icon name={stateIcon(goal.state)} sizePx={16} className="" />
                {goal.title}
              </button>
              {goal.queued ? (
                <span className="wt-tag">Queued locally</span>
              ) : null}
              {goal.sequence.length > 0 ? <p>{goal.sequence}</p> : null}
              <button
                type="button"
                className="wt-icon-btn"
                onClick={() => props.onDelete(goal)}
              >
                <Icon name="trash" sizePx={14} className="" />
              </button>
            </article>
          ))
        )}
        {props.goals.length > 1 ? (
          <svg
            className="wt-blocks-arc"
            viewBox="0 0 280 420"
            aria-hidden="true"
          >
            <path
              d="M210 150 C 270 190, 270 280, 200 330"
              fill="none"
              stroke="currentColor"
              strokeDasharray="5 5"
              opacity="0.35"
            />
          </svg>
        ) : null}
        {props.plusOpen ? (
          <div className="wt-popover" style={{ top: 8, right: 8 }}>
            <button
              type="button"
              onClick={() => props.onAdd("Next in sequence")}
            >
              Add next in sequence
            </button>
            <button type="button" onClick={() => props.onAdd("New subgoal")}>
              Add subgoal
            </button>
            <button
              type="button"
              onClick={() => props.onAdd("Standalone goal")}
            >
              Add standalone goal
            </button>
          </div>
        ) : null}
      </div>
    </aside>
  );
}

function LogPane(props: {
  logs: ReadonlyArray<LogEntry>;
  draft: string;
  onDraft: (value: string) => void;
  onAdd: () => void;
  onCollapse: () => void;
}) {
  return (
    <aside className="wt-log">
      <header>
        <strong>Cycle Log</strong>
        <button
          type="button"
          className="wt-icon-btn"
          onClick={props.onCollapse}
        >
          <Icon name="chevron" sizePx={12} className="wt-chevron" />
        </button>
      </header>
      <div className="wt-log-body">
        <textarea
          className="wt-area"
          value={props.draft}
          placeholder="Jot a quick note or blocker…"
          onChange={(event) => props.onDraft(event.target.value)}
        />
        <button type="button" className="wt-ghost" onClick={props.onAdd}>
          Add log entry
        </button>
        {props.logs.map((entry) => (
          <article key={entry.id} className="wt-goal">
            <strong>{entry.stamp}</strong>
            <p>{entry.body}</p>
          </article>
        ))}
      </div>
    </aside>
  );
}

function ReviewPane(props: {
  from: Surface;
  glyphs: ReadonlyArray<GoalState>;
  logs: ReadonlyArray<LogEntry>;
  wrapup: string;
  onBack: () => void;
  onGlyph: (index: number) => void;
  onWrapup: (value: string) => void;
  onAddLog: () => void;
  onDeleteLog: (id: string) => void;
  onEditCycle: () => void;
  onFollowUp: () => void;
  onCloseNext: () => void;
}) {
  const titles = [
    "Fix email verification link",
    "Inspect token expiry route",
    "Patch blank-email redirect",
  ];
  return (
    <section className="wt-review">
      <button type="button" className="wt-ghost" onClick={props.onBack}>
        <Icon name="back" sizePx={16} className="" />
        Back
      </button>
      <span>
        {" "}
        · returns to {props.from === "calendar" ? "Calendar" : "Focus"}
      </span>
      <button type="button" className="wt-ghost" onClick={props.onEditCycle}>
        Edit cycle
      </button>
      <h2>Review · W52 · Design Freeze</h2>
      {titles.map((title, index) => {
        const state = props.glyphs[index];
        const resolved = state === undefined ? "todo" : state;
        return (
          <button
            key={title}
            type="button"
            className="wt-row"
            onClick={() => props.onGlyph(index)}
          >
            <Icon name={stateIcon(resolved)} sizePx={16} className="" />
            {title}
          </button>
        );
      })}
      <button type="button" className="wt-ghost" onClick={props.onFollowUp}>
        Create follow-up…
      </button>
      {props.logs.map((entry) => (
        <article key={entry.id} className="wt-goal">
          <p>{entry.body}</p>
          <button
            type="button"
            className="wt-icon-btn"
            onClick={() => props.onDeleteLog(entry.id)}
          >
            <Icon name="trash" sizePx={14} className="" />
          </button>
        </article>
      ))}
      <button type="button" className="wt-ghost" onClick={props.onAddLog}>
        Add log entry…
      </button>
      <textarea
        className="wt-area"
        value={props.wrapup}
        onChange={(event) => props.onWrapup(event.target.value)}
      />
      <button type="button" className="wt-primary" onClick={props.onCloseNext}>
        Close & plan next →
      </button>
    </section>
  );
}
