import type { AgentEvalCaseInput } from '@devdigest/shared';
import { parseUnifiedDiff } from '../../adapters/git/diff-parser.js';
import { EVAL_MAX_DIFF_BYTES, EVAL_MAX_EXPECTATIONS } from './constants.js';

export interface CaseValidationError {
  path: string;
  message: string;
}

type CaseInput = Pick<AgentEvalCaseInput, 'name' | 'input_diff' | 'expectations'>;

/** Pure AC-10 validation. Returns every failing field; `[]` means valid. */
export function validateCase(input: CaseInput): CaseValidationError[] {
  const errors: CaseValidationError[] = [];

  if (input.name.trim().length === 0) {
    errors.push({ path: 'name', message: 'Name must not be empty' });
  }

  const diffEmpty = input.input_diff.trim().length === 0;
  if (diffEmpty) {
    errors.push({ path: 'input_diff', message: 'Input diff must not be empty' });
  } else if (Buffer.byteLength(input.input_diff, 'utf8') > EVAL_MAX_DIFF_BYTES) {
    errors.push({
      path: 'input_diff',
      message: `Input diff exceeds ${EVAL_MAX_DIFF_BYTES} bytes`,
    });
  }

  const { expectations } = input;
  if (expectations.length === 0) {
    errors.push({ path: 'expectations', message: 'At least one expectation is required' });
  } else if (expectations.length > EVAL_MAX_EXPECTATIONS) {
    errors.push({
      path: 'expectations',
      message: `At most ${EVAL_MAX_EXPECTATIONS} expectations are allowed`,
    });
  }

  // Same parser as the grounding gate, so new-side paths agree.
  const diffFiles = new Set(diffEmpty ? [] : parseUnifiedDiff(input.input_diff).files.map((f) => f.path));

  expectations.forEach((e, i) => {
    if (!diffEmpty && !diffFiles.has(e.file)) {
      errors.push({
        path: `expectations.${i}.file`,
        message: `File "${e.file}" does not appear in the input diff`,
      });
    }
    if (e.start_line < 1) {
      errors.push({ path: `expectations.${i}.start_line`, message: 'start_line must be >= 1' });
    }
    if (e.end_line < 1) {
      errors.push({ path: `expectations.${i}.end_line`, message: 'end_line must be >= 1' });
    }
    if (e.start_line > e.end_line) {
      errors.push({
        path: `expectations.${i}.end_line`,
        message: 'start_line must be <= end_line',
      });
    }
  });

  // Cross-kind overlap on the same file (report on the later expectation).
  expectations.forEach((b, j) => {
    for (let i = 0; i < j; i++) {
      const a = expectations[i]!;
      if (a.kind === b.kind || a.file !== b.file) continue;
      if (a.start_line <= b.end_line && b.start_line <= a.end_line) {
        errors.push({
          path: `expectations.${j}`,
          message: `Overlaps expectation ${i} of the opposite kind on ${b.file}`,
        });
        break;
      }
    }
  });

  return errors;
}
