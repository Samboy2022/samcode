/**
 * Package boundaries from specs/05-ARCHITECTURE.md §3:
 *   cli → tui → sdk | core-types ;  cli → core ;  core never imports tui.
 * "core-types" = type-only imports from core (erased at build time).
 * `legacy` is the frozen prototype (temporary, Phase 4 removes it); only cli may launch it.
 * @type {import('dependency-cruiser').IConfiguration}
 */
module.exports = {
  forbidden: [
    {
      name: 'core-not-to-ui',
      comment: 'Golden rule 2: core never imports tui (or cli/legacy). UI state comes from events only.',
      severity: 'error',
      from: { path: '^packages/core/' },
      to: { path: '^packages/(tui|cli|legacy)/|node_modules/@samcode-code/(tui|cli|legacy)/' },
    },
    {
      name: 'tui-only-core-types',
      comment: 'tui talks to core only through CoreAPI/CoreClient: type-only imports from core are allowed.',
      severity: 'error',
      from: { path: '^packages/tui/' },
      to: { path: '^packages/core/|node_modules/@samcode-code/core/', dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'tui-not-to-cli',
      severity: 'error',
      from: { path: '^packages/tui/' },
      to: { path: '^packages/(cli|legacy)/' },
    },
    {
      name: 'libs-not-to-apps',
      comment: 'sdk, plugin and models are leaf libraries: they must not import core runtime, tui, cli or legacy.',
      severity: 'error',
      from: { path: '^packages/(sdk|plugin|models)/' },
      to: { path: '^packages/(tui|cli|legacy)/' },
    },
    {
      name: 'only-cli-launches-legacy',
      severity: 'error',
      from: { path: '^packages/', pathNot: '^packages/(cli|legacy)/' },
      to: { path: '^packages/legacy/' },
    },
    {
      name: 'not-to-unresolvable',
      comment: 'Every import must resolve; a package may only import workspace packages it declares in package.json.',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: 'node_modules|/dist/|/coverage/' },
    tsPreCompilationDeps: true,
    combinedDependencies: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'require', 'node', 'default'] },
  },
};
