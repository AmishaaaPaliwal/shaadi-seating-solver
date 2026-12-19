import { defineFunction } from '@aws-amplify/backend';

/** One Lambda that runs each step of the seating workflow (validate / solve / explain). */
export const seatingStep = defineFunction({
  name: 'seating-step',
  entry: './handler.ts',
  runtime: 22,
  timeoutSeconds: 30,
  memoryMB: 1024,
});
