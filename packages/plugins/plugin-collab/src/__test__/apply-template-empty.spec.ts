import type { Editor } from '@milkdown/core'
import type { Node, Schema } from '@milkdown/prose/model'

import { parserCtx } from '@milkdown/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  prosemirrorToYXmlFragment,
  yXmlFragmentToProseMirrorRootNode,
} from 'y-prosemirror'
import { Doc } from 'yjs'

import { createEditor, serviceOf, viewOf } from './test-utils'

const template = '# Template'

type Build = (schema: Schema, parse: (markdown: string) => Node) => Node | null

const emptyCases: Array<[string, Build]> = [
  ['no blocks', () => null],
  ['one empty paragraph', (s) => s.node('doc', null, [s.node('paragraph')])],
  [
    'several empty paragraphs',
    (s) =>
      s.node('doc', null, [
        s.node('paragraph'),
        s.node('paragraph'),
        s.node('paragraph'),
      ]),
  ],
  [
    'an empty heading',
    (s) => s.node('doc', null, [s.node('heading', { level: 1 })]),
  ],
  [
    'an empty list item',
    (s) =>
      s.node('doc', null, [
        s.node('bullet_list', null, [
          s.node('list_item', null, [s.node('paragraph')]),
        ]),
      ]),
  ],
  ['an empty code block', (s) => s.node('doc', null, [s.node('code_block')])],
  [
    'an empty blockquote',
    (s) =>
      s.node('doc', null, [s.node('blockquote', null, [s.node('paragraph')])]),
  ],
]

const contentCases: Array<[string, Build]> = [
  ['an image only', (_, parse) => parse('![a](b.png)')],
  ['a horizontal rule only', (_, parse) => parse('---')],
  [
    'a hard break only',
    (s) =>
      s.node('doc', null, [s.node('paragraph', null, [s.node('hardbreak')])]),
  ],
  ['an image in a blockquote', (_, parse) => parse('> ![a](b.png)')],
  ['an image in a list item', (_, parse) => parse('- ![a](b.png)')],
  ['text with a hard break', (_, parse) => parse('a  \nb')],
  [
    'an empty paragraph, then a horizontal rule',
    (s) => s.node('doc', null, [s.node('paragraph'), s.node('hr')]),
  ],
]

describe('applyTemplate with the default condition', () => {
  let editor: Editor

  beforeEach(async () => {
    editor = await createEditor()
  })

  afterEach(async () => {
    await editor.destroy()
  })

  /// Make a fragment in a new doc and fill it with the node of `build`.
  function makeFragment(build: Build) {
    const { schema } = viewOf(editor).state
    const parse = (markdown: string) => {
      const node = editor.ctx.get(parserCtx)(markdown)
      if (!node) throw new Error(`Cannot parse: ${markdown}`)
      return node
    }
    const fragment = new Doc().getXmlFragment('file-a')
    const node = build(schema, parse)
    if (node) prosemirrorToYXmlFragment(node, fragment)
    return fragment
  }

  it.each(emptyCases)('writes the template into %s', (_, build) => {
    const fragment = makeFragment(build)

    serviceOf(editor).bindXmlFragment(fragment).applyTemplate(template)

    const { schema } = viewOf(editor).state
    const node = yXmlFragmentToProseMirrorRootNode(fragment, schema)
    expect(node.childCount).toBe(1)
    expect(node.firstChild?.type.name).toBe('heading')
    expect(node.textContent).toBe('Template')
  })

  it.each(contentCases)('keeps %s', (_, build) => {
    const fragment = makeFragment(build)
    const before = fragment.toString()
    expect(before).not.toBe('')

    serviceOf(editor).bindXmlFragment(fragment).applyTemplate(template)

    expect(fragment.toString()).toBe(before)
  })

  it('uses a custom condition in place of the default', () => {
    const service = serviceOf(editor)

    const emptyFragment = makeFragment(emptyCases[1]![1])
    const emptyBefore = emptyFragment.toString()
    service.bindXmlFragment(emptyFragment).applyTemplate(template, () => false)
    expect(emptyFragment.toString()).toBe(emptyBefore)

    const imageFragment = makeFragment(contentCases[0]![1])
    service.bindXmlFragment(imageFragment).applyTemplate(template, () => true)
    const { schema } = viewOf(editor).state
    const node = yXmlFragmentToProseMirrorRootNode(imageFragment, schema)
    expect(node.textContent).toBe('Template')
    expect(node.childCount).toBe(1)
  })
})
