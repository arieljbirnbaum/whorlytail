/-!
# Goals

Tag, payload, and lifecycle state for plan goals.
-/

/-- Phantom tag for goal identities. -/
inductive Goal where

structure GoalData where
  title : String
  description : String

inductive GoalState where
  | needsAction
  | inProgress
  | completed
  | cancelled

def GoalState.finished (state : GoalState) : Prop :=
  match state with
  | needsAction | inProgress => False
  | completed | cancelled => True

def GoalState.unfinished (state : GoalState) : Prop :=
  ¬state.finished
