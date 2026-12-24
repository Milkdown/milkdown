import type { Node } from '@milkdown/prose/model'

import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorViewCtx,
  parserCtx,
  serializerCtx,
} from '@milkdown/core'
import {
  frontmatter,
  remarkFrontmatterPlugin,
} from '@milkdown/plugin-frontmatter'
import { commonmark } from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { history } from '@milkdown/prose/history'
import { $prose, getMarkdown } from '@milkdown/utils'

import {
  clearDiffReviewCmd,
  diff,
  diffConfig,
  diffPluginKey,
  type DiffConfig,
} from '..'

export interface Setup {
  isRemoteTransaction?: DiffConfig['isRemoteTransaction']
  /// Install the plugins of `@milkdown/plugin-frontmatter`. The default
  /// is true.
  frontmatter?: boolean
  /// The formats of the frontmatter.
  formats?: ('yaml' | 'toml')[]
  /// Install the history.
  history?: boolean
  /// Install the gfm preset.
  gfm?: boolean
}

const historyPlugin = $prose(() => history())

/// Make an editor with commonmark, the frontmatter plugins and diff.
export async function createEditor(value: string, setup: Setup = {}) {
  const editor = Editor.make().config((ctx) => {
    ctx.set(defaultValueCtx, value)
    if (setup.isRemoteTransaction)
      ctx.update(diffConfig.key, (prev) => ({
        ...prev,
        isRemoteTransaction: setup.isRemoteTransaction,
      }))
    if (setup.formats)
      ctx.set(remarkFrontmatterPlugin.options.key, setup.formats)
  })
  editor.use(commonmark)
  if (setup.gfm) editor.use(gfm)
  if (setup.frontmatter !== false) editor.use(frontmatter)
  if (setup.history) editor.use(historyPlugin)
  editor.use(diff)
  await editor.create()
  return editor
}

/// One editor for each setup, so a long run does not make an editor for
/// each case. `load` ends the review and puts `markdown` in the doc, as
/// a new editor with that value has it. Call `destroy` at the end.
export function editorPool() {
  const editors = new Map<string, Editor>()
  return {
    async load(markdown: string, setup: Setup = {}) {
      const key = JSON.stringify(setup)
      let editor = editors.get(key)
      if (!editor) {
        editor = await createEditor(markdown, setup)
        editors.set(key, editor)
        return editor
      }
      call(editor, clearDiffReviewCmd.key)
      const view = viewOf(editor)
      const doc = parse(editor, markdown)
      view.dispatch(
        view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content)
      )
      return editor
    },
    async destroy() {
      await Promise.all([...editors.values()].map((e) => e.destroy()))
      editors.clear()
    },
  }
}

export const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)
export const docOf = (editor: Editor) => viewOf(editor).state.doc
export const diffStateOf = (editor: Editor) =>
  diffPluginKey.getState(viewOf(editor).state)
export const markdownOf = (editor: Editor) => editor.action(getMarkdown())
export const parse = (editor: Editor, markdown: string): Node =>
  editor.ctx.get(parserCtx)(markdown)
/// The markdown that the editor writes for the doc that `markdown` gives.
export const meaningOf = (editor: Editor, markdown: string) =>
  editor.ctx.get(serializerCtx)(parse(editor, markdown))
export const call = (editor: Editor, key: any, payload?: unknown): boolean =>
  editor.ctx.get(commandsCtx).call(key, payload)

/// A deterministic source of numbers from 0 to 1.
export function random(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
