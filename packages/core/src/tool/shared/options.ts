/** Options the built-in tools are created with (from config; `ToolContext` stays as in [S08] §1). */
export interface ToolOptions {
  /** Config `ignore` globs ([S10] §2). Default: node_modules, vendor, .git. */
  ignore?: readonly string[];
  /** Where ripgrep is downloaded on first use (`<cache>/ripgrep`). */
  ripgrepDir?: string;
  /** For the ripgrep download; defaults to global fetch. */
  fetch?: typeof fetch;
  /** `false` = always the JS search; a path = that ripgrep binary; unset = locate (and download). */
  ripgrep?: false | string;
  /** Disable the ripgrep download (tests, offline installs): use `rg` on PATH or the JS fallback. */
  noDownload?: boolean;
}
