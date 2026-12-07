import type { Ctx } from '@milkdown/kit/ctx'

import {
  defaultOrderedListMarkers,
  formatOrderedLabel,
  listItemBlockComponent,
  listItemBlockConfig,
  type OrderedListMarker,
} from '@milkdown/kit/component/list-item-block'

import type { DefineFeature } from '../shared'

import { crepeFeatureConfig } from '../../core/slice'
import {
  bulletIcon,
  checkBoxCheckedIcon,
  checkBoxUncheckedIcon,
} from '../../icons'
import { CrepeFeature } from '../index'

export interface ListItemConfig {
  bulletIcon: string
  checkBoxCheckedIcon: string
  checkBoxUncheckedIcon: string
  /// The numbering style of ordered list items for each nesting level. The
  /// styles repeat for deeper levels. The default is `1.` → `a.` → `i.`.
  /// Pass `['decimal']` to number every level with digits.
  orderedListMarkers: readonly OrderedListMarker[]
}

export type ListItemFeatureConfig = Partial<ListItemConfig>

function configureListItem(ctx: Ctx, config?: ListItemFeatureConfig) {
  const markers = config?.orderedListMarkers ?? defaultOrderedListMarkers
  const numbersOnly = markers.every((marker) => marker === 'decimal')

  ctx.set(listItemBlockConfig.key, {
    // `props.depth` is computed when it is read, so read it only for ordered
    // items whose markers depend on it. Destructuring would read it for every
    // item.
    renderLabel: (props) => {
      const { label, listType, checked } = props
      if (checked == null) {
        if (listType === 'bullet') return config?.bulletIcon ?? bulletIcon
        if (numbersOnly) return label

        return formatOrderedLabel(label, props.depth, markers)
      }

      if (checked) return config?.checkBoxCheckedIcon ?? checkBoxCheckedIcon

      return config?.checkBoxUncheckedIcon ?? checkBoxUncheckedIcon
    },
  })
}

export const listItem: DefineFeature<ListItemFeatureConfig> = (
  editor,
  config
) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.ListItem))
    .config((ctx) => configureListItem(ctx, config))
    .use(listItemBlockComponent)
}
