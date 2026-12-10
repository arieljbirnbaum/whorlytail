import Lean.Data.Json
import WhorlytailReference

/-!
# `whorlytail-ref`

The spec's plan (backlog + tracks + cycles + schedule + dues) as a line-oriented JSON process
over `Reference.domain`. Each request line gets exactly one response line:

* `{"op":"reset"}` starts over from the empty plan;
* a backlog or plan command answers `{"result":"ok"}` or a tagged refusal, and a rejected
  command leaves the plan unchanged;
* `{"op":"state"}` answers goals, blocks, parents, tracks, cycles, schedule and dues.

Cycle and due bounds are integer instants. `setGoal` takes `title` and `description`; a new
goal is `needsAction`, and an existing goal is unchanged on the backlog side.
-/

open Lean Json

abbrev RefPlan := Reference.Plan Reference.domain

def statusName : Goal.Status → String
  | .needsAction => "needsAction"
  | .inProgress => "inProgress"
  | .completed => "completed"
  | .cancelled => "cancelled"

def parseStatus : String → Except String Goal.Status
  | "needsAction" => .ok .needsAction
  | "inProgress" => .ok .inProgress
  | "completed" => .ok .completed
  | "cancelled" => .ok .cancelled
  | other => .error s!"unknown status {other}"

def uidField (request : Json) (field : String) : Except String Reference.domain.Uid := do
  let n : Nat ← request.getObjValAs? Nat field
  pure ⟨n⟩

def instantField (request : Json) (field : String) : Except String Reference.domain.Instant :=
  request.getObjValAs? Int field

def parseBacklogCommand (request : Json) : Except String (Reference.Command Reference.domain) := do
  match ← request.getObjValAs? String "op" with
  | "setGoal" =>
    pure <| .setGoal (← uidField request "uid")
      (← request.getObjValAs? String "title")
      (← request.getObjValAs? String "description")
  | "removeGoal" => pure <| .removeGoal (← uidField request "uid")
  | "addDependencyEdge" => do
    let edge ← request.getObjVal? "edge"
    pure <| .addDependencyEdge (← uidField edge "blocker") (← uidField edge "blocked")
  | "removeDependencyEdge" => do
    let edge ← request.getObjVal? "edge"
    pure <| .removeDependencyEdge (← uidField edge "blocker") (← uidField edge "blocked")
  | "setParent" => pure <| .setParent (← uidField request "child") (← uidField request "parent")
  | "unsetParent" => pure <| .unsetParent (← uidField request "child")
  | "setStatus" =>
    pure <| .setStatus (← parseStatus (← request.getObjValAs? String "status"))
      (← uidField request "uid")
  | other => throw s!"unknown backlog op {other}"

def parseCommand (request : Json) : Except String (Reference.PlanCommand Reference.domain) := do
  match ← request.getObjValAs? String "op" with
  | "setGoal" | "removeGoal" | "addDependencyEdge" | "removeDependencyEdge"
  | "setParent" | "unsetParent" | "setStatus" =>
    .backlog <$> parseBacklogCommand request
  | "addTrack" =>
    pure <| .addTrack (← uidField request "track") (← request.getObjValAs? Nat "index")
  | "removeTrack" => pure <| .removeTrack (← uidField request "track")
  | "moveTrack" =>
    pure <| .moveTrack (← uidField request "track") (← request.getObjValAs? Nat "index")
  | "addCycle" =>
    let interval ← request.getObjVal? "interval"
    pure <| .addCycle (← uidField request "track") (← uidField request "cycle")
      (← instantField interval "startTime") (← instantField interval "endTime")
  | "removeCycle" => pure <| .removeCycle (← uidField request "cycle")
  | "setCycleInterval" =>
    let interval ← request.getObjVal? "interval"
    pure <| .setCycleInterval (← uidField request "cycle")
      (← instantField interval "startTime") (← instantField interval "endTime")
  | "moveCycle" =>
    pure <| .moveCycle (← uidField request "cycle") (← uidField request "track")
  | "setSchedule" =>
    let placement ← request.getObjVal? "placement"
    pure <| .setSchedule (← uidField placement "goal") (← uidField placement "cycle")
  | "unsetSchedule" => pure <| .unsetSchedule (← uidField request "goal")
  | "setDue" =>
    pure <| .setDue (← uidField request "goal") (← instantField request "due")
  | "unsetDue" => pure <| .unsetDue (← uidField request "goal")
  | other => throw s!"unknown op {other}"

