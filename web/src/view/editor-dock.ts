export type EditorDockActions = {
  editGoal(
    plan: string,
    goal: string,
    title: string,
    description: string,
  ): void;
};

type TipTapNode = {
  readonly type: string;
  readonly text?: string;
  readonly content?: readonly TipTapNode[];
};

type TipTapEditor = {
  commands: {
    setContent: (
      content: string | TipTapNode,
      options?: { emitUpdate?: boolean },
    ) => boolean;
  };
  getText: (options?: { blockSeparator?: string }) => string;
  destroy: () => void;
};

/**
 * Docked TipTap surface for deep goal text (architecture lock).
 * TipTap loads on first selection so boot stays light.
 */
export class EditorDock {
  private readonly root: HTMLElement;
  private readonly titleInput: HTMLInputElement;
  private readonly bodyHost: HTMLElement;
  private readonly empty: HTMLElement;
  private editor: TipTapEditor | null = null;
  private editorReady: Promise<void> | null = null;
  private actions: EditorDockActions | null = null;
  private plan: string | null = null;
  private goal: string | null = null;
  private description = "";
  private suppress = false;

  constructor(host: HTMLElement) {
    this.root = host;
    this.root.classList.add("editor-dock");
    this.empty = document.createElement("p");
    this.empty.className = "editor-dock-empty";
    this.empty.textContent = "Select a goal to edit.";
    const titleLabel = document.createElement("label");
    titleLabel.append(document.createTextNode("Title"));
    this.titleInput = document.createElement("input");
    this.titleInput.className = "editor-dock-title";
    this.titleInput.setAttribute("aria-label", "Dock title");
    titleLabel.append(this.titleInput);
    const bodyLabel = document.createElement("label");
    bodyLabel.append(document.createTextNode("Description"));
    this.bodyHost = document.createElement("div");
    this.bodyHost.className = "editor-dock-body";
    this.bodyHost.setAttribute("aria-label", "Dock description");
    bodyLabel.append(this.bodyHost);
    this.root.replaceChildren(this.empty, titleLabel, bodyLabel);
    this.titleInput.addEventListener("blur", () => this.publish());
    this.setGoal(null, "", "");
  }

  bind(actions: EditorDockActions): void {
    this.actions = actions;
  }

  setPlan(plan: string | null): void {
    this.plan = plan;
  }

  setGoal(goal: string | null, title: string, description: string): void {
    this.goal = goal;
    this.description = description;
    const has = goal !== null;
    setHidden(this.empty, has);
    setHidden(this.titleInput.parentElement as HTMLElement, !has);
    setHidden(this.bodyHost.parentElement as HTMLElement, !has);
    if (!has) {
      this.destroyEditor();
      return;
    }
    this.suppress = true;
    this.titleInput.value = title;
    void this.ensureEditor().then(() => {
      this.editor?.commands.setContent(descriptionDocument(description), {
        emitUpdate: false,
      });
      this.suppress = false;
    });
  }

  private ensureEditor(): Promise<void> {
    if (this.editor !== null) return Promise.resolve();
    if (this.editorReady !== null) return this.editorReady;
    this.editorReady = (async () => {
      const [{ Editor }, { default: StarterKit }] = await Promise.all([
        import("@tiptap/core"),
        import("@tiptap/starter-kit"),
      ]);
      this.editor = new Editor({
        element: this.bodyHost,
        extensions: [
          StarterKit.configure({ heading: false, codeBlock: false }),
        ],
        content: "",
        onUpdate: () => {
          if (this.suppress) return;
          this.description =
            this.editor?.getText({ blockSeparator: "\n" }) ?? "";
          this.publish();
        },
        editorProps: {
          attributes: {
            class: "editor-dock-prose",
            "aria-label": "Dock description editor",
          },
        },
      }) as TipTapEditor;
    })();
    return this.editorReady;
  }

  private destroyEditor(): void {
    this.editor?.destroy();
    this.editor = null;
    this.editorReady = null;
    this.bodyHost.replaceChildren();
  }

  private publish(): void {
    if (this.plan === null || this.goal === null) return;
    const title = this.titleInput.value;
    const description =
      this.editor?.getText({ blockSeparator: "\n" }) ?? this.description;
    this.actions?.editGoal(this.plan, this.goal, title, description);
  }

  destroy(): void {
    this.destroyEditor();
  }
}

/** Plain description as a TipTap document. The editor owns markup. */
function descriptionDocument(text: string): TipTapNode {
  const lines = text.length === 0 ? [""] : text.split("\n");
  return {
    type: "doc",
    content: lines.map((line) =>
      line.length === 0
        ? { type: "paragraph" }
        : { type: "paragraph", content: [{ type: "text", text: line }] },
    ),
  };
}

function setHidden(element: HTMLElement, hidden: boolean): void {
  if (hidden) element.setAttribute("hidden", "");
  else element.removeAttribute("hidden");
}
