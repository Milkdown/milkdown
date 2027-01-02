import { describe, expect, it, onTestFinished } from 'vitest'

import type { InputRule } from '../inputrules'

import { inputRules } from '../inputrules'
import { Schema } from '../model'
import { EditorState } from '../state'
import { customInputRules, markRule } from '../toolkit/input-rules'
import { EditorView } from '../view'

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'text*', toDOM: () => ['p', 0] },
    text: {},
  },
  marks: { highlight: { toDOM: () => ['mark', 0] } },
})
const highlight = schema.marks.highlight!
const regexp = /=([^=]+)=$/

// Send each item of `texts` as one text input.
function type(
  rule: InputRule,
  createPlugin: typeof customInputRules,
  texts: string[]
) {
  const place = document.createElement('div')
  document.body.appendChild(place)
  const view = new EditorView(place, {
    state: EditorState.create({
      schema,
      plugins: [createPlugin({ rules: [rule] })],
    }),
  })
  onTestFinished(() => {
    view.destroy()
    place.remove()
  })
  for (const text of texts) {
    const { from, to } = view.state.selection
    const insert = () => view.state.tr.insertText(text, from, to)
    const handled = view.someProp('handleTextInput', (f) =>
      f(view, from, to, text, insert)
    )
    if (!handled) view.dispatch(insert())
  }
  return view.state.doc.toString()
}

describe.each([
  ['customInputRules', customInputRules],
  ['inputRules', inputRules],
])('markRule with %s', (_, createPlugin) => {
  const same = markRule(regexp, highlight, { transformText: (o) => o.text })

  it.each([
    ['without transformText', markRule(regexp, highlight)],
    ['with transformText', same],
  ])('ignores a match inside one long text input %s', (_, rule) => {
    expect(type(rule, createPlugin, ['hello =a='])).toBe(
      'doc(paragraph("hello =a="))'
    )
  })

  it.each([
    ['without transformText', markRule(regexp, highlight)],
    ['with transformText', same],
  ])('creates the mark %s', (_, rule) => {
    expect(type(rule, createPlugin, ['x =a', '='])).toBe(
      'doc(paragraph("x ", highlight("a")))'
    )
  })

  it.each([
    ['without transformText', markRule(regexp, highlight)],
    ['with transformText', same],
  ])('keeps content that comes with the closing delimiter %s', (_, rule) => {
    expect(type(rule, createPlugin, ['x =a', 'b='])).toBe(
      'doc(paragraph("x =ab="))'
    )
  })

  it('runs the regexp on the changed text', () => {
    const rule = markRule(regexp, highlight, {
      transformText: ({ text }) => text.replace('=', '-'),
    })
    expect(type(rule, createPlugin, ['=a', '='])).toBe('doc(paragraph("=a="))')
  })
})
