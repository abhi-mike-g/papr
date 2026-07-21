// @vitest-environment jsdom
// Reader-view sanitizer (FR-090): allowlist survives, active/networked
// content never does.
import { describe, expect, it } from 'vitest';
import { sanitizeHtml } from './sanitize-html';

describe('sanitizeHtml', () => {
	it('keeps reading structure and drops chrome wrappers', () => {
		const { html } = sanitizeHtml(
			'<article><h1>Title</h1><div><p>Body <strong>text</strong>.</p></div></article>'
		);
		expect(html).toBe('<h1>Title</h1><p>Body <strong>text</strong>.</p>');
	});

	it('drops scripts, styles, iframes, forms and event handlers entirely', () => {
		const { html } = sanitizeHtml(
			`<p onclick="evil()">ok</p><script>evil()</script><style>p{}</style>` +
				`<iframe src="https://x"></iframe><form><input value="no"></form>`
		);
		expect(html).toBe('<p>ok</p>');
		expect(html).not.toContain('script');
		expect(html).not.toContain('onclick');
	});

	it('strips images and every network vector except http(s) links', () => {
		const { html } = sanitizeHtml(
			`<p><img src="https://tracker/x.png">Text <a href="https://a.example/p">link</a>` +
				` <a href="javascript:evil()">bad</a></p>`
		);
		expect(html).toContain('<a href="https://a.example/p">link</a>');
		expect(html).not.toContain('img');
		expect(html).toContain('<a>bad</a>'); // scheme dropped, text kept
	});

	it('uses the page title, falling back when absent', () => {
		expect(sanitizeHtml('<title>Deep Ocean</title><p>x</p>').title).toBe('Deep Ocean');
		expect(sanitizeHtml('<p>x</p>', 'https://a.example').title).toBe('https://a.example');
	});
});
