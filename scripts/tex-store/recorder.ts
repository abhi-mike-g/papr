// FR-057 request recorder: turns the raw log of engine requests captured
// during corpus compiles into the deduplicated, probe-free set of store
// candidates. The recording server (build-tex-core.ts `record`) appends one
// line per engine request in the same `{kpseFormat}/{filename}` shape the
// runtime /papr-tex/ route sees; classification is SHARED with the runtime
// resolver (isNonPackageProbe) so build and runtime never disagree about
// what belongs in a store.
import { isNonPackageProbe } from '../../src/lib/typeset/latex/package-resolver';

export interface RecordedRequest {
	/** kpathsea format code, e.g. `26`. */
	format: string;
	/** Bare filename, e.g. `booktabs.sty`. */
	name: string;
}

const REQUEST_LINE = /^(\d+)\/(\S+)$/;

/**
 * Parse a request log: one `{format}/{name}` per line; blank lines and
 * `#`-comments ignored; JSONL entries (`{"format":"26","name":"x.sty"}`)
 * accepted too. Unknown lines are skipped, never fatal — a recording run
 * may interleave server chatter.
 */
export function parseRequestLog(text: string): RecordedRequest[] {
	const seen = new Set<string>();
	const requests: RecordedRequest[] = [];
	for (const raw of text.split('\n')) {
		const line = raw.trim();
		if (line === '' || line.startsWith('#')) continue;
		let format: string | undefined;
		let name: string | undefined;
		const match = REQUEST_LINE.exec(line);
		if (match) {
			[, format, name] = match;
		} else if (line.startsWith('{')) {
			try {
				const parsed = JSON.parse(line) as { format?: unknown; name?: unknown };
				if (typeof parsed.format === 'string' && typeof parsed.name === 'string') {
					format = parsed.format;
					name = parsed.name;
				}
			} catch {
				continue;
			}
		}
		if (!format || !name || !/^\d+$/.test(format)) continue;
		const key = `${format}/${name}`;
		if (seen.has(key)) continue;
		seen.add(key);
		requests.push({ format, name });
	}
	return requests.sort((a, b) => (a.format + a.name < b.format + b.name ? -1 : 1));
}

/** Merge several runs' logs into one deduplicated request set. */
export function mergeRequestLogs(texts: string[]): RecordedRequest[] {
	return parseRequestLog(texts.join('\n'));
}

/**
 * The subset of recorded requests that belongs in the published store:
 * non-package probes (project artifacts, .vf metrics) are dropped — the
 * runtime resolver fast-404s them and the store must never carry them.
 */
export function storeCandidates(requests: RecordedRequest[]): RecordedRequest[] {
	return requests.filter((r) => !isNonPackageProbe(r.name));
}

/**
 * Package names texlive-basic already provides, parsed from the data pack's
 * own `// \ProvidesPackage{x}` header comments (upstream emits one per
 * bundled package). Used to document the core pack's contents in its
 * manifest — store candidates never include these (they resolve locally and
 * are never requested remotely).
 */
export function parseCorePackages(dataPackJs: string): string[] {
	const names = new Set<string>();
	const provides = /\\ProvidesPackage\{([^}]+)\}/g;
	for (const match of dataPackJs.matchAll(provides)) names.add(match[1]);
	return [...names].sort();
}
