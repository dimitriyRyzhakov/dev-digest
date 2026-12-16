// Covers: ConflictError status/code/details contract.
import { describe, it, expect } from 'vitest';
import { AppError, ConflictError } from './errors.js';

describe('ConflictError', () => {
  it('maps to 409 conflict and preserves details', () => {
    const err = new ConflictError('run already active', { run_id: 'r1' });

    // Expected: HTTP 409 with stable code and untouched details payload.
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(409);
    expect(err.code).toBe('conflict');
    expect(err.details).toEqual({ run_id: 'r1' });
  });
});
