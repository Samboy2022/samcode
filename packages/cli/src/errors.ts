/** Thrown by commands and options that are not built yet; `main()` turns it into exit code 1. */
export class NotImplementedError extends Error {
  constructor(
    readonly feature: string,
    /** Internal plan reference (maintainers); not shown to users. */
    readonly task: string,
  ) {
    super(`samcode ${feature}: not implemented yet (coming in a later release).`);
  }
}
