module

/-!
# Goal data

Payload, status, and the parameterized `Goal` record.
-/

public section

structure Goal.Payload where
  title : String
  description : String

inductive Goal.Status where
  | needsAction
  | inProgress
  | completed
  | cancelled
  deriving DecidableEq

@[expose]
def Goal.Status.IsFinished : Goal.Status → Prop
  | .needsAction | .inProgress => False
  | .completed | .cancelled => True

instance Goal.Status.decidableIsFinished :
    (status : Goal.Status) → Decidable (Goal.Status.IsFinished status)
  | .needsAction | .inProgress => isFalse nofun
  | .completed | .cancelled => isTrue trivial

@[expose]
def Goal.Status.IsUnfinished (status : Goal.Status) : Prop :=
  ¬status.IsFinished

structure Goal (τ δ : Type) where
  payload : Goal.Payload
  status : Goal.Status
  due : Option τ
  estimate : Option δ

end
