module

public import Mathlib.Data.Finset.Sort
public import WhorlytailSpec.Backlog
import all WhorlytailSpec.Backlog.Basic

/-!
# Reference backlog interpreter

Runs the Haskell core's backlog commands against the spec's own mutations.

The spec's mutations take their preconditions as proofs (`uid ∉ keys`, `target : keys`,
acyclicity). The interpreter decides each precondition with the spec's own decidability
instances and either applies the spec mutation or reports which precondition failed. Where
the Haskell API is idempotent (removing something absent), a failed membership check is a
no-op instead of a rejection.

Nothing here re-implements a spec relation: every query reads the spec's definitions through
their decidability instances, and the theorems below pin each command and query to them.
-/

public section

variable {D : Domain}

namespace Reference

/-- The backlog with no goals, no dependencies and no parent links. -/
def emptyBacklog : Backlog D where
  goals := ∅
  dependency := { Adj := fun _ _ => False }
  deps_well_founded := ⟨fun g => Acc.intro g fun _ hadj => hadj.elim⟩
  parent? := fun _ => none

/-- `uid` as a key of `backlog`, if it is one. -/
def key? (backlog : Backlog D) (uid : D.Uid) : Option backlog.keys :=
  if h : uid ∈ backlog.keys then some ⟨uid, h⟩ else none

theorem key?_eq_some_iff (backlog : Backlog D) (uid : D.Uid) (k : backlog.keys) :
    key? backlog uid = some k ↔ uid = k.val := by
  unfold key?
  split_ifs with h
  · constructor
    · rintro ⟨⟩
      rfl
    · intro heq
      exact congrArg some (Subtype.ext heq)
  · constructor
    · rintro ⟨⟩
    · intro heq
      exact absurd (heq ▸ k.property) h

theorem key?_eq_none_iff (backlog : Backlog D) (uid : D.Uid) :
    key? backlog uid = none ↔ uid ∉ backlog.keys := by
  unfold key?
  split_ifs with h <;> simp [h]

/-- The commands of the Haskell core's `Whorlytail.Backlog` API, over spec uids. -/
inductive Command (D : Domain) where
  | setGoal (uid : D.Uid) (payload : Goal.Payload)
  | removeGoal (uid : D.Uid)
  | addDependencyEdge (blocker blocked : D.Uid)
  | removeDependencyEdge (blocker blocked : D.Uid)
  | setParent (child parent : D.Uid)
  | unsetParent (child : D.Uid)
  | setStatus (status : Goal.Status) (uid : D.Uid)

/-- The precondition of a spec mutation that a command failed. -/
inductive Rejection (D : Domain) where
  | goalNotFound (uid : D.Uid)
  | dependencyCycle

/-- A goal as `setGoal` creates it: still to do, with no due date and no estimate. -/
def freshGoal (payload : Goal.Payload) : D.Goal where
  payload := payload
  status := .needsAction
  due := none
  estimate := none

/-- Both endpoints as keys, rejecting the first one that is missing. -/
def endpoints (backlog : Backlog D) (first second : D.Uid) :
    Except (Rejection D) (backlog.keys × backlog.keys) :=
  match key? backlog first, key? backlog second with
  | some k₁, some k₂ => .ok (k₁, k₂)
  | none, _ => .error (.goalNotFound first)
  | some _, none => .error (.goalNotFound second)

/-- Apply `command` through the spec mutation it stands for. -/
def run (backlog : Backlog D) : Command D → Except (Rejection D) (Backlog D)
  | .setGoal uid payload =>
    match hkey : key? backlog uid with
    | some k => .ok (backlog.updateGoal k fun goal => { goal with payload := payload })
    | none =>
      .ok (backlog.addGoal uid (freshGoal payload) ((key?_eq_none_iff backlog uid).mp hkey))
  | .removeGoal uid =>
    match key? backlog uid with
    | some k => .ok (backlog.removeGoal k)
    | none => .ok backlog
  | .addDependencyEdge blocker blocked => do
    let (requisite, dependent) ← endpoints backlog blocker blocked
    if hacyclic : Relation.ReflTransGen backlog.dependency.Adj requisite dependent then
      .error .dependencyCycle
    else .ok (backlog.addDependency ⟨dependent, requisite⟩ hacyclic)
  | .removeDependencyEdge blocker blocked =>
    match key? backlog blocker, key? backlog blocked with
    | some requisite, some dependent => .ok (backlog.removeDependency ⟨dependent, requisite⟩)
    | _, _ => .ok backlog
  | .setParent child parent => do
    let (child, parent) ← endpoints backlog child parent
    if hacyclic : Relation.ReflTransGen backlog.dependency.Adj child parent then
      .error .dependencyCycle
    else .ok (backlog.setParent ⟨child, parent⟩ hacyclic)
  | .unsetParent child =>
    match key? backlog child with
    | some k => .ok (backlog.unsetParent k)
    | none => .ok backlog
  | .setStatus status uid =>
    match key? backlog uid with
    | some k => .ok (backlog.updateGoal k fun goal => { goal with status := status })
    | none => .error (.goalNotFound uid)

