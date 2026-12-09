/**
 * Safely parses a JSON text column into a JS value.
 */
export function parseJsonField(value, fallback = null) {
  if (value === null || value === undefined || value === '') {
    return fallback;
  }
  if (typeof value !== 'string') {
    return value;
  }
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

/**
 * Formats Zod validation errors into a 400 HTTP error object.
 */
export function createValidationError(zodError) {
  const error = new Error('Validation failed');
  error.statusCode = 400;
  error.details = zodError.flatten();
  return error;
}
