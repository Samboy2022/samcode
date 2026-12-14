/** Package name, used in diagnostics and by the scaffold test. */
export const PACKAGE_NAME = '@samcode-code/models';

export { FEATURED_MODELS } from './featured.js';
export {
  DEFAULT_CONTEXT,
  DEFAULT_MAX_OUTPUT,
  fromModelsDev,
  fromOllamaTags,
  fromOpenRouterModels,
  MODELS_DEV_PROVIDERS,
} from './sources.js';
export { type CatalogModel, guessFamily, type ModelFamily } from './types.js';

/**
 * The bundled snapshot, loaded on demand (a few hundred KB of JSON stays off the startup path).
 * Regenerate with `bun run --cwd packages/models gen`.
 */
export async function loadSnapshot(): Promise<import('./types.js').CatalogModel[]> {
  const mod = await import('./snapshot.json', { with: { type: 'json' } });
  return mod.default as import('./types.js').CatalogModel[];
}
