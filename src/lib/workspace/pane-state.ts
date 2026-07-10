// Per-project pane collapse state (FR-021, INT-02), persisted through the
// settings repository — completes Phase 1's deferral. Components never touch
// Dexie; this goes through `settings-repo` like every other setting.
import { getSetting, setSetting } from '$lib/persistence/settings-repo';
import type { ProjectId } from '$lib/shared/types';

export interface PaneState {
	side: boolean;
	inspector: boolean;
}

export const DEFAULT_PANE_STATE: PaneState = { side: false, inspector: false };

export function paneStateKey(projectId: ProjectId): string {
	return `panes:${projectId}`;
}

export function loadPaneState(projectId: ProjectId): Promise<PaneState> {
	return getSetting<PaneState>(paneStateKey(projectId), DEFAULT_PANE_STATE);
}

export function savePaneState(projectId: ProjectId, state: PaneState): Promise<void> {
	return setSetting(paneStateKey(projectId), state);
}
