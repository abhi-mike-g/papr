// Reader-view sanitizer for web sources (FR-090). Fetched or pasted HTML is
// reduced to a text-first allowlist before it is stored: scripts, styles,
// frames, forms and media are dropped; only reading structure survives. The
// stored page must also never phone home on re-open (local-first), so <img>
// and every URL-bearing attribute except http(s) links are stripped.

const ALLOWED = new Set([
	'p',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'ul',
	'ol',
	'li',
	'blockquote',
	'pre',
	'code',
	'em',
	'i',
	'strong',
	'b',
	'u',
	's',
	'a',
	'br',
	'hr',
	'table',
	'thead',
	'tbody',
	'tr',
	'th',
	'td',
	'figcaption',
	'caption'
]);

/** Containers whose children are kept while the tag itself is unwrapped. */
const UNWRAP = new Set([
	'html',
	'body',
	'article',
	'main',
	'section',
	'div',
	'span',
	'header',
	'footer',
	'figure',
	'nav',
	'aside',
	'font',
	'center',
	'picture',
	'time',
	'abbr',
	'small',
	'sub',
	'sup',
	'mark',
	'label'
]);

function sanitizeNode(node: Node, doc: Document): Node[] {
	if (node.nodeType === Node.TEXT_NODE) {
		return [doc.createTextNode(node.textContent ?? '')];
	}
	if (node.nodeType !== Node.ELEMENT_NODE) return [];
	const el = node as Element;
	const tag = el.tagName.toLowerCase();

	const children = () => Array.from(el.childNodes).flatMap((child) => sanitizeNode(child, doc));

	if (ALLOWED.has(tag)) {
		const clean = doc.createElement(tag);
		if (tag === 'a') {
			const href = el.getAttribute('href') ?? '';
			if (/^https?:\/\//i.test(href)) clean.setAttribute('href', href);
		}
		for (const child of children()) clean.appendChild(child);
		return [clean];
	}
	if (UNWRAP.has(tag)) return children();
	// Everything else (script, style, iframe, img, video, form, svg, …) drops
	// entirely — content of non-reading elements is noise or a network vector.
	return [];
}

export interface ReaderView {
	title: string;
	/** Sanitized reader HTML (body content only). */
	html: string;
}

/**
 * Reduce raw page HTML to the stored reader view. DOM-parsing only — no
 * resource loads happen here (DOMParser never fetches subresources).
 */
export function sanitizeHtml(raw: string, fallbackTitle = 'Web source'): ReaderView {
	const parsed = new DOMParser().parseFromString(raw, 'text/html');
	const title = parsed.querySelector('title')?.textContent?.trim() || fallbackTitle;
	const out = parsed.implementation.createHTMLDocument('');
	const root = out.createElement('div');
	for (const node of sanitizeNode(parsed.body, out)) root.appendChild(node);
	// May be empty (a page that was all script/media) — the viewer shows that
	// as a blank reader view; nothing unsafe is ever kept to fill it.
	const html = root.innerHTML.trim();
	return { title, html };
}
