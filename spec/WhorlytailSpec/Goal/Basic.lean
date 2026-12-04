module

/-!
# Goal data

A goal stores its status. Text stored beside that status is not part of the spec.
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
