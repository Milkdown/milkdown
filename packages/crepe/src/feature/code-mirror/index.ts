import type { Extension } from '@codemirror/state'

import { defaultKeymap, indentWithTab } from '@codemirror/commands'
import { EditorView, keymap } from '@codemirror/view'
import {
  codeBlockComponent,
  codeBlockConfig,
  type CodeBlockConfig,
} from '@milkdown/kit/component/code-block'
import { createSlice, type Ctx } from '@milkdown/kit/ctx'
import { basicSetup } from 'codemirror'

import type { CrepeLocale } from '../../core/locale'
import type { DefineFeature } from '../shared'

import {
  crepeFeatureConfig,
  onCrepeLocale,
  onCrepeTheme,
  useCrepeLocale,
  useCrepeTheme,
} from '../../core/slice'
import {
  chevronDownIcon,
  clearIcon,
  copyIcon,
  editIcon,
  searchIcon,
  visibilityOffIcon,
} from '../../icons'
import { escapeHtml } from '../../utils/html'
import { CrepeFeature } from '../index'

/// The CodeMirror theme of the code blocks. A function gets the name of
/// the theme of the editor, `undefined` when it has none, and is called
/// again each time `setTheme` changes it.
/// ```ts
/// theme: (name) => (name?.endsWith('-dark') ? oneDark : [])
/// ```
export type CodeMirrorTheme =
  | Extension
  | ((name: string | undefined) => Extension)

interface CodeMirrorConfig extends CodeBlockConfig {
  theme: CodeMirrorTheme
  previewToggleIcon: (previewOnlyMode: boolean) => string
  previewToggleText: (previewOnlyMode: boolean) => string
}

export type CodeMirrorFeatureConfig = Partial<CodeMirrorConfig>

const CodeMirrorThemeCtx = createSlice([] as Extension, 'CodeMirrorThemeCtx')

// Crepe colors for the parts that the CodeMirror theme leaves unset.
// They extend CodeMirror's base theme, so any configured theme overrides them.
// A stylesheet that overrides the base theme would also override the
// configured theme.
// `&light` matches when the theme isn't dark, including when there is no theme.
// A dark theme falls back to CodeMirror's own dark colors instead.
const surfaceTheme = EditorView.baseTheme({
  '&light': {
    backgroundColor: 'var(--crepe-color-surface)',
  },
  '&light .cm-gutters': {
    backgroundColor: 'var(--crepe-color-surface)',
    border: 'none',
  },
  '&light .cm-panels': {
    backgroundColor: 'var(--crepe-color-surface)',
    color: 'var(--crepe-color-on-surface)',
  },
  // `basicSetup` highlights the line of the cursor even when the editor
  // isn't focused. Every code block starts with its cursor on the first
  // line, so each of them would show a highlighted first line.
  '&:not(.cm-focused) .cm-activeLine, &:not(.cm-focused) .cm-activeLineGutter':
    {
      backgroundColor: 'transparent',
    },
})

/// Switch the CodeMirror theme of every code block after the editor is
/// created, e.g. when the page switches between light and dark mode.
/// Pass `[]` to drop the theme. It does nothing when the CodeMirror
/// feature is disabled. When the `theme` option of the feature is a
/// function, the next change of the theme of the editor replaces this
/// theme.
/// ```ts
/// import { setCodeMirrorTheme } from '@milkdown/crepe/feature/code-mirror'
/// crepe.editor.action(setCodeMirrorTheme(isDark ? oneDark : []))
/// ```
export function setCodeMirrorTheme(theme: Extension) {
  return (ctx: Ctx) => {
    // The string form keeps the slice out of more than one bundle entry.
    if (!ctx.isInjected('CodeMirrorThemeCtx')) return
    ctx.set<Extension, 'CodeMirrorThemeCtx'>('CodeMirrorThemeCtx', theme)
  }
}

