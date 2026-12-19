// Runs inside AWS Step Functions. The same functions run in the browser when offline,
// so the plan you see locally is exactly what AWS produces.
import { explainStep, solveStep, validateStep } from '../../../src/solver/pipeline';
import type { SolvedState, ValidatedState } from '../../../src/solver/pipeline';

type Event =
  | { step: 'validate'; state: Parameters<typeof validateStep>[0] }
  | { step: 'solve'; state: ValidatedState }
  | { step: 'explain'; state: SolvedState };

export const handler = async (event: Event) => {
  switch (event.step) {
    case 'validate':
      return validateStep(event.state, 'aws-lambda');
    case 'solve':
      return solveStep(event.state, 'aws-lambda');
    case 'explain':
      return explainStep(event.state, 'aws-lambda');
    default:
      throw new Error(`Unknown step ${(event as { step: string }).step}`);
  }
};
