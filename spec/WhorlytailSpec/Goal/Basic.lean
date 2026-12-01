module

/-!
# Goal data

Payload, status, and the parameterized `Goal` record.
-/

public structure Goal.Payload where
  title : String
  description : String

public inductive Goal.Status where
  | needsAction
  | inProgress
  | completed
  | cancelled
  deriving DecidableEq

@[expose]
public def Goal.Status.isFinished : Goal.Status → Prop
  | .needsAction | .inProgress => False
  | .completed | .cancelled => True

public instance Goal.Status.decidableIsFinished :
    (status : Goal.Status) → Decidable (Goal.Status.isFinished status)
  | .needsAction | .inProgress => isFalse nofun
  | .completed | .cancelled => isTrue trivial

@[expose]
public def Goal.Status.isUnfinished (status : Goal.Status) : Prop :=
  ¬status.isFinished

public structure Goal (τ δ : Type) where
  payload : Goal.Payload
  status : Goal.Status
  due : Option τ
  estimate : Option δ
