import type { Editor } from '@milkdown/kit/core'

import type { DefineFeature } from './shared'

import { ai } from './ai'
import { blockEdit } from './block-edit'
import { codeMirror } from './code-mirror'
import { comment } from './comment'
import { cursor } from './cursor'
import { emoji } from './emoji'
import { frontmatter } from './frontmatter'
import { imageBlock } from './image-block'
import { CrepeFeature } from './index'
import { latex } from './latex'
import { linkTooltip } from './link-tooltip'
import { listItem } from './list-item'
import { mdx } from './mdx'
import { mermaid } from './mermaid'
import { placeholder } from './placeholder'
import { table } from './table'
import { toolbar } from './toolbar'
import { topBar } from './top-bar'

/// The feature of a flag.
export function featureOf(feature: CrepeFeature): DefineFeature<never> {
  switch (feature) {
    case CrepeFeature.CodeMirror:
      return codeMirror
    case CrepeFeature.ListItem:
      return listItem
    case CrepeFeature.LinkTooltip:
      return linkTooltip
    case CrepeFeature.ImageBlock:
      return imageBlock
    case CrepeFeature.Cursor:
      return cursor
    case CrepeFeature.BlockEdit:
      return blockEdit
    case CrepeFeature.Placeholder:
      return placeholder
    case CrepeFeature.Toolbar:
      return toolbar
    case CrepeFeature.Table:
      return table
    case CrepeFeature.Latex:
      return latex
    case CrepeFeature.TopBar:
      return topBar
    case CrepeFeature.AI:
      return ai
    case CrepeFeature.Mdx:
      return mdx
    case CrepeFeature.Frontmatter:
      return frontmatter
    case CrepeFeature.Mermaid:
      return mermaid
    case CrepeFeature.Emoji:
      return emoji
    case CrepeFeature.Comment:
      return comment
  }
}

export function loadFeature(
  feature: CrepeFeature,
  editor: Editor,
  config?: never
) {
  return featureOf(feature)(editor, config)
}
