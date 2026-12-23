import type { Ctx } from '@milkdown/ctx'
import type { InputRule } from '@milkdown/prose/inputrules'

import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { history, redo, undo } from '@milkdown/prose/history'
import { TextSelection } from '@milkdown/prose/state'
import { $prose, getMarkdown } from '@milkdown/utils'
import { vi } from 'vitest'

import type { FrontmatterOptions } from '..'

import { frontmatter } from '..'

type EditorPlugins = Parameters<Editor['use']>[0]

export interface Options {
  /// The plugins of the editor. The default is the commonmark preset,
  /// then frontmatter.
  plugins?: EditorPlugins[]
  config?: (ctx: Ctx) => void
}

/// Run `fn` against a fresh editor loaded with `defaultValue` and destroy
/// the editor afterwards.
export async function withEditor<T>(
  defaultValue: string,
  fn: (editor: Editor) => T | Promise<T>,
  { plugins = [commonmark, frontmatter], config }: Options = {}
): Promise<T> {
  const editor = Editor.make()
  editor.config((ctx) => {
    ctx.set(defaultValueCtx, defaultValue)
    config?.(ctx)
  })
  for (const plugin of plugins) editor.use(plugin)
  // Outside the try: destroy() never settles on a half-created editor, so
  // a creation failure must propagate directly instead of timing out.
  await editor.create()
  try {
    return await fn(editor)
  } finally {
    await editor.destroy().catch(() => {})
  }
}

export const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)

export const markdownOf = (editor: Editor) => editor.action(getMarkdown())

/// The document that the editor holds, in the notation of
/// `Node.toString`.
export const docOf = (editor: Editor) => viewOf(editor).state.doc.toString()

/// The document that `markdown` loads as, and the markdown that the
/// editor writes for it.
export function load(markdown: string, options?: Options) {
  return withEditor(
    markdown,
    (editor) => ({ doc: docOf(editor), markdown: markdownOf(editor) }),
    options
  )
}

/// The history of ProseMirror, as a plugin of the editor.
export const historyPlugin = $prose(() => history())

/// Take back the last change.
export const undoIn = (editor: Editor) => {
  const view = viewOf(editor)
  return undo(view.state, view.dispatch)
}

/// Do the last change again.
export const redoIn = (editor: Editor) => {
  const view = viewOf(editor)
  return redo(view.state, view.dispatch)
}

/// The selection of the editor, in the notation of `Selection.toJSON`.
export const selectionOf = (editor: Editor) =>
  viewOf(editor).state.selection.toJSON()

/// Put a text selection from `from` to `to`, or a cursor at `from`.
export function select(editor: Editor, from: number, to = from) {
  const view = viewOf(editor)
  const { doc } = view.state
  view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, from, to)))
}

/// Type `text` one character at a time, the way the view gets it from
/// the browser: the input rules see each character first.
export function type(editor: Editor, text: string) {
  const view = viewOf(editor)
  for (const char of text) {
    const { from, to } = view.state.selection
    const insert = () => view.state.tr.insertText(char, from, to)
    const handled = view.someProp('handleTextInput', (f) =>
      f(view, from, to, char, insert)
    )
    if (!handled) view.dispatch(insert())
  }
}

/// Press `key` as the keymaps get it. It returns whether a handler took
/// the key.
export function press(editor: Editor, key: string, init?: KeyboardEventInit) {
  const view = viewOf(editor)
  const event = new KeyboardEvent('keydown', { key, ...init })
  return Boolean(view.someProp('handleKeyDown', (f) => f(view, event)))
}

function dataTransfer(data: Record<string, string>) {
  return { getData: (type: string) => data[type] ?? '', files: [] }
}

/// Paste `data`, a map of MIME types to text, with a paste event on the
/// editor. ProseMirror reads it, calls `transformPasted` and the
/// `handlePaste` props, and pastes it as without the clipboard plugin.
export function paste(editor: Editor, data: Record<string, string>) {
  const view = viewOf(editor)
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: dataTransfer(data) })
  view.dom.dispatchEvent(event)
}