theorem key?_val (backlog : Backlog D) (k : backlog.keys) : key? backlog k.val = some k :=
  (key?_eq_some_iff backlog k.val k).mpr rfl

theorem endpoints_val (backlog : Backlog D) (first second : backlog.keys) :
    endpoints backlog first.val second.val = .ok (first, second) := by
  simp [endpoints, key?_val]

/-- Between existing goals, `addDependencyEdge` is the spec's `addDependency` or a cycle. -/
theorem run_addDependencyEdge (backlog : Backlog D) (blocker blocked : backlog.keys) :
    run backlog (.addDependencyEdge blocker.val blocked.val) =
      if hacyclic : Relation.ReflTransGen backlog.dependency.Adj blocker blocked then
        .error .dependencyCycle
      else .ok (backlog.addDependency ⟨blocked, blocker⟩ hacyclic) := by
  simp only [run, endpoints_val]
  rfl

/-- Between existing goals, `setParent` is the spec's `setParent` or a cycle. -/
theorem run_setParent (backlog : Backlog D) (child parent : backlog.keys) :
    run backlog (.setParent child.val parent.val) =
      if hacyclic : Relation.ReflTransGen backlog.dependency.Adj child parent then
        .error .dependencyCycle
      else .ok (backlog.setParent ⟨child, parent⟩ hacyclic) := by
  simp only [run, endpoints_val]
  rfl

/-- `setStatus` on an existing goal is the spec's `updateGoal`, and never refused. -/
theorem run_setStatus (backlog : Backlog D) (status : Goal.Status) (k : backlog.keys) :
    run backlog (.setStatus status k.val) =
      .ok (backlog.updateGoal k fun goal => { goal with status := status }) := by
  simp [run, key?_val]

/-- `setStatus` on a missing goal is refused. -/
theorem run_setStatus_missing (backlog : Backlog D) (status : Goal.Status) (uid : D.Uid)
    (hmissing : uid ∉ backlog.keys) :
    run backlog (.setStatus status uid) = .error (.goalNotFound uid) := by
  simp [run, (key?_eq_none_iff backlog uid).mpr hmissing]

/-! ### Queries -/

theorem isBlocked_iff {backlog : Backlog D} (g : backlog.keys) :
    Goal.IsBlocked g ↔ ∃ b : backlog.keys, Goal.Blocks b g := by
  unfold Goal.IsBlocked
  rfl

theorem isReady_iff {backlog : Backlog D} (g : backlog.keys) :
    Goal.IsReady g ↔ Goal.IsUnfinished g ∧ ¬∃ b : backlog.keys, Goal.Blocks b g := by
  unfold Goal.IsReady
  rw [isBlocked_iff]

instance decidableIsBlocked {backlog : Backlog D} (g : backlog.keys) :
    Decidable (Goal.IsBlocked g) :=
  decidable_of_iff _ (isBlocked_iff g).symm

instance decidableIsReady {backlog : Backlog D} (g : backlog.keys) :
    Decidable (Goal.IsReady g) :=
  decidable_of_iff _ (isReady_iff g).symm

/--
A goal is blocked exactly when one of its direct requisites is unfinished: a finished goal
blocks nothing, so every blocking chain ends in an unfinished direct requisite.
-/
theorem isBlocked_iff_unfinished_requisite {backlog : Backlog D} (g : backlog.keys) :
    Goal.IsBlocked g ↔ ∃ b : backlog.keys, Goal.ImmediatelyBlocks b g := by
  rw [isBlocked_iff]
  constructor
  · rintro ⟨b, hblocks⟩
    obtain ⟨c, -, hlast⟩ := Relation.TransGen.tail'_iff.mp hblocks
    exact ⟨c, hlast⟩
  · rintro ⟨b, himm⟩
    exact ⟨b, Relation.TransGen.single himm⟩

variable [LinearOrder D.ι]

instance : LinearOrder D.Uid :=
  LinearOrder.lift' Uid.val fun a b heq => by
    cases a
    cases b
    cases heq
    rfl

