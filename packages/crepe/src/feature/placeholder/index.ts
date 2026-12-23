import type { Node } from '@milkdown/kit/prose/model'
import type { EditorState } from '@milkdown/kit/prose/state'

import { findParent } from '@milkdown/kit/prose'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { $ctx, $prose } from '@milkdown/kit/utils'

import type { CrepeLocale } from '../../core/locale'
import type { DefineFeature } from '../shared'

import {
  crepeFeatureConfig,
  onCrepeLocale,
  useCrepe,
  useCrepeLocale,
} from '../../core/slice'
import { isInCodeBlock, isInList, withMeta } from '../../utils'
import { CrepeFeature } from '../index'

// The frontmatter is found by the name of its node, so the placeholder
// works with and without the frontmatter feature.
const FRONTMATTER = 'frontmatter'

// A document is empty when its body is one empty block. The frontmatter
// is not part of the body.
function isDocEmpty(doc: Node) {
  const start = doc.firstChild?.type.name === FRONTMATTER ? 1 : 0
  return doc.childCount - start <= 1 && !doc.maybeChild(start)?.content.size
}

function createPlaceholderDecoration(
  state: EditorState,
  placeholderText: string
): Decoration | null {
  const { selection } = state
  if (!selection.empty) return null

  const $pos = selection.$anchor
  const node = $pos.parent
  if (node.content.size > 0) return null
  if (node.type.name === FRONTMATTER) return null

  const inTable = findParent((node) => node.type.name === 'table')($pos)
  if (inTable) return null

  const before = $pos.before()

  return Decoration.node(before, before + node.nodeSize, {
    class: 'crepe-placeholder',
    'data-placeholder': placeholderText,
  })
}

interface PlaceholderConfig {
  text: string
  mode: 'doc' | 'block'
}

export type PlaceholderFeatureConfig = Partial<PlaceholderConfig>

export const placeholderConfig = $ctx(
  {
    text: 'Please enter...',
    mode: 'block',
  } as PlaceholderConfig,
  'placeholderConfigCtx'
)

withMeta(placeholderConfig, {
  displayName: 'Ctx<placeholderConfig>',
  group: 'Placeholder',
})

export const placeholderPlugin = $prose((ctx) => {
  return new Plugin({
    key: new PluginKey('CREPE_PLACEHOLDER'),
    props: {
      decorations: (state) => {
        const crepe = useCrepe(ctx)
        if (crepe.readonly) return null

        const config = ctx.get(placeholderConfig.key)
        if (config.mode === 'doc' && !isDocEmpty(state.doc)) return null

        if (isInCodeBlock(state.selection) || isInList(state.selection))
          return null

        const placeholderText = config.text ?? 'Please enter...'
        const deco = createPlaceholderDecoration(state, placeholderText)
        if (!deco) return null

        return DecorationSet.create(state.doc, [deco])
      },
    },
  })
})

withMeta(placeholderPlugin, {
  displayName: 'Prose<placeholder>',
  group: 'Placeholder',
})

export const placeholder: DefineFeature<PlaceholderFeatureConfig> = (
  editor,
  config
) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.Placeholder))
    .config((ctx) => {
      const text = (locale: CrepeLocale) =>
        config?.text ?? locale['placeholder.text']
      ctx.update(placeholderConfig.key, (prev) => {
        return {
          ...prev,
          ...config,
          text: text(useCrepeLocale(ctx)),
        }
      })
      onCrepeLocale(ctx, (locale) => {
        ctx.update(placeholderConfig.key, (prev) => ({
          ...prev,
          text: text(locale),
        }))
      })
    })
    .use(placeholderPlugin)
    .use(placeholderConfig)
}
