// XML text/attribute escaping for the container formats (FR-102). ODT and EPUB
// are packages of XML documents: a single unescaped `&` makes the whole file
// unreadable, so every string that reaches a part goes through here. View-free
// (the export worker imports it). Deliberately escapes the full five rather
// than the HTML-minimal three — attribute and text contexts share one helper.

const ENTITIES: Record<string, string> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&apos;'
};

/**
 * Escape for XML text or attribute content. Also drops the control characters
 * XML 1.0 forbids outright (§2.2) — they cannot be escaped, only removed, and
 * pasted content does carry them.
 */
// The characters XML 1.0 cannot represent at all — matching them is the whole
// point here, so the rule is off for this one declaration.
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

export function xmlEscape(value: string): string {
	return value.replace(FORBIDDEN, '').replace(/[&<>"']/g, (c) => ENTITIES[c]!);
}

/** The XML declaration every part in an ODT/EPUB package starts with. */
export const XML_DECL = '<?xml version="1.0" encoding="UTF-8"?>\n';

/** A filename-safe slug for package-internal paths (ids come from UUIDs). */
export function safeName(value: string, fallback = 'item'): string {
	const slug = value.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
	return slug || fallback;
}
