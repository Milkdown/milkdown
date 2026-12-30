import type { ParsedSources } from '@milkdown/transformer'

import { createLazySlice } from '@milkdown/ctx'

/// The sources of this editor. Every editor has an instance of its own:
/// the parser plugin injects a new one, so two editors on a page never see
/// the sources of each other.
export const parsedSourcesCtx = createLazySlice<ParsedSources, 'parsedSources'>(
  'parsedSources'
)
