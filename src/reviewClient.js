// Calls loan-review/api to submit an application.
//
// Retry choice: NONE. A submit creates a record, so repeating it after a timeout could
// create a duplicate (the first call may have succeeded). Until loan-review supports an
// idempotency key, one attempt with a short timeout is the safe, simple choice; the
// caller gets 503 and can submit again.
export class ReviewError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind; // 'unavailable' (timeout, connection) or 'bad-reply' (unexpected answer)
  }
}

export async function submitToReview({ baseUrl, timeoutMs, application, requestId }) {
  let res;
  try {
    res = await fetch(`${baseUrl}/internal/v1/applications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-request-id': requestId },
      body: JSON.stringify(application),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new ReviewError('unavailable', err.name === 'TimeoutError' ? 'timeout' : 'connection failed');
  }

  if (res.status !== 202) throw new ReviewError('bad-reply', `status ${res.status}`);

  let data;
  try {
    data = await res.json();
  } catch {
    throw new ReviewError('bad-reply', 'reply is not JSON');
  }
  if (typeof data?.applicationId !== 'string' || data.applicationId === '') {
    throw new ReviewError('bad-reply', 'reply has no applicationId');
  }
  return data.applicationId;
}
