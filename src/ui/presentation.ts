import type { BoardModeController } from "./boardMode";

export type Workspace = "explore" | "simulate" | "inspect";

export interface PresentationDeps {
  boardMode: BoardModeController;
  getWorkspace?: () => Workspace;
  setWorkspace?: (mode: Workspace) => void;
}

export interface PresentationController {
  isPresenting: () => boolean;
  enter: (opts?: { cleanView?: boolean; fullscreen?: boolean }) => void;
  exit: () => void;
  toggleFullscreen: () => Promise<void>;
}

interface PresentationSnapshot {
  hadTemporaryBoard: boolean;
  workspace: Workspace;
  drawerCollapsed: boolean;
  annotateMode: boolean;
}

function readWorkspaceFromDom(): Workspace {
  const raw = document.body.dataset.workspace;
  if (raw === "simulate" || raw === "inspect") return raw;
  return "explore";
}

export function installPresentation({
  boardMode,
  getWorkspace,
  setWorkspace,
}: PresentationDeps): PresentationController {
  const drawer = document.getElementById("drawer");
  const viewsPopover = document.getElementById("board-views-popover");
  const viewsDockBtn = document.getElementById("btn-dock-views");
  const viewsBtn = document.getElementById("btn-views");
  const presentBtn = document.getElementById("btn-present") as HTMLButtonElement | null;
  const dockPresentBtn = document.getElementById("btn-dock-present") as HTMLButtonElement | null;
  const exitPresentBtn = document.getElementById("btn-exit-presentation") as HTMLButtonElement | null;
  const fullscreenBtn = document.getElementById("btn-fullscreen") as HTMLButtonElement | null;
  const dockFullscreenBtn = document.getElementById("btn-dock-fullscreen") as HTMLButtonElement | null;
  const exitAnnotateBtn = document.getElementById("btn-exit-annotate") as HTMLButtonElement | null;

  let presenting = false;
  let exiting = false;
  let snapshot: PresentationSnapshot | null = null;
  let enteredFullscreenByPresentation = false;
  let skipNextEscape = false;

  function closeViewsPopover(): void {
    viewsPopover?.classList.remove("open");
    viewsDockBtn?.classList.remove("active");
    viewsDockBtn?.setAttribute("aria-expanded", "false");
    viewsBtn?.setAttribute("aria-expanded", "false");
  }

  function syncPresentationUI(): void {
    if (presentBtn) {
      presentBtn.setAttribute("aria-pressed", presenting ? "true" : "false");
      presentBtn.classList.toggle("active", presenting);
      presentBtn.textContent = presenting ? "Exit presentation" : "Presentation";
    }
    if (dockPresentBtn) {
      dockPresentBtn.setAttribute("aria-pressed", presenting ? "true" : "false");
      dockPresentBtn.classList.toggle("active", presenting);
    }
    if (exitAnnotateBtn) {
      exitAnnotateBtn.textContent = presenting ? "Exit presentation" : "Show UI";
    }
  }

  function syncFullscreenUI(): void {
    const isFs = Boolean(document.fullscreenElement);
    if (!isFs) {
      enteredFullscreenByPresentation = false;
    }
    for (const btn of [fullscreenBtn, dockFullscreenBtn]) {
      if (!btn) continue;
      btn.setAttribute("aria-pressed", isFs ? "true" : "false");
      btn.classList.toggle("active", isFs);
      btn.textContent = isFs ? "Exit full screen" : "Full screen";
    }
  }

  async function enterFullscreenSafely(): Promise<boolean> {
    if (document.fullscreenElement) return false;
    const req = document.documentElement.requestFullscreen;
    if (typeof req !== "function") return false;
    try {
      await req.call(document.documentElement);
      return Boolean(document.fullscreenElement);
    } catch {
      return false;
    }
  }

  function exitFullscreenSafely(): void {
    if (!document.fullscreenElement) return;
    const exitFn = document.exitFullscreen;
    if (typeof exitFn !== "function") return;
    try {
      const res = exitFn.call(document);
      if (res && typeof (res as Promise<void>).catch === "function") {
        (res as Promise<void>).catch(() => {});
      }
    } catch {
      // Ignore fullscreen exit rejections
    }
  }

  async function toggleFullscreen(): Promise<void> {
    if (document.fullscreenElement) {
      enteredFullscreenByPresentation = false;
      exitFullscreenSafely();
    } else {
      if (presenting) {
        enteredFullscreenByPresentation = true;
      }
      const entered = await enterFullscreenSafely();
      if (!entered && !document.fullscreenElement) {
        enteredFullscreenByPresentation = false;
      }
    }
    syncFullscreenUI();
  }

  function enter(opts?: { cleanView?: boolean; fullscreen?: boolean }): void {
    if (presenting) return;
    const ws = getWorkspace ? getWorkspace() : readWorkspaceFromDom();
    snapshot = {
      hadTemporaryBoard: true,
      workspace: ws === "simulate" || ws === "inspect" ? ws : "explore",
      drawerCollapsed: drawer?.classList.contains("collapsed") ?? true,
      annotateMode: boardMode.state.annotateMode,
    };
    presenting = true;
    closeViewsPopover();
    document.body.classList.add("presentation-mode");
    boardMode.setTemporaryUiMode("board");
    if (drawer && !drawer.classList.contains("collapsed")) {
      drawer.classList.add("collapsed");
      boardMode.syncDrawerButtonState();
    }
    if (opts?.cleanView) {
      boardMode.setAnnotateMode(true);
    }
    syncPresentationUI();
    if (opts?.fullscreen) {
      enteredFullscreenByPresentation = true;
      void enterFullscreenSafely().then((ok) => {
        if (!ok && !document.fullscreenElement) {
          enteredFullscreenByPresentation = false;
        }
        syncFullscreenUI();
      });
    }
  }

  function exit(): void {
    if (!presenting || exiting) return;
    exiting = true;
    try {
      const saved = snapshot;
      snapshot = null;
      presenting = false;

      document.body.classList.remove("presentation-mode");
      closeViewsPopover();

      const restoreAnnotate = saved ? saved.annotateMode : false;
      if (boardMode.state.annotateMode !== restoreAnnotate) {
        boardMode.setAnnotateMode(restoreAnnotate);
      }

      if (!saved || saved.hadTemporaryBoard) {
        boardMode.setTemporaryUiMode(null);
      }

      if (saved) {
        if (setWorkspace) {
          setWorkspace(saved.workspace);
        } else {
          const modeBtn = document.querySelector<HTMLButtonElement>(
            `#public-modes [data-workspace="${saved.workspace}"]`
          );
          modeBtn?.click();
        }
        if (drawer) {
          drawer.classList.toggle("collapsed", saved.drawerCollapsed);
        }
        boardMode.syncDrawerButtonState();
      }

      if (enteredFullscreenByPresentation && document.fullscreenElement) {
        enteredFullscreenByPresentation = false;
        exitFullscreenSafely();
      } else {
        enteredFullscreenByPresentation = false;
      }

      syncPresentationUI();
      syncFullscreenUI();
    } finally {
      exiting = false;
    }
  }

  presentBtn?.addEventListener("click", () => {
    if (presenting) exit();
    else enter();
  });

  dockPresentBtn?.addEventListener("click", () => {
    if (presenting) exit();
    else enter();
  });

  exitPresentBtn?.addEventListener("click", () => {
    exit();
  });

  fullscreenBtn?.addEventListener("click", () => {
    void toggleFullscreen();
  });

  dockFullscreenBtn?.addEventListener("click", () => {
    void toggleFullscreen();
  });

  boardMode.onExitAnnotate(() => {
    if (presenting) {
      exit();
    }
  });

  document.addEventListener("fullscreenchange", syncFullscreenUI);

  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || !presenting) return;
      skipNextEscape = Boolean(
        viewsPopover?.classList.contains("open") ||
          document.getElementById("pick-banner")?.classList.contains("open") ||
          document.getElementById("measure-hud")?.classList.contains("open") ||
          document.querySelector("dialog[open]")
      );
      if (skipNextEscape) {
        window.setTimeout(() => {
          skipNextEscape = false;
        }, 0);
      }
    },
    true
  );

  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !presenting || skipNextEscape) return;
    const active = document.activeElement as HTMLElement | null;
    const tag = active?.tagName;
    if (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      active?.isContentEditable
    ) {
      return;
    }
    exit();
  });

  syncPresentationUI();
  syncFullscreenUI();

  return {
    isPresenting: () => presenting,
    enter,
    exit,
    toggleFullscreen,
  };
}
