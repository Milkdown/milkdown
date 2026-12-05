import { describe, expect, it, onTestFinished } from 'vitest'

import type { Mark, Node as ProseNode } from '../model'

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

// Type `text` at `pos`, the way `prosemirror-view` reports typed text.
// `storedMarks` are the marks that the user turned on or off for that text.
// With `to`, the text replaces the selection from `pos` to `to`.
function type(
  doc: ProseNode,
  pos: number,
  text: string,
  rule: InputRule,
  { storedMarks, to = pos }: { storedMarks?: readonly Mark[]; to?: number } = {}
) {
  const place = document.createElement('div')
  document.body.appendChild(place)
  const editor = new EditorView(place, {
    state: EditorState.create({
      doc,
      selection: TextSelection.create(doc, pos, to),
      plugins: [customInputRules({ rules: [rule] })],
    }),
  })
  onTestFinished(() => editor.destroy())
  if (storedMarks) editor.dispatch(editor.state.tr.setStoredMarks(storedMarks))
  const handled = editor.someProp('handleTextInput', (f) =>
    f(editor, pos, to, text, () => editor.state.tr.insertText(text, pos, to))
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

  it('should skip a rule with `inCodeMark: false` when the text replaces the start of a code mark', () => {
    // <p>a-[<code>b]c</code></p>: the text that replaces `b` is typed as code.
    const rule = arrow({ inCodeMark: false })
    const doc = paragraph(schema.text('a-'), schema.text('bc', [code]))
    expect(type(doc, 3, '>', rule, { to: 4 })).toEqual({
      handled: false,
      text: 'a-bc',
    })
  })

  describe('with stored marks', () => {
    it('should skip a rule with `inCodeMark: false` when a code mark is turned on', () => {
      // <p>a-|</p>, and the next character is typed as code.
      const rule = arrow({ inCodeMark: false })
      const doc = paragraph(schema.text('a-'))
      expect(type(doc, 3, '>', rule, { storedMarks: [code] }).handled).toBe(
        false
      )
    })

    it('should run a rule with `inCodeMark: false` when the code mark is turned off', () => {
      // <p>a-|<code>b</code></p>, and the next character is typed as text.
      const rule = arrow({ inCodeMark: false })
      const doc = paragraph(schema.text('a-'), schema.text('b', [code]))
      expect(type(doc, 3, '>', rule, { storedMarks: [] }).text).toBe('a→b')
    })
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
