import { afterEach, describe, expect, it } from 'vitest'

import type { Node as ProseNode } from '../model'

import { InputRule } from '../inputrules'
import { Schema } from '../model'
import { EditorState, TextSelection } from '../state'
import { customInputRules } from '../toolkit/input-rules'
import { EditorView } from '../view'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
    code_block: {
      group: 'block',
      content: 'text*',
      marks: '',
      code: true,
      toDOM: () => ['pre', ['code', 0]],
    },
    text: { group: 'inline' },
  },
  marks: {
    code: { code: true, inclusive: false, toDOM: () => ['code', 0] },
  },
})

const code = schema.marks.code!.create()

let view: EditorView | undefined

afterEach(() => {
  view?.destroy()
  view = undefined
})

// Type `text` at `pos`, the way `prosemirror-view` reports typed text.
function type(doc: ProseNode, pos: number, text: string, rule: InputRule) {
  const place = document.createElement('div')
  document.body.appendChild(place)
  const editor = new EditorView(place, {
    state: EditorState.create({
      doc,
      selection: TextSelection.create(doc, pos),
      plugins: [customInputRules({ rules: [rule] })],
    }),
  })
  view = editor
  const handled = editor.someProp('handleTextInput', (f) =>
    f(editor, pos, pos, text, () => editor.state.tr.insertText(text, pos))
  )
  return { handled: Boolean(handled), text: editor.state.doc.textContent }
}

const arrow = (options?: ConstructorParameters<typeof InputRule>[2]) =>
  new InputRule(/->$/, '→', options)

function paragraph(...children: ProseNode[]) {
  return schema.node('doc', null, [schema.node('paragraph', null, children)])
}

function codeBlock(text: string) {
  return schema.node('doc', null, [
    schema.node('code_block', null, [schema.text(text)]),
  ])
}

describe('customInputRules', () => {
  it('should run a rule in plain text', () => {
    // <p>a-|</p>
    expect(type(paragraph(schema.text('a-')), 3, '>', arrow())).toEqual({
      handled: true,
      text: 'a→',
    })
  })

  describe('inside a code mark', () => {
    // <p><code>a-|b</code></p>
    const doc = () => paragraph(schema.text('a-b', [code]))

    it('should run a rule by default', () => {
      expect(type(doc(), 3, '>', arrow()).text).toBe('a→b')
    })

    it('should skip a rule with `inCodeMark: false`', () => {
      expect(type(doc(), 3, '>', arrow({ inCodeMark: false }))).toEqual({
        handled: false,
        text: 'a-b',
      })
    })
  })

  it('should skip a rule with `inCodeMark: false` when the match starts in a code mark', () => {
    // <p><code>a-</code>|</p>: the caret is outside the span, the `-` is not.
    const doc = paragraph(schema.text('a-', [code]), schema.text(' '))
    expect(type(doc, 3, '>', arrow({ inCodeMark: false })).handled).toBe(false)
  })

  describe('inside a code node', () => {
    it('should skip a rule by default', () => {
      expect(type(codeBlock('a-'), 3, '>', arrow())).toEqual({
        handled: false,
        text: 'a-',
      })
    })

    it('should run a rule with `inCode`', () => {
      expect(type(codeBlock('a-'), 3, '>', arrow({ inCode: true })).text).toBe(
        'a→'
      )
      view?.destroy()
      expect(
        type(codeBlock('a-'), 3, '>', arrow({ inCode: 'only' })).text
      ).toBe('a→')
    })
  })

  it('should skip a rule with `inCode: "only"` outside a code node', () => {
    const rule = arrow({ inCode: 'only' })
    expect(type(paragraph(schema.text('a-')), 3, '>', rule).handled).toBe(false)
  })
})
