// What a test file exports. Kept apart from run.ts so tests don't import the runner.
export interface Test {
  name: string;
  run: () => void | Promise<void>;
}

/** Thrown to skip a test that needs something this machine lacks (the ROM, a fixture). */
export class Skip extends Error {}
