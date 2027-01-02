// Profiles (FR-142, FR-144): create, recover, delete. There are no accounts: a
// profile is an opaque id the client derives from its recovery phrase, and the
// server keeps only the hash of the matching recovery secret.
import { timingSafeEqual } from 'node:crypto';
import type { Context, Route } from './app';
import { authenticate, hashBytes32 } from './auth';
import { bytes32, deviceName, readJson } from './body';
import { addDevice, deviceReply } from './devices';
import { apiError } from './errors';

const same = (a: string, b: string): boolean =>
	a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const recoveryHashOf = ({ db }: Context, profileId: string): string | undefined =>
	db
		.query<{ recovery_hash: string }, [string]>('SELECT recovery_hash FROM profiles WHERE id = ?')
		.get(profileId)?.recovery_hash;

/** The first device turns sync on. Repeating the identical request is harmless. */
async function create(ctx: Context): Promise<Response> {
	const body = await readJson(ctx.req);
	const profileId = bytes32(body, 'profileId');
	const recoveryHash = bytes32(body, 'recoveryHash');
	const tokenHash = bytes32(body, 'tokenHash');
	const name = deviceName(body);
	const { db, config, now } = ctx;
	const device = db
		.transaction(() => {
			const existing = recoveryHashOf(ctx, profileId);
			if (existing !== undefined) {
				const mine = db
					.query<{ id: string }, [string, string]>(
						'SELECT id FROM devices WHERE token_hash = ? AND profile_id = ?'
					)
					.get(tokenHash, profileId);
				if (mine && same(existing, recoveryHash)) return { deviceId: mine.id, created: false };
				throw apiError('profile_exists', 'This profile already exists; link or recover it.');
			}
			if (!config.newProfiles)
				throw apiError('profiles_closed', 'This server is not accepting new profiles.');
			db.run('INSERT INTO profiles (id, recovery_hash, epoch, created_at) VALUES (?, ?, ?, ?)', [
				profileId,
				recoveryHash,
				crypto.randomUUID(),
				now()
			]);
			return addDevice(db, profileId, tokenHash, name, now());
		})
		.immediate();
	return deviceReply(device);
}

/** A machine that has only the recovery phrase joins the profile. */
async function recover(ctx: Context): Promise<Response> {
	const body = await readJson(ctx.req);
	const recoveryAuth = bytes32(body, 'recoveryAuth');
	const tokenHash = bytes32(body, 'tokenHash');
	const name = deviceName(body);
	const profileId = ctx.params.id ?? '';
	const device = ctx.db
		.transaction(() => {
			const expected = recoveryHashOf(ctx, profileId);
			if (expected === undefined)
				throw apiError('profile_not_found', 'The server holds no such profile.');
			if (!same(expected, hashBytes32(recoveryAuth)))
				throw apiError('recovery_rejected', 'The recovery secret does not match this profile.');
			return addDevice(ctx.db, profileId, tokenHash, name, ctx.now());
		})
		.immediate();
	return deviceReply(device);
}

/** Wipes everything the server holds for the profile. Devices keep their local copies. */
function wipe(ctx: Context): Response {
	const { profileId } = authenticate(ctx);
	const { db, now } = ctx;
	db.transaction(() => {
		db.run(
			"INSERT INTO revoked_tokens (token_hash, reason, revoked_at) SELECT token_hash, 'profile_deleted', ? FROM devices WHERE profile_id = ?",
			[now(), profileId]
		);
		db.run('DELETE FROM profiles WHERE id = ?', [profileId]);
	}).immediate();
	return new Response(null, { status: 204 });
}

export const profileRoutes: readonly Route[] = [
	['POST', '/v1/profiles', create],
	['POST', '/v1/profiles/:id/recover', recover],
	['DELETE', '/v1/profile', wipe]
];
