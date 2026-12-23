import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx'

import { LanguageDescription, type LanguageSupport } from '@codemirror/language'
import {
  codeBlockConfig,
  moveIntoCodeWithArrowKey,
} from '@milkdown/kit/component/code-block'
import { frontmatterSchema } from '@milkdown/kit/plugin/frontmatter'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'

import { useCrepeFeatures } from '../../core/slice'
import { withMeta } from '../../utils'
import { CrepeFeature } from '../index'
import { FrontmatterCodeView } from './view'

const key = new PluginKey('CREPE_FRONTMATTER_CODE_EDITOR')

/// Edit the frontmatter in CodeMirror, with the extensions and the theme
/// of the code blocks. The language is the one of the `languages` of
/// `codeBlockConfig` whose name is the format, such as `yaml` or `toml`.
/// When there is none, the text has no highlighting. The plugin does
/// nothing when the CodeMirror feature is not enabled: the frontmatter
/// stays text then.
///
/// `getLabel` gives the label above the editor, with the ctx of the
/// editor to read the locale from.
export function frontmatterCodeEditor(
  getLabel: (ctx: Ctx) => string
): MilkdownPlugin {
  const plugin = $prose((ctx) => {
    const enabled = useCrepeFeatures(ctx)
      .get()
      .includes(CrepeFeature.CodeMirror)
    if (!enabled) return new Plugin({ key })

    const configSlice = ctx.use(codeBlockConfig.key)

    // Each language is loaded once for the editor, when the first view
    // needs it. A load that fails is not tried again.
    const languages = new Map<string, Promise<LanguageSupport | null>>()
    const loadLanguage = (format: string) => {
      let language = languages.get(format)
      if (!language) {
        language = (async () => {
          const description = LanguageDescription.matchLanguageName(
            configSlice.get().languages,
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

    return new Plugin({
      key,
      props: {
        nodeViews: {
          [type.name]: (node, view, getPos) =>
            new FrontmatterCodeView(node, view, getPos, {
              extensions: configSlice.get().extensions,
              watchExtensions: (onChange) =>
                configSlice.on(({ extensions }) => onChange(extensions)),
              loadLanguage,
              // Read for each view, so a view that is made again after
              // `setLocale` has the new text.
              label: getLabel(ctx),
            }),
        },
        handleKeyDown: (view, event) =>
          moveIntoCodeWithArrowKey(
            view,
            event,
            (nodeType) => nodeType === type
          ),
      },
    })
  })

  return withMeta(plugin, {
    displayName: 'Prose<frontmatterCodeEditor>',
    group: 'Frontmatter',
  })
}
