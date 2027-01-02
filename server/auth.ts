// Who is asking (FR-144): per-device bearer tokens. The server stores only their
// SHA-256, so its disk never holds anything that could be used to sign in.
import type { Context } from './app';
import { isBytes32 } from './body';
import { apiError, type ErrorCode } from './errors';

export interface Caller {
	profileId: string;
	deviceId: string;
}

/** `lastSeenAt` is for people ("last seen today"); every write costs a disk sync. */
const SEEN_EVERY_MS = 5 * 60_000;

/** SHA-256 of a 32-byte wire value, in the same encoding. */
export const hashBytes32 = (secret: string): string =>
	new Bun.CryptoHasher('sha256').update(Buffer.from(secret, 'base64url')).digest('base64url');

const REVOKED: Record<string, { code: ErrorCode; message: string }> = {
	device_removed: { code: 'device_removed', message: 'This device was removed from the profile.' },
	profile_deleted: { code: 'profile_deleted', message: 'This profile was deleted from the server.' }
};

/** The device behind the request's token; throws the named reason when there is none. */
export function authenticate({ req, db, now }: Context): Caller {
	const token = /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
	if (!isBytes32(token)) throw apiError('unauthorized', 'A device token is required.');
	const hash = hashBytes32(token);
	const device = db
		.query<{ id: string; profile_id: string; last_seen_at: number }, [string]>(
			'SELECT id, profile_id, last_seen_at FROM devices WHERE token_hash = ?'
		)
		.get(hash);
	if (!device) {
		const revoked = db
			.query<{ reason: string }, [string]>('SELECT reason FROM revoked_tokens WHERE token_hash = ?')
			.get(hash);
		const why = revoked && REVOKED[revoked.reason];
		throw why ? apiError(why.code, why.message) : apiError('unauthorized', 'Unknown device token.');
	}
	if (now() - device.last_seen_at >= SEEN_EVERY_MS)
		db.run('UPDATE devices SET last_seen_at = ? WHERE id = ?', [now(), device.id]);
	return { profileId: device.profile_id, deviceId: device.id };
}
