// Shared state for the embedded draw-alongside pane (FR-042/043, INT-06).
// Module-level so embed node views (deep inside ProseMirror) and the editor
// chrome read one source of truth — the same pattern as the vim setting.
// Light on purpose: this module must never import Excalidraw (NFR-01).

export interface DiagramDockState {
	/** Embed id being edited, or null when the pane is closed. */
	ownerRef: string | null;
	/** Docked beside the document (false) or floating window (true). */
	floating: boolean;
	/** Bumped on every persisted save; `savedOwner` names whose save it was. */
	savedTick: number;
	savedOwner: string | null;
}

const dock = $state<DiagramDockState>({
	ownerRef: null,
	floating: false,
	savedTick: 0,
	savedOwner: null
});

export function getDiagramDock(): DiagramDockState {
	return dock;
}

export function openDiagramDock(ownerRef: string): void {
	dock.ownerRef = ownerRef;
}

export function closeDiagramDock(): void {
	dock.ownerRef = null;
}

/** Float preference survives close/reopen within the session (CMP-18). */
export function setDiagramDockFloating(floating: boolean): void {
	dock.floating = floating;
}

/** Canvas saves announce themselves so embed thumbnails refresh (FR-044). */
export function notifyDiagramSaved(ownerRef: string): void {
	dock.savedOwner = ownerRef;
	dock.savedTick += 1;
}
