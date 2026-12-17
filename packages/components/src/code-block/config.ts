import type { LanguageDescription } from '@codemirror/language'
import type { Extension } from '@codemirror/state'

import { $ctx } from '@milkdown/utils'

import { withMeta } from '../__internal__/meta'

export interface CodeBlockConfig {
  extensions: Extension[]
  languages: LanguageDescription[]
  expandIcon: string
  searchIcon: string
  clearSearchIcon: string
  searchPlaceholder: string
  noResultText: string
  /// The text of the language button of a code block with no language.
  /// It is the name of the button then, so an empty text falls back to
  /// the default, `'Text'`.
  noLanguageText?: string
  copyText: string
  copyIcon: string
  onCopy?: (text: string) => void
  renderLanguage: (language: string, selected: boolean) => string
  renderPreview: (
    language: string,
    content: string,
    applyPreview: (value: null | string | HTMLElement) => void
  ) => void | null | string | HTMLElement
  previewToggleButton: (previewOnlyMode: boolean) => string
  previewLabel: string
  previewOnlyByDefault?: boolean
  previewLoading: string | HTMLElement
}

export const defaultConfig: CodeBlockConfig = {
  extensions: [],
  languages: [],
  expandIcon: '⬇',
  searchIcon: '🔍',
  clearSearchIcon: '⌫',
  searchPlaceholder: 'Search language',
  noResultText: 'No result',
  noLanguageText: 'Text',
  copyText: 'Copy',
  copyIcon: '📋',
  onCopy: () => {},
  renderLanguage: (language) => language,
  renderPreview: () => null,
  previewToggleButton: (previewOnlyMode) => (previewOnlyMode ? 'Edit' : 'Hide'),
  previewLabel: 'Preview',
  previewLoading: 'Loading...',
}

export const codeBlockConfig = $ctx(defaultConfig, 'codeBlockConfigCtx')

withMeta(codeBlockConfig, {
  displayName: 'Config<code-block>',
  group: 'CodeBlock',
})
