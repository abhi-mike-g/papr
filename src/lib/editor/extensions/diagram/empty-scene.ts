// A minimal valid .excalidraw payload, hand-written so that creating the
// diagrams record at insert time (FR-044) never touches the Excalidraw bundle
// (NFR-01). The real serializer takes over on the first actual edit.
export const EMPTY_SCENE_JSON = JSON.stringify({
	type: 'excalidraw',
	version: 2,
	source: 'papr',
	elements: [],
	appState: {}
});
