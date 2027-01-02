// Named errors (FR-144, NFR-03). Every refusal carries a code the client can act
// on and show by name; the message is for people reading logs or curl output.
const STATUS = {
	bad_request: 400,
	unauthorized: 401,
	device_removed: 401,
	profile_deleted: 401,
	origin_not_allowed: 403,
	profiles_closed: 403,
	recovery_rejected: 403,
	not_found: 404,
	profile_not_found: 404,
	method_not_allowed: 405,
	profile_exists: 409,
	token_in_use: 409,
	stale: 409,
	epoch_changed: 409,
	cursor_expired: 409,
	payload_too_large: 413,
	internal: 500
} as const;

export type ErrorCode = keyof typeof STATUS;

/** The body of every error reply. */
export interface ErrorBody {
	error: { code: ErrorCode; message: string };
}

export interface ApiError extends Error {
	code: ErrorCode;
	headers?: Record<string, string>;
}

export function apiError(
	code: ErrorCode,
	message: string,
	headers?: Record<string, string>
): ApiError {
	return Object.assign(new Error(message), { code, headers });
}

const isApiError = (e: unknown): e is ApiError =>
	e instanceof Error && 'code' in e && typeof e.code === 'string' && e.code in STATUS;

export function errorResponse(error: unknown): Response {
	if (!isApiError(error)) {
		console.error('papr-sync: unexpected error', error);
		return errorResponse(apiError('internal', 'The server hit an unexpected error.'));
	}
	const body: ErrorBody = { error: { code: error.code, message: error.message } };
	return Response.json(body, { status: STATUS[error.code], headers: error.headers });
}
