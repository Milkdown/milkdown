import type { MilkdownPlugin } from '@milkdown/kit/ctx'
import type { NodeViewConstructor } from '@milkdown/kit/prose/view'

import { LanguageDescription, type LanguageSupport } from '@codemirror/language'
import { codeBlockConfig } from '@milkdown/kit/component/code-block'
import {
  mdxEsmSchema,
  mdxFlowExpressionSchema,
  mdxInvalidConfig,
  mdxInvalidSchema,
} from '@milkdown/kit/plugin/mdx'
import {
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
} from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'

import type { MdxCodeEditorConfig, MdxCodeKind } from './view'

import { useCrepeFeatures } from '../../../core/slice'
import { withMeta } from '../../../utils'
import { CrepeFeature } from '../../index'
import { MdxCodeView } from './view'

export type { MdxCodeEditorConfig } from './view'
export { MdxCodeView } from './view'

const key = new PluginKey('CREPE_MDX_CODE_EDITOR')

// The arrow keys, with the side of the text that each one leaves by.
const arrows: Record<
  string,
  { dir: 'up' | 'down' | 'left' | 'right'; side: -1 | 1 }
> = {
  ArrowUp: { dir: 'up', side: -1 },
  ArrowLeft: { dir: 'left', side: -1 },
  ArrowDown: { dir: 'down', side: 1 },
  ArrowRight: { dir: 'right', side: 1 },
}

// The names that the language of the code is looked for by, in order.
const languageNames = ['jsx', 'javascript']

/// Edit `mdx_esm`, `mdx_flow_expression` and `mdx_invalid` in CodeMirror,
/// with the extensions and the theme of the code blocks. It does nothing
/// when the CodeMirror feature is not enabled: the nodes stay text then.
///
/// An `mdx_invalid` node is not replaced while it is typed in then, so
/// that its editor does not go away under the cursor. It is read again
/// when the cursor leaves it or the focus leaves the editor.
export function mdxCodeEditor(config: MdxCodeEditorConfig): MilkdownPlugin {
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
    // needs it.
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
          loadLanguage:
            kind === 'invalid' ? () => Promise.resolve(null) : loadLanguage,
          config,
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
        // An arrow key at the edge of a line of text moves the caret
        // into the code next to it. Without this the browser moves the
        // caret, and not every browser moves it into the code.
        handleKeyDown: (view, event) => {
          const arrow = arrows[event.key]
          if (!arrow) return false
          if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey)
            return false
          const { selection, doc } = view.state
          const { $head } = selection
          if (!(selection instanceof TextSelection) || !selection.empty)
            return false
          if ($head.depth === 0 || types.has($head.parent.type)) return false
          if (!view.endOfTextblock(arrow.dir)) return false

          const edge = arrow.side > 0 ? $head.after() : $head.before()
          const next = Selection.near(doc.resolve(edge), arrow.side)
          if (!(next instanceof TextSelection)) return false
          if (!types.has(next.$head.parent.type)) return false
          view.dispatch(view.state.tr.setSelection(next).scrollIntoView())
          return true
        },
      },
    })
  })

  return withMeta(plugin, {
    displayName: 'Prose<mdxCodeEditor>',
    group: 'Mdx',
  })
}