export const codeMirror: DefineFeature<CodeMirrorFeatureConfig> = (
  editor,
  config = {}
) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.CodeMirror))
    .config((ctx) => {
      const { languages = [] } = config
      const themeOption = config.theme ?? []
      // The editor of a builder has the theme slice. A host that adds the
      // feature to an `Editor` of its own has no theme.
      const hasEditorTheme = ctx.isInjected('CrepeThemeCtx')
      // An extension of CodeMirror is an array or an object, never a
      // function.
      const followsTheme = typeof themeOption === 'function'
      // The string form keeps the slice out of more than one bundle entry.
      const tabIndent =
        !ctx.isInjected('CrepeTabIndentCtx') ||
        ctx.get<boolean, 'CrepeTabIndentCtx'>('CrepeTabIndentCtx')
      // Without the Tab binding, Tab leaves the code block, as
      // `tabIndent: false` makes it do in the rest of the editor.
      const keymapExtension = keymap.of(
        tabIndent ? defaultKeymap.concat(indentWithTab) : defaultKeymap
      )
      const buildExtensions = (theme: Extension) => [
        keymapExtension,
        basicSetup,
        theme,
        ...(config.extensions ?? []),
        // Last, so themes that also use the lowest precedence still win.
        surfaceTheme,
      ]

      const texts = (locale: CrepeLocale) => ({
        searchPlaceholder:
          config.searchPlaceholder || locale['code.searchLanguage'],
        copyText: config.copyText || locale['code.copy'],
        noResultText: config.noResultText || locale['code.noResult'],
        noLanguageText: config.noLanguageText || locale['code.noLanguage'],
        previewLabel: config.previewLabel || locale['code.preview'],
        // The preview takes HTML, and a text of the locale is plain.
        previewLoading:
          config.previewLoading || escapeHtml(locale['code.previewLoading']),
      })

      ctx.inject(CodeMirrorThemeCtx, followsTheme ? [] : themeOption)
      ctx.use(CodeMirrorThemeCtx).on((theme) => {
        ctx.update(codeBlockConfig.key, (prev) => ({
          ...prev,
          extensions: buildExtensions(theme),
        }))
      })

      if (followsTheme) {
        const currentName = () =>
          hasEditorTheme ? useCrepeTheme(ctx) : undefined
        // The code blocks are made again by the path of
        // `setCodeMirrorTheme`.
        // The number of the last call of the function.
        let calls = 0
        const apply = (name: string | undefined) => {
          const call = ++calls
          const theme = themeOption(name)
          // The function can set the theme of the editor again, also back
          // to this name. That change has then set its own CodeMirror
          // theme, from a later call.
          if (call !== calls || currentName() !== name) return
          ctx.set(CodeMirrorThemeCtx, theme)
        }
        // First, so that a change in the first call is applied too.
        if (hasEditorTheme) onCrepeTheme(ctx, apply)
        apply(currentName())
      }

      ctx.update(codeBlockConfig.key, (defaultConfig) => ({
        extensions: buildExtensions(ctx.get(CodeMirrorThemeCtx)),
        languages,

        expandIcon: config.expandIcon || chevronDownIcon,
        searchIcon: config.searchIcon || searchIcon,
        clearSearchIcon: config.clearSearchIcon || clearIcon,
        copyIcon: config.copyIcon || copyIcon,
        onCopy: config.onCopy || (() => {}),
        renderLanguage: config.renderLanguage || defaultConfig.renderLanguage,
        renderPreview: config.renderPreview || defaultConfig.renderPreview,
        previewToggleButton: (previewOnlyMode) => {
          const icon =
            config.previewToggleIcon?.(previewOnlyMode) ||
            (previewOnlyMode ? editIcon : visibilityOffIcon)
          const text =
            config.previewToggleText?.(previewOnlyMode) ||
            // The button takes HTML, and a text of the locale is plain.
            escapeHtml(
              useCrepeLocale(ctx)[previewOnlyMode ? 'code.edit' : 'code.hide']
            )
          return [icon, text].map((v) => v.trim()).join(' ')
        },
        previewOnlyByDefault:
          config.previewOnlyByDefault ?? defaultConfig.previewOnlyByDefault,
        ...texts(useCrepeLocale(ctx)),
      }))
      // Only the texts are set again, so the theme and what the host has
      // set on the config since then stay.
      onCrepeLocale(ctx, (locale) => {
        ctx.update(codeBlockConfig.key, (prev) => ({
          ...prev,
          ...texts(locale),
        }))
      })
    })
    .use(codeBlockComponent)
}

codeMirror.requires = ['CodeBlock']
