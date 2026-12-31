import type { Goal } from "../domain/types.ts";
import { GOAL_STATES, stateIcon, stateLabel } from "../goalState.ts";
import { Icon } from "../Icon.tsx";
import { MenuButton } from "../modals/controls.tsx";
import { goalTitle } from "../modals/GoalModal.tsx";

export function GoalStateGlyph(props: {
  readonly goal: Goal;
  readonly onChange: (state: Goal["state"]) => void;
}) {
  const { goal } = props;
  return (
    <MenuButton
      label={`State of ${goalTitle(goal)}: ${stateLabel(goal.state)}`}
      className="wt-state-glyph"
      emptyText=""
      options={() =>
        GOAL_STATES.map((state) => ({
          id: state,
          label: stateLabel(state),
          detail: null,
          icon: stateIcon(state),
          isSelected: state === goal.state,
          onChoose: () => {
            props.onChange(state);
          },
        }))
      }
    >
      <span className="wt-state-icon" data-state={goal.state}>
        <Icon name={stateIcon(goal.state)} sizePx={14} />
      </span>
    </MenuButton>
  );
}
