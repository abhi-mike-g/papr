// Reading and checking JSON request bodies (FR-144). Every malformed field is
// refused by name, and a body is never read past its limit.
import { apiError } from './errors';

export type Json = Record<string, unknown>;

/** Enough for every request except a push. */
const SMALL = 16 * 1024;
/** A device name is short text, encrypted on the device. */
const MAX_NAME = 1024;

async function readText(req: Request, limit: number): Promise<string> {
	const tooLarge = () => apiError('payload_too_large', `The body may be at most ${limit} bytes.`);
	if (Number(req.headers.get('content-length') ?? 0) > limit) throw tooLarge();
	const chunks: Uint8Array[] = [];
	let size = 0;
	// The declared length is only a claim (or absent), so count what arrives too.
	for await (const chunk of req.body ?? []) {
		size += chunk.byteLength;
		if (size > limit) throw tooLarge();
		chunks.push(chunk);
	}
	return Buffer.concat(chunks).toString('utf8');
}

export async function readJson(req: Request, limit = SMALL): Promise<Json> {
	const text = await readText(req, limit);
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		throw apiError('bad_request', 'The body is not valid JSON.');
	}
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw apiError('bad_request', 'The body must be a JSON object.');
	return value as Json;
}

/**
 * 32 bytes as base64url without padding: every id, key, hash and secret on the
 * wire. 43 characters carry two spare bits, which must be zero so that one value
 * has exactly one spelling.
 */
const BYTES32 = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

export const isBytes32 = (value: unknown): value is string =>
	typeof value === 'string' && BYTES32.test(value);

export function bytes32(body: Json, field: string): string {
	const value = body[field];
	if (isBytes32(value)) return value;
	throw apiError('bad_request', `${field} must be 32 bytes in base64url.`);
}

export function deviceName(body: Json): string {
	const value = body.deviceName;
	if (typeof value === 'string' && value.length <= MAX_NAME && /^[A-Za-z0-9_-]+$/.test(value))
		return value;
	throw apiError('bad_request', `deviceName must be 1 to ${MAX_NAME} characters of base64url.`);
}
