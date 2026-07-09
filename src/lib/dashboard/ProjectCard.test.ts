// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import ProjectCard from './ProjectCard.svelte';
import { PROJECT_TYPE_META } from '$lib/shared/project-types';
import type { ProjectId, ProjectRecord } from '$lib/shared/types';

afterEach(cleanup);

function project(partial: Partial<ProjectRecord> = {}): ProjectRecord {
	return {
		id: crypto.randomUUID() as ProjectId,
		name: 'Thesis',
		type: 'book',
		folderId: null,
		tags: ['phd'],
		createdAt: 0,
		updatedAt: Date.now(),
		metadata: {},
		...partial
	};
}

describe('ProjectCard (CMP-07)', () => {
	it('shows title, type glyph, folder, tags and an updated time', () => {
		const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
		render(ProjectCard, {
			props: {
				project: project({ updatedAt: twoHoursAgo }),
				folderName: 'Research',
				onOpen: vi.fn(),
				onMenu: vi.fn()
			}
		});
		expect(screen.getByText('Thesis')).toBeTruthy();
		expect(screen.getByText(PROJECT_TYPE_META.book.glyph)).toBeTruthy();
		expect(screen.getByText('#phd')).toBeTruthy();
		expect(screen.getByText('Research')).toBeTruthy();
		expect(screen.getByTestId('card-updated').textContent).toContain('2h ago');
	});

	it('opens on click via an accessible name', async () => {
		const onOpen = vi.fn();
		render(ProjectCard, { props: { project: project(), onOpen, onMenu: vi.fn() } });
		await fireEvent.click(screen.getByRole('button', { name: 'Open Thesis' }));
		expect(onOpen).toHaveBeenCalledTimes(1);
	});

	it('opens the context menu from the actions button', async () => {
		const onMenu = vi.fn();
		render(ProjectCard, { props: { project: project(), onOpen: vi.fn(), onMenu } });
		await fireEvent.click(screen.getByTestId('card-menu'));
		expect(onMenu).toHaveBeenCalledTimes(1);
	});

	it('reflects the menu-open (context-menu-open) state', () => {
		const { container } = render(ProjectCard, {
			props: { project: project(), menuOpen: true, onOpen: vi.fn(), onMenu: vi.fn() }
		});
		expect(container.querySelector('.wrap.menu-open')).toBeTruthy();
		expect(screen.getByTestId('card-menu').getAttribute('aria-expanded')).toBe('true');
	});
});
