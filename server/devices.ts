// The devices of a profile (FR-143, FR-144): add, list, rename, remove. Names
// arrive encrypted; the server only stores them.
import type { Database } from 'bun:sqlite';
import type { Context, Route } from './app';
import { authenticate } from './auth';
import { bytes32, deviceName, readJson } from './body';
import { apiError } from './errors';

interface DeviceRow {
	id: string;
	name: string;
	created_at: number;
	last_seen_at: number;
}

/**
 * Register a device by its token's hash. Repeating a request whose reply was lost
 * gives the same device. Call inside a transaction.
 */
export function addDevice(
	db: Database,
	profileId: string,
	tokenHash: string,
	name: string,
	now: number
): { deviceId: string; created: boolean } {
	const known = db
		.query<{ id: string; profile_id: string }, [string]>(
			'SELECT id, profile_id FROM devices WHERE token_hash = ?'
		)
		.get(tokenHash);
	if (known?.profile_id === profileId) return { deviceId: known.id, created: false };
	if (known || db.query('SELECT 1 FROM revoked_tokens WHERE token_hash = ?').get(tokenHash))
		throw apiError('token_in_use', 'This device token was used before; make a new one.');
	const deviceId = crypto.randomUUID();
	db.run(
		'INSERT INTO devices (id, profile_id, token_hash, name, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)',
		[deviceId, profileId, tokenHash, name, now, now]
	);
	return { deviceId, created: true };
}

export const deviceReply = (d: { deviceId: string; created: boolean }): Response =>
	Response.json({ deviceId: d.deviceId }, { status: d.created ? 201 : 200 });

function list(ctx: Context): Response {
	const { profileId, deviceId } = authenticate(ctx);
	const rows = ctx.db
		.query<DeviceRow, [string]>(
			'SELECT id, name, created_at, last_seen_at FROM devices WHERE profile_id = ? ORDER BY created_at, id'
		)
		.all(profileId);
	return Response.json({
		devices: rows.map((r) => ({
			id: r.id,
			name: r.name,
			createdAt: r.created_at,
			lastSeenAt: r.last_seen_at,
			current: r.id === deviceId
		}))
	});
}

async function add(ctx: Context): Promise<Response> {
	const body = await readJson(ctx.req);
	const tokenHash = bytes32(body, 'tokenHash');
	const name = deviceName(body);
	const { db } = ctx;
	// Authenticate after the body has arrived, in the same step as the write: the
	// asking device may have been removed while it was being sent.
	const device = db
		.transaction(() => addDevice(db, authenticate(ctx).profileId, tokenHash, name, ctx.now()))
		.immediate();
	return deviceReply(device);
}

const unknownDevice = () => apiError('not_found', 'This profile has no such device.');

async function rename(ctx: Context): Promise<Response> {
	const name = deviceName(await readJson(ctx.req));
	const { profileId } = authenticate(ctx);
	const done = ctx.db.run('UPDATE devices SET name = ? WHERE id = ? AND profile_id = ?', [
		name,
		ctx.params.id ?? '',
		profileId
	]);
	if (done.changes === 0) throw unknownDevice();
	return new Response(null, { status: 204 });
}

/** Revokes the token. The device keeps its local copy; the server cannot reach that. */
function remove(ctx: Context): Response {
	const { profileId } = authenticate(ctx);
	const { db, now } = ctx;
	db.transaction(() => {
		const row = db
			.query<{ token_hash: string }, [string, string]>(
				'DELETE FROM devices WHERE id = ? AND profile_id = ? RETURNING token_hash'
			)
			.get(ctx.params.id ?? '', profileId);
		if (!row) throw unknownDevice();
		db.run(
			"INSERT INTO revoked_tokens (token_hash, reason, revoked_at) VALUES (?, 'device_removed', ?)",
			[row.token_hash, now()]
		);
	}).immediate();
	return new Response(null, { status: 204 });
}

export const deviceRoutes: readonly Route[] = [
	['GET', '/v1/devices', list],
	['POST', '/v1/devices', add],
	['PATCH', '/v1/devices/:id', rename],
	['DELETE', '/v1/devices/:id', remove]
];
