import type { MilkdownPlugin } from '@milkdown/kit/ctx'

import { footnoteDefinitionActions } from './definition-actions'
import { footnoteTooltip } from './tooltip'

/// The footnote UI of crepe: the tooltip of a reference and the buttons
/// of a definition. It is a part of the GFM support, so it has no feature
/// flag. It is left out when the `Footnote` format is excluded.
export const footnoteView: readonly MilkdownPlugin[] = [
  footnoteTooltip,
  footnoteDefinitionActions,
].flat()
