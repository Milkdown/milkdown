import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx'
import type { NodeViewConstructor } from '@milkdown/kit/prose/view'

import { LanguageDescription, type LanguageSupport } from '@codemirror/language'
import {
  codeBlockConfig,
  moveIntoCodeWithArrowKey,
} from '@milkdown/kit/component/code-block'
import { editorHistoryCtx } from '@milkdown/kit/core'
import {
  mdxEsmSchema,
  mdxFlowExpressionSchema,
  mdxInvalidConfig,
  mdxInvalidSchema,
} from '@milkdown/kit/plugin/mdx'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'

import type { MdxCodeEditorConfig, MdxCodeKind } from './view'

import { useCrepeFeatures } from '../../../core/slice'
import { withMeta } from '../../../utils'
import { CrepeFeature } from '../../index'
import { MdxCodeView } from './view'

export type { MdxCodeEditorConfig } from './view'
export { MdxCodeView } from './view'

const key = new PluginKey('CREPE_MDX_CODE_EDITOR')

// The names that the language of the code is looked for by, in order.
const languageNames = ['jsx', 'javascript']

/// Edit `mdx_esm`, `mdx_flow_expression` and `mdx_invalid` in CodeMirror,
/// with the extensions and the theme of the code blocks. It does nothing
/// when the CodeMirror feature is not enabled: the nodes stay text then.
///
/// An `mdx_invalid` node is not replaced while it is typed in then, so
/// that its editor does not go away under the cursor. It is read again
/// when the cursor leaves it or the focus leaves the editor.
///
/// `getConfig` gives the config, with the ctx of the editor to read the
/// locale from.
export function mdxCodeEditor(
  getConfig: (ctx: Ctx) => MdxCodeEditorConfig
): MilkdownPlugin {
  const plugin = $prose((ctx) => {
    const enabled = useCrepeFeatures(ctx)
      .get()
      .includes(CrepeFeature.CodeMirror)
    if (!enabled) return new Plugin({ key })

    ctx.update(mdxInvalidConfig.key, (prev) => ({
      ...prev,
      upgradeWhileTyping: false,
    }))
    const configSlice = ctx.use(codeBlockConfig.key)

    // The language is loaded once for the editor, when the first view
    // needs it. The languages of the config are not read again after a
    // change, as with the code blocks, and a load that fails is not tried
    // again.
    let language: Promise<LanguageSupport | null> | null = null
    const loadLanguage = () => {
      language ??= (async () => {
        const { languages } = configSlice.get()
        const description = languageNames
          .map((name) => LanguageDescription.matchLanguageName(languages, name))
          .find((found) => found != null)
        if (!description) return null
        return description.support ?? (await description.load())
      })().catch((error: unknown) => {
        console.error(error)
        return null
      })
      return language
    }

    const viewOf =
      (kind: MdxCodeKind): NodeViewConstructor =>
      (node, view, getPos) =>
        new MdxCodeView(node, view, getPos, {
          kind,
          extensions: configSlice.get().extensions,
          watchExtensions: (onChange) =>
            configSlice.on(({ extensions }) => onChange(extensions)),
          getHistory: () => ctx.get(editorHistoryCtx),
          loadLanguage:
            kind === 'invalid' ? () => Promise.resolve(null) : loadLanguage,
          // Read for each view, so a view that is made again after
          // `setLocale` has the new texts.
          config: getConfig(ctx),
        })

    const types = new Set([
      mdxEsmSchema.type(ctx),
      mdxFlowExpressionSchema.type(ctx),
      mdxInvalidSchema.type(ctx),
    ])

    return new Plugin({
      key,
      props: {
        nodeViews: {
          [mdxEsmSchema.type(ctx).name]: viewOf('esm'),
          [mdxFlowExpressionSchema.type(ctx).name]: viewOf('expression'),
          [mdxInvalidSchema.type(ctx).name]: viewOf('invalid'),
        },
        handleKeyDown: (view, event) =>
          moveIntoCodeWithArrowKey(view, event, (type) => types.has(type)),
      },
    })
  })

  return withMeta(plugin, {
    displayName: 'Prose<mdxCodeEditor>',
    group: 'Mdx',
  })
}
