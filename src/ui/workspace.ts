import type { AppController } from "./controls";

type Context = Pick<AppController, "boardMode">;
const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
type Workspace = "explore" | "simulate" | "inspect";

export function installWorkspace({boardMode}: Context) {
  const drawer = el("drawer");
  const views = el("board-views-popover");
  const viewsBtn = button("btn-views");
  const dockViews = button("btn-dock-views");
  const modes = document.querySelectorAll<HTMLButtonElement>("#public-modes button");
  let workspace: Workspace = "explore";
  function selectWorkspace(mode: Workspace) {
    workspace = mode;
    document.body.dataset.workspace = mode;
    modes.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.workspace === mode)));
    drawer.classList.toggle("collapsed", mode === "explore");
    if (mode !== "explore") {
      const inspect = mode === "inspect";
      el("workspace-title").textContent = inspect ? "Inspect" : "Simulate";
      document.querySelectorAll<HTMLButtonElement>("[data-tab-btn]").forEach(b => {
        b.hidden = inspect !== ["layers", "tools"].includes(b.dataset.tabBtn!);
      });
      boardMode.setActiveDrawerTab(inspect ? "layers" : "tide");
    }
    boardMode.syncDrawerButtonState();
  }
  modes.forEach(b => b.onclick = () => selectWorkspace(b.dataset.workspace as Workspace));
  // Keyboard activation enters the selected category without crossing unrelated controls.
  const tabs = el("drawer-tabs");
  modes.forEach(b => b.addEventListener("click", event => {
    if (!event.detail && workspace !== "explore") {
      tabs.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    }
  }));
  tabs.addEventListener("keydown", event => {
    const buttons = Array.from(tabs.querySelectorAll<HTMLButtonElement>("button:not([hidden])"));
    const current = buttons.indexOf(event.target as HTMLButtonElement);
    if (current < 0) return;
    let next: number;
    switch (event.key) {
      case "ArrowLeft": next = (current + buttons.length - 1) % buttons.length; break;
      case "ArrowRight": next = (current + 1) % buttons.length; break;
      case "Home": next = 0; break;
      case "End": next = buttons.length - 1; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    buttons[next].click();
    buttons[next].focus();
  });
  button("btn-collapse").addEventListener("click", () => {
    document.querySelector<HTMLElement>('#public-modes [aria-pressed="true"]')?.focus();
  });
  selectWorkspace("explore");
  // The Board dock and existing engineering controls can also open the drawer.
  new MutationObserver(() => {
    if (drawer.classList.contains("collapsed") && workspace !== "explore") selectWorkspace("explore");
    else if (!drawer.classList.contains("collapsed") && workspace === "explore") selectWorkspace("simulate");
  }).observe(drawer, {attributes:true, attributeFilter:["class"]});
  viewsBtn.onpointerdown = event => event.stopPropagation();
  viewsBtn.onclick = () => {
    dockViews.click();
    if (views.classList.contains("open")) views.querySelector<HTMLElement>("button")?.focus();
  };
  new MutationObserver(() => {
    viewsBtn.setAttribute("aria-expanded",String(views.classList.contains("open")));
  }).observe(views, {attributes:true, attributeFilter:["class"]});

  window.addEventListener("keydown", event => {
    if (event.key === "Escape" && views.classList.contains("open")) {
      (boardMode.state.uiMode === "board" ? dockViews : viewsBtn).focus();
    }
  },true);
}