/// Drop `data` at `pos` with a drop event on the editor. JSDOM has no
/// layout, so the view gets `pos` as the place of the mouse.
export function drop(
  editor: Editor,
  data: Record<string, string>,
  pos: number
) {
  const view = viewOf(editor)
  const spy = vi
    .spyOn(view, 'posAtCoords')
    .mockReturnValue({ pos, inside: -1, affinity: 0 })
  try {
    const event = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: dataTransfer(data) })
    view.dom.dispatchEvent(event)
  } finally {
    spy.mockRestore()
  }
}

/// The text of the pattern of an input rule.
export const patternOf = (rule: InputRule) =>
  (rule as unknown as { match: RegExp }).match.source

const custom = { type: 'custom', fence: { open: '<<<', close: '>>>' } }

/// The fences of the formats of `ROUND_TRIP_CASES`.
export const ROUND_TRIP_FENCES: Record<string, [string, string]> = {
  yaml: ['---', '---'],
  toml: ['+++', '+++'],
  custom: ['<<<', '>>>'],
}

/// Texts of a frontmatter, and whether each one comes back the same after
/// the document is written and read again: a name, the options, the
/// format, the text, and the answer.
export const ROUND_TRIP_CASES: Array<
  [string, FrontmatterOptions, string, string, boolean]
> = [
  ['a plain text', ['yaml'], 'yaml', 'a: 1\nb: 2', true],
  ['a closing fence', ['yaml'], 'yaml', 'a: 1\n---\nb: 2', false],
  ['only a closing fence', ['yaml'], 'yaml', '---', false],
  ['a fence at the start', ['yaml'], 'yaml', '---\na: 1', false],
  ['a fence at the end', ['yaml'], 'yaml', 'a: 1\n---', false],
  ['a fence with spaces', ['yaml'], 'yaml', 'a\n---   ', false],
  ['a fence with a tab', ['yaml'], 'yaml', 'a\n---\t', false],
  ['a fence after CR', ['yaml'], 'yaml', 'a\r---\rb', false],
  ['a fence after CRLF', ['yaml'], 'yaml', 'a\r\n---\r\nb', false],
  ['four dashes', ['yaml'], 'yaml', 'a\n----\nb', true],
  ['an indented fence', ['yaml'], 'yaml', 'a\n ---\nb', true],
  ['a tab before a fence', ['yaml'], 'yaml', 'a\n\t---\nb', true],
  ['a fence with text after', ['yaml'], 'yaml', 'a\n--- b\nc', true],
  ['the TOML fence in YAML', ['yaml', 'toml'], 'yaml', 'a\n+++\nb', true],
  ['the YAML fence in TOML', ['yaml', 'toml'], 'toml', 'a\n---\nb', true],
  ['the TOML fence in TOML', ['yaml', 'toml'], 'toml', 'a\n+++   ', false],
  ['blank lines', ['yaml'], 'yaml', '\n\na\n\n', true],
  ['a CR at the start', ['yaml'], 'yaml', '\ra', true],
  ['a CRLF at the end', ['yaml'], 'yaml', 'a\r\n', true],
  ['a CR at the end', ['yaml'], 'yaml', 'a\r', false],
  ['only a CR', ['yaml'], 'yaml', '\r', false],
  ['a U+0000', ['yaml'], 'yaml', 'a\u0000b', false],
  [
    'the closing fence of a custom matter',
    [custom],
    'custom',
    'a\n>>>  \nb',
    false,
  ],
  [
    'the opening fence of a custom matter',
    [custom],
    'custom',
    'a\n<<<\nb',
    true,
  ],
  [
    'the YAML fence in a custom matter',
    ['yaml', custom],
    'custom',
    'a\n---\nb',
    true,
  ],
  ['the custom fence in YAML', ['yaml', custom], 'yaml', 'a\n>>>\nb', true],
]
