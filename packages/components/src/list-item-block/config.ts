import { $ctx } from '@milkdown/utils'

import { withMeta } from '../__internal__/meta'

export interface RenderLabelProps {
  label: string
  listType: string
  readonly?: boolean
  checked?: boolean | null
  /// The nesting level of the list item. A top-level item has depth 1,
  /// an item in a list nested inside it has depth 2, and so on.
  depth: number
}

export interface ListItemBlockConfig {
  renderLabel: (props: RenderLabelProps) => string
}

export const defaultListItemBlockConfig: ListItemBlockConfig = {
  renderLabel: ({ label, listType, checked }: RenderLabelProps) => {
    const content =
      checked == null
        ? listType === 'bullet'
          ? '⦿'
          : label
        : checked
          ? '☑'
          : '□'

    return content
  },
}

export const listItemBlockConfig = $ctx(
  defaultListItemBlockConfig,
  'listItemBlockConfigCtx'
)

withMeta(listItemBlockConfig, {
  displayName: 'Config<list-item-block>',
  group: 'ListItemBlock',
})
