import Lean.Data.Json
import WhorlytailReference

/-!
# `whorlytail-ref`

The spec's backlog as a line-oriented JSON process over `Reference.domain`. Each request line
gets exactly one response line:

* `{"op":"reset"}` starts over from the empty backlog;
* a command (`setGoal`, `removeGoal`, `addDependencyEdge`, `removeDependencyEdge`, `setParent`,
  `unsetParent`, `setStatus`) answers `{"result":"ok"}`, `{"result":"goalNotFound","uid":n}` or
  `{"result":"dependencyCycle"}`, and a rejected command leaves the backlog unchanged;
* `{"op":"state"}` answers the goals, dependency edges, parent links, next goals and the goals
  `Goal.FinishedWithUnfinishedChild` warns about.
-/

open Lean Json

abbrev RefBacklog := Backlog Reference.domain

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

def parseCommand (request : Json) : Except String (Reference.Command Reference.domain) := do
  match ← request.getObjValAs? String "op" with
  | "setGoal" =>
    pure <| .setGoal (← uidField request "uid")
      { title := ← request.getObjValAs? String "title"
        description := ← request.getObjValAs? String "description" }
  | "removeGoal" => pure <| .removeGoal (← uidField request "uid")
  | "addDependencyEdge" =>
    pure <| .addDependencyEdge (← uidField request "blocker") (← uidField request "blocked")
  | "removeDependencyEdge" =>
    pure <| .removeDependencyEdge (← uidField request "blocker") (← uidField request "blocked")
  | "setParent" => pure <| .setParent (← uidField request "child") (← uidField request "parent")
  | "unsetParent" => pure <| .unsetParent (← uidField request "child")
  | "setStatus" =>
    pure <| .setStatus (← parseStatus (← request.getObjValAs? String "status"))
      (← uidField request "uid")
  | other => throw s!"unknown op {other}"

def rejectionJson : Reference.Rejection Reference.domain → Json
  | .goalNotFound uid => mkObj [("result", "goalNotFound"), ("uid", toJson uid.val)]
  | .dependencyCycle => mkObj [("result", "dependencyCycle")]

def pairJson (pair : Reference.domain.Uid × Reference.domain.Uid) : Json :=
  toJson [pair.1.val, pair.2.val]

def stateJson (backlog : RefBacklog) : Json :=
  mkObj
    [ ("goals",
        toJson <| (Reference.goals backlog).map fun (uid, goal) =>
          mkObj
            [ ("uid", toJson uid.val),
              ("title", toJson goal.payload.title),
              ("description", toJson goal.payload.description),
              ("status", toJson (statusName goal.status)) ]),
      ("blocks", toJson <| (Reference.blocks backlog).map pairJson),
      ("parents", toJson <| (Reference.parents backlog).map pairJson),
      ("nextGoals", toJson <| (Reference.nextGoals backlog).map (·.val)),
      ("finishedWithUnfinishedChild",
        toJson <| (Reference.finishedWithUnfinishedChild backlog).map (·.val)) ]

def respond (backlog : RefBacklog) (line : String) : RefBacklog × Json :=
  match Json.parse line with
  | .error message => (backlog, mkObj [("error", toJson message)])
  | .ok request =>
    match request.getObjValAs? String "op" with
    | .ok "reset" => (Reference.emptyBacklog, mkObj [("result", "ok")])
    | .ok "state" => (backlog, stateJson backlog)
    | _ =>
      match parseCommand request with
      | .error message => (backlog, mkObj [("error", toJson message)])
      | .ok command =>
        match Reference.run backlog command with
        | .ok backlog' => (backlog', mkObj [("result", "ok")])
        | .error rejection => (backlog, rejectionJson rejection)

def main : IO Unit := do
  let stdin ← IO.getStdin
  let stdout ← IO.getStdout
  let mut backlog : RefBacklog := Reference.emptyBacklog
  repeat
    let line ← stdin.getLine
    if line.isEmpty then break
    let (backlog', response) := respond backlog line.trimAscii.toString
    backlog := backlog'
    stdout.putStrLn response.compress
    stdout.flush
