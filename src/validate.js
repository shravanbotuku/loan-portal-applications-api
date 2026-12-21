// Checks the submit body and returns either { value } (a clean copy that holds only the
// fields we know) or { error } (a short message for the caller). Nothing else is forwarded.
const EMAIL_DOMAIN = (process.env.ALLOWED_EMAIL_DOMAIN ?? 'example.com').toLowerCase();

const MAX_AMOUNT_CENTS = 50_000_000; // 500,000.00
const MAX_TERM_MONTHS = 360;

export function validateApplication(body) {
  if (!isObject(body)) return { error: 'body must be a JSON object' };

  const { applicant, amount, termMonths, purpose } = body;
  if (!isObject(applicant)) return { error: 'applicant must be an object' };

  const name = applicant.name;
  if (typeof name !== 'string' || name.trim() === '' || name.length > 100) {
    return { error: 'applicant.name must be a non-empty string of at most 100 characters' };
  }

  const email = applicant.email;
  // Deliberately simple: one "@", no spaces, and the synthetic-data domain only.
  if (typeof email !== 'string' || !/^[^@\s]+@[^@\s]+$/.test(email) || email.length > 254) {
    return { error: 'applicant.email must be an email address' };
  }
  if (email.split('@')[1].toLowerCase() !== EMAIL_DOMAIN) {
    return { error: `applicant.email must be on ${EMAIL_DOMAIN} (synthetic data only)` };
  }

  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_AMOUNT_CENTS) {
    return { error: `amount must be a whole number of cents between 1 and ${MAX_AMOUNT_CENTS}` };
  }
  if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > MAX_TERM_MONTHS) {
    return { error: `termMonths must be a whole number between 1 and ${MAX_TERM_MONTHS}` };
  }
  if (typeof purpose !== 'string' || purpose.trim() === '' || purpose.length > 200) {
    return { error: 'purpose must be a non-empty string of at most 200 characters' };
  }

  return { value: { applicant: { name, email }, amount, termMonths, purpose } };
}

function isObject(x) {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}
