// pagedjs ships no TypeScript types; papr uses exactly this surface (DR-007).
declare module 'pagedjs' {
	export class Previewer {
		constructor();
		preview(
			content?: string | Node,
			stylesheets?: Array<string | Record<string, string>>,
			renderTo?: Element | null
		): Promise<{ total: number }>;
	}
}
