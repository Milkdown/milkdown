// @vitest-environment node
import { Editor } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { expect, it, onTestFinished } from 'vitest'
import {
  Doc,
  encodeStateAsUpdate,
  encodeStateVector,
  XmlElement,
  XmlText,
} from 'yjs'

import { docToMarkdown, markdownToFragment } from '..'

const markdown = `# Title

Some **strong** and ~~deleted~~ [link](https://milkdown.dev) text.

* [ ] todo
* [x] done

| a  |  b  |
| :- | :-: |
| 1  |  2  |

last
`

async function createEditor(...plugins: Parameters<Editor['use']>[0][]) {
  const editor = Editor.make().enableView(false).use(commonmark)
  plugins.forEach((plugin) => editor.use(plugin))
  await editor.create()
  onTestFinished(async () => {
    await editor.destroy()
  })
  return editor
}

function createDoc() {
  const doc = new Doc()
  onTestFinished(() => doc.destroy())
  return doc
}

it('runs with no DOM', () => {
  expect(typeof document).toBe('undefined')
  expect(typeof window).toBe('undefined')
})

it('writes markdown to a shared document and reads it back', async () => {
  const editor = await createEditor(gfm)
  const doc = createDoc()
  editor.action(markdownToFragment(markdown, doc.getXmlFragment('prosemirror')))
  expect(editor.action(docToMarkdown(doc))).toBe(markdown)
})

it('reads the fragment that select gives', async () => {
  const editor = await createEditor()
  const doc = createDoc()
  editor.action(markdownToFragment('other', doc.getXmlFragment('other')))
  expect(editor.action(docToMarkdown(doc))).toBe('')
  expect(
    editor.action(docToMarkdown(doc, (doc) => doc.getXmlFragment('other')))
  ).toBe('other\n')
})

it('refuses a fragment of the shared document itself', async () => {
  const editor = await createEditor()
  const doc = createDoc()
  const fragment = doc.getXmlFragment('prosemirror')
  editor.action(markdownToFragment('text', fragment))
  expect(() => editor.action(docToMarkdown(doc, () => fragment))).toThrow(
    TypeError
  )
})

it('replaces the old content in one transaction', async () => {
  const editor = await createEditor()
  const doc = createDoc()
  const fragment = doc.getXmlFragment('prosemirror')
  editor.action(markdownToFragment('one\n\ntwo', fragment))
  let updates = 0
  doc.on('update', () => updates++)
  editor.action(markdownToFragment('three', fragment))
  expect(updates).toBe(1)
  expect(editor.action(docToMarkdown(doc))).toBe('three\n')
})

it('keeps the old content when the target is an element with another name', async () => {
  const editor = await createEditor()
  const doc = createDoc()
  const page = new XmlElement('page')
  doc.getXmlFragment('prosemirror').insert(0, [page])
  page.insert(0, [new XmlText('old')])
  expect(() => editor.action(markdownToFragment('new', page))).toThrow(
    TypeError
  )
  expect(page.toString()).toBe('<page>old</page>')
})

it('does not change the shared document when the schema is smaller', async () => {
  const full = await createEditor(gfm)
  const small = await createEditor()
  const doc = createDoc()
  full.action(markdownToFragment(markdown, doc.getXmlFragment('prosemirror')))
  const before = encodeStateAsUpdate(doc)
  const vector = encodeStateVector(doc)

  const result = small.action(docToMarkdown(doc))
  expect(result).toContain('# Title')
  expect(result).not.toContain('| a')
  expect(encodeStateAsUpdate(doc)).toEqual(before)
  expect(encodeStateVector(doc)).toEqual(vector)
  expect(full.action(docToMarkdown(doc))).toBe(markdown)
})
