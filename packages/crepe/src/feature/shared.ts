import type { Editor } from '@milkdown/kit/core'

import type { CrepeFormat } from '../core/format'

export type DefineFeature<Config = unknown> = {
  (editor: Editor, config?: Config): void
  /// The formats that the feature works on. The builder does not add the
  /// feature when one of them is in its `exclude` option: the table
  /// feature has nothing to do in an editor without tables.
  requires?: readonly CrepeFormat[]
}