/-- The keys in ascending uid order. -/
def sortedKeys (backlog : Backlog D) : List backlog.keys :=
  (backlog.keys.sort (· ≤ ·)).attach.map fun uid =>
    ⟨uid.val, (Finset.mem_sort (· ≤ ·)).mp uid.property⟩

theorem mem_sortedKeys (backlog : Backlog D) (k : backlog.keys) : k ∈ sortedKeys backlog := by
  simp only [sortedKeys, List.mem_map, List.mem_attach, true_and]
  exact ⟨⟨k.val, (Finset.mem_sort (· ≤ ·)).mpr k.property⟩, rfl⟩

/-- Every goal with its uid, in ascending uid order. -/
def goals (backlog : Backlog D) : List (D.Uid × D.Goal) :=
  (sortedKeys backlog).map fun k => (k.val, backlog.goals.get k)

/-- Every dependency edge as `(blocker, blocked)`: `blocked requires blocker`. -/
def blocks (backlog : Backlog D) : List (D.Uid × D.Uid) :=
  (sortedKeys backlog).flatMap fun blocker =>
    ((sortedKeys backlog).filter fun blocked => backlog.dependency.Adj blocked blocker).map
      fun blocked => (blocker.val, blocked.val)

/-- Every parent link as `(child, parent)`. -/
def parents (backlog : Backlog D) : List (D.Uid × D.Uid) :=
  (sortedKeys backlog).filterMap fun child =>
    (backlog.parentKey? child).map fun parent => (child.val, parent.val)

/-- The goals the spec calls ready: unfinished and blocked by nothing. -/
def nextGoals (backlog : Backlog D) : List D.Uid :=
  ((sortedKeys backlog).filter fun g => Goal.IsReady g).map Subtype.val

/-- Goals the spec warns about: finished, with an unfinished child. -/
def finishedWithUnfinishedChild (backlog : Backlog D) : List D.Uid :=
  ((sortedKeys backlog).filter fun g => Goal.FinishedWithUnfinishedChild g).map Subtype.val

theorem mem_blocks_iff (backlog : Backlog D) (blocker blocked : backlog.keys) :
    (blocker.val, blocked.val) ∈ blocks backlog ↔ backlog.dependency.Adj blocked blocker := by
  simp only [blocks, List.mem_flatMap, List.mem_map, List.mem_filter, decide_eq_true_eq,
    Prod.mk.injEq]
  constructor
  · rintro ⟨b, -, d, ⟨-, hadj⟩, hb, hd⟩
    rwa [Subtype.ext hd, Subtype.ext hb] at hadj
  · intro hadj
    exact ⟨blocker, mem_sortedKeys _ _, blocked, ⟨mem_sortedKeys _ _, hadj⟩, rfl, rfl⟩

theorem mem_parents_iff (backlog : Backlog D) (child parent : backlog.keys) :
    (child.val, parent.val) ∈ parents backlog ↔ Goal.IsChildOf child parent := by
  simp only [parents, List.mem_filterMap, Option.map_eq_some_iff, Prod.mk.injEq]
  constructor
  · rintro ⟨c, -, p, hp, hc, hpp⟩
    rw [Subtype.ext hc, Subtype.ext hpp] at hp
    exact hp
  · intro hchild
    exact ⟨child, mem_sortedKeys _ _, parent, hchild, rfl, rfl⟩

theorem mem_finishedWithUnfinishedChild_iff (backlog : Backlog D) (g : backlog.keys) :
    g.val ∈ finishedWithUnfinishedChild backlog ↔ Goal.FinishedWithUnfinishedChild g := by
  simp only [finishedWithUnfinishedChild, List.mem_map, List.mem_filter, decide_eq_true_eq]
  constructor
  · rintro ⟨k, ⟨-, hwarn⟩, hk⟩
    rwa [Subtype.ext hk] at hwarn
  · intro hwarn
    exact ⟨g, ⟨mem_sortedKeys _ _, hwarn⟩, rfl⟩

theorem mem_nextGoals_iff (backlog : Backlog D) (g : backlog.keys) :
    g.val ∈ nextGoals backlog ↔ Goal.IsReady g := by
  simp only [nextGoals, List.mem_map, List.mem_filter, decide_eq_true_eq]
  constructor
  · rintro ⟨k, ⟨-, hready⟩, hk⟩
    rwa [Subtype.ext hk] at hready
  · intro hready
    exact ⟨g, ⟨mem_sortedKeys _ _, hready⟩, rfl⟩

end Reference

end
