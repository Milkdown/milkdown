import type { Ctx } from '@milkdown/ctx'
import type { InputRule } from '@milkdown/prose/inputrules'

import {
  defaultValueCtx,
  Editor,
  editorStateOptionsCtx,
  inputRulesCtx,
  schemaCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { TextSelection } from '@milkdown/prose/state'
import { afterEach, describe, expect, it } from 'vitest'

import { frontmatter, remarkFrontmatterPlugin } from '..'
import { docOf, markdownOf, patternOf, type, viewOf } from './test-utils'

const markdown = '---\na: 1\n---\n\n+++\nb = 2\n+++\n'

// The editors that a test created. They are destroyed after the test,
// also when a later creation or a check fails.
const created: Editor[] = []

afterEach(async () => {
  await Promise.all(
    created.splice(0).map((editor) => editor.destroy().catch(() => {}))
  )
})

async function create(
  plugins: Parameters<Editor['use']>[0][],
  config?: (ctx: Ctx) => void
) {
  const editor = Editor.make().config((ctx) => {
    ctx.set(defaultValueCtx, markdown)
    config?.(ctx)
  })
  for (const plugin of plugins) editor.use(plugin)
  await editor.create()
  created.push(editor)
  return editor
}

describe('two editors on one page', () => {
  it('do not change each other', async () => {
    const plain = await create([commonmark])
    const withMatter = await create([commonmark, frontmatter])
    const plainAgain = await create([commonmark])
    expect(docOf(withMatter)).toBe(
      'doc(frontmatter("a: 1"), paragraph("+++", hardbreak, "b = 2", hardbreak, "+++"))'
    )
    expect(docOf(plain)).toBe(
      'doc(hr, heading("a: 1"), paragraph("+++", hardbreak, "b = 2", hardbreak, "+++"))'
    )
    expect(docOf(plainAgain)).toBe(docOf(plain))

    expect(markdownOf(withMatter)).toBe(markdown)
    expect(markdownOf(plain)).toBe('***\n\n## a: 1\n\n+++\nb = 2\n+++\n')

    const contentOf = (editor: Editor) =>
      editor.ctx.get(schemaCtx).topNodeType.spec.content
    expect(contentOf(withMatter)).toBe('frontmatter? block+')
    expect(contentOf(plain)).toBe('block+')
    expect(contentOf(plainAgain)).toBe('block+')
    expect(plain.ctx.get(schemaCtx).nodes.frontmatter).toBeUndefined()
  })

  it('keep the options of each editor', async () => {
    const toml = await create([commonmark, frontmatter], (ctx) =>
      ctx.set(remarkFrontmatterPlugin.options.key, 'toml')
    )
    const yaml = await create([commonmark, frontmatter])
    expect(docOf(toml)).toBe(
      'doc(hr, heading("a: 1"), paragraph("+++", hardbreak, "b = 2", hardbreak, "+++"))'
    )
    expect(docOf(yaml)).toBe(
      'doc(frontmatter("a: 1"), paragraph("+++", hardbreak, "b = 2", hardbreak, "+++"))'
    )
    expect(yaml.ctx.get(remarkFrontmatterPlugin.options.key)).toBe('yaml')
  })

  it('give the same result when the editor is created again', async () => {
    const editor = await create([commonmark, frontmatter])
    await editor.create()
    expect(docOf(editor)).toBe(
      'doc(frontmatter("a: 1"), paragraph("+++", hardbreak, "b = 2", hardbreak, "+++"))'
    )
    expect(editor.ctx.get(schemaCtx).topNodeType.spec.content).toBe(
      'frontmatter? block+'
    )
  })
})

describe('the editing plugins', () => {
  it('leave no trace when they are removed', async () => {
    const editor = await create([commonmark, frontmatter])
    // The keys of the ProseMirror plugins of the package.
    const keysOf = (editor: Editor) =>
      viewOf(editor)
        .state.plugins.map(
          (plugin) => (plugin as unknown as { key: string }).key
        )
        .filter((key) => key.includes('FRONTMATTER'))
    expect(keysOf(editor)).toHaveLength(2)
    const ruleCount = (rules: InputRule[]) =>
      rules.filter((rule) => patternOf(rule) === '^(?:---)$').length
    expect(ruleCount(editor.ctx.get(inputRulesCtx))).toBe(1)
    // A document that starts with a frontmatter gets a first selection
    // in the body.
    const withMatter = viewOf(editor).state.doc
    expect(withMatter.firstChild?.type.name).toBe('frontmatter')
    const optionsFor = () =>
      editor.ctx.get(editorStateOptionsCtx)({
        schema: withMatter.type.schema,
        doc: withMatter,
      })
    expect(optionsFor().selection?.from).toBe(7)

    await editor.remove(frontmatter)
    await editor.create()
    expect(ruleCount(editor.ctx.get(inputRulesCtx))).toBe(0)
    // `---` at the start makes a thematic break again.
    const view = viewOf(editor)
    const tr = view.state.tr.delete(0, view.state.doc.content.size)
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 1)))
    expect(docOf(editor)).toBe('doc(paragraph)')
    type(editor, '---')
    expect(docOf(editor)).toBe('doc(hr)')

    // No state option of the plugin is left.
    expect(optionsFor().selection).toBeUndefined()
    // No ProseMirror plugin of the package is left.
    expect(keysOf(editor)).toEqual([])
  })

  it('run only in the editor that uses them', async () => {
    const plain = await create([commonmark], (ctx) =>
      ctx.set(defaultValueCtx, '')
    )
    const withMatter = await create([commonmark, frontmatter], (ctx) =>
      ctx.set(defaultValueCtx, '')
    )
    type(plain, '---')
    type(withMatter, '---')
    expect(docOf(plain)).toBe('doc(hr)')
    expect(docOf(withMatter)).toBe('doc(frontmatter, paragraph)')
  })
})