def rejectionJson : Reference.PlanRejection Reference.domain → Json
  | .backlog (.goalNotFound uid) =>
    mkObj [("result", "goalNotFound"), ("uid", toJson uid.val)]
  | .backlog .dependencyCycle => mkObj [("result", "dependencyCycle")]
  | .trackNotFound track =>
    mkObj [("result", "trackNotFound"), ("track", toJson track.val)]
  | .cycleNotFound cycle =>
    mkObj [("result", "cycleNotFound"), ("cycle", toJson cycle.val)]
  | .cycleIntervalInvalid startTime endTime =>
    mkObj
      [ ("result", "cycleIntervalInvalid"),
        ("startTime", toJson startTime),
        ("endTime", toJson endTime) ]
  | .cycleOverlap track existingCycle attemptedCycle =>
    mkObj
      [ ("result", "cycleOverlap"),
        ("track", toJson track.val),
        ("existing", toJson existingCycle.val),
        ("attempted", toJson attemptedCycle.val) ]
  | .cycleAlreadyExists cycle =>
    mkObj [("result", "cycleAlreadyExists"), ("cycle", toJson cycle.val)]
  | .trackIndexInvalid index =>
    mkObj [("result", "trackIndexInvalid"), ("index", toJson index)]
  | .trackNotEmpty track =>
    mkObj [("result", "trackNotEmpty"), ("track", toJson track.val)]

def pairJson (pair : Reference.domain.Uid × Reference.domain.Uid) : Json :=
  toJson [pair.1.val, pair.2.val]

def cycleJson (row : Reference.domain.Uid × Reference.domain.Uid × Int × Int) : Json :=
  mkObj
    [ ("cycle", toJson row.1.val),
      ("track", toJson row.2.1.val),
      ("startTime", toJson row.2.2.1),
      ("endTime", toJson row.2.2.2) ]

def dueJson (row : Reference.domain.Uid × Int) : Json :=
  mkObj [("goal", toJson row.1.val), ("due", toJson row.2)]

def stateJson (plan : RefPlan) : Json :=
  let backlog := plan.backlog
  mkObj
    [ ("goals",
        toJson <| (Reference.goals backlog).map fun (uid, goal) =>
          mkObj
            [ ("uid", toJson uid.val),
              ("status", toJson (statusName goal.status)) ]),
      ("blocks", toJson <| (Reference.blocks backlog).map pairJson),
      ("parents", toJson <| (Reference.parents backlog).map pairJson),
      ("tracks", toJson <| (Reference.planTracks plan).map (·.val)),
      ("cycles", toJson <| (Reference.planCycles plan).map cycleJson),
      ("schedule", toJson <| (Reference.planSchedule plan).map pairJson),
      ("dues", toJson <| (Reference.planDues plan).map dueJson) ]

def respond (plan : RefPlan) (line : String) : RefPlan × Json :=
  match Json.parse line with
  | .error message => (plan, mkObj [("error", toJson message)])
  | .ok request =>
    match request.getObjValAs? String "op" with
    | .ok "reset" => (Reference.emptyPlan, mkObj [("result", "ok")])
    | .ok "state" => (plan, stateJson plan)
    | _ =>
      match parseCommand request with
      | .error message => (plan, mkObj [("error", toJson message)])
      | .ok command =>
        match Reference.runPlan plan command with
        | .ok plan' => (plan', mkObj [("result", "ok")])
        | .error rejection => (plan, rejectionJson rejection)

def main : IO Unit := do
  let stdin ← IO.getStdin
  let stdout ← IO.getStdout
  let mut plan : RefPlan := Reference.emptyPlan
  repeat
    let line ← stdin.getLine
    if line.isEmpty then break
    let (plan', response) := respond plan line.trimAscii.toString
    plan := plan'
    stdout.putStrLn response.compress
    stdout.flush
