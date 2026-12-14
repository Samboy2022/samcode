/** Thrown by commands and options that are not built yet; `main()` turns it into exit code 1. */
export class NotImplementedError extends Error {
  constructor(
    readonly feature: string,
    readonly task: string,
  ) {
    super(`samcode ${feature}: not implemented yet (planned in BUILD-PLAN.md Task ${task}).`);
  }
}
