import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx'
import type { Node } from '@milkdown/kit/prose/model'

import { LanguageDescription, type LanguageSupport } from '@codemirror/language'
import {
  codeBlockConfig,
  moveIntoCodeWithArrowKey,
} from '@milkdown/kit/component/code-block'
import { commandsCtx } from '@milkdown/kit/core'
import {
  frontmatterSchema,
  setFrontmatterCommand,
} from '@milkdown/kit/plugin/frontmatter'
import { closeHistory } from '@milkdown/kit/prose/history'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'

import type { FrontmatterViewMode, FrontmatterViewTexts } from './node-view'
import type { PropertyType } from './properties/model'

import { useCrepeFeatures } from '../../core/slice'
import { withMeta } from '../../utils'
import { CrepeFeature } from '../index'
import { FrontmatterCodeView } from './code-view'
import { FrontmatterView } from './node-view'

const key = new PluginKey('CREPE_FRONTMATTER_VIEW')

/// What `frontmatterView` reads for each view that it makes.
export interface FrontmatterViewConfig {
  texts: FrontmatterViewTexts
  defaultView: FrontmatterViewMode
}

/// The view of the frontmatter: a table of its properties, or its source.
/// See `FrontmatterView`.
///
/// The source is edited in CodeMirror when the CodeMirror feature is
/// enabled, with the extensions and the theme of the code blocks. The
/// language is the one of the `languages` of `codeBlockConfig` whose
/// name is the format, such as `yaml` or `toml`. When there is none, the
/// text has no highlighting. Without the CodeMirror feature, the source
/// is the text of the node.
///
/// `getConfig` gives the texts and the first view, with the ctx of the
/// editor to read the locale from. It is called for each view, so a view
/// that is made again after `setLocale` has the new texts.
export function frontmatterView(
  getConfig: (ctx: Ctx) => FrontmatterViewConfig
): MilkdownPlugin {
  const plugin = $prose((ctx) => {
    const codeMirror = useCrepeFeatures(ctx)
      .get()
      .includes(CrepeFeature.CodeMirror)
    const configSlice = codeMirror ? ctx.use(codeBlockConfig.key) : null

    // Each language is loaded once for the editor, when the first view
    // needs it. A load that fails is not tried again.
    const languages = new Map<string, Promise<LanguageSupport | null>>()
    const loadLanguage = (format: string) => {
      let language = languages.get(format)
      if (!language) {
        language = (async () => {
          const description = LanguageDescription.matchLanguageName(
            configSlice?.get().languages ?? [],
            format,
            false
          )
          if (!description) return null
          return description.support ?? (await description.load())
        })().catch((error: unknown) => {
          console.error(error)
          return null
        })
        languages.set(format, language)
      }
      return language
    }

    const type = frontmatterSchema.type(ctx)
    // The views of this editor, and what each node showed last.
    const views = new Set<FrontmatterView>()
    const memory = new WeakMap<Node, FrontmatterViewMode>()
    const hints = new Map<string, PropertyType>()
    const current = () => {
      for (const view of views) if (view.getPos() === 0) return view
      return null
    }

    return new Plugin({
      key,
      view: () => ({
        update: (view, prevState) => {
          for (const frontmatter of views) frontmatter.sync()
          // A caret that comes into the text of the frontmatter while the
          // table shows goes to the table.
          const { selection, doc } = view.state
          if (selection.eq(prevState.selection) || !view.hasFocus()) return
          const first = doc.firstChild
          if (first?.type !== type) return
          if (selection.from < 1 || selection.to > first.nodeSize - 1) return
          current()?.enter()
        },
      }),
      props: {
        nodeViews: {
          [type.name]: (node, view, getPos) => {
            const { texts, defaultView } = getConfig(ctx)
            const frontmatter = new FrontmatterView(node, view, getPos, {
              texts,
              defaultView,
              memory,
              hints,
              onDestroy: (frontmatter) => views.delete(frontmatter),
              createCodeView: configSlice
                ? (owner) =>
                    new FrontmatterCodeView(owner.node, view, getPos, {
                      extensions: configSlice.get().extensions,
                      watchExtensions: (onChange) =>
                        configSlice.on(({ extensions }) =>
                          onChange(extensions)
                        ),
                      loadLanguage,
                      label: texts.label,
                    })
                : null,
              closed: () => !ctx.isInjected(commandsCtx),
              setText: (value) => {
                const command = ctx
                  .get(commandsCtx)
                  .get(setFrontmatterCommand.key)
                // Each change of the table is a step of its own in the
                // history.
                return command({ value })(view.state, (tr) =>
                  view.dispatch(closeHistory(tr))
                )
              },
            })
            views.add(frontmatter)
            return frontmatter
          },
        },
        // The arrow keys move from the body into the table, or into
        // CodeMirror. The text that the editor manages needs nothing.
        handleKeyDown: (view, event) => {
          const frontmatter = current()
          if (!frontmatter || frontmatter.managesText) return false
          return moveIntoCodeWithArrowKey(
            view,
            event,
            (nodeType) => nodeType === type
          )
        },
      },
    })
  })

  return withMeta(plugin, {
    displayName: 'Prose<frontmatterView>',
    group: 'Frontmatter',
  })
}
