module

/-!
# Goal data

A goal stores its status.
-/

public section

inductive Goal.Status where
  | needsAction
  | inProgress
  | completed
  | cancelled
  deriving DecidableEq

structure Goal where
  status : Goal.Status

end
