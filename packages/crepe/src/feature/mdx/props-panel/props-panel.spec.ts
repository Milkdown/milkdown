import type { EditorView } from '@milkdown/kit/prose/view'

import { editorViewCtx, parserCtx, serializerCtx } from '@milkdown/kit/core'
import {
  mdxComponentsConfig,
  type MdxComponentRender,
} from '@milkdown/kit/plugin/mdx'
import { undo, undoDepth } from '@milkdown/kit/prose/history'
import { NodeSelection, TextSelection } from '@milkdown/kit/prose/state'
import { replaceAll } from '@milkdown/kit/utils'
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { nextTick } from 'vue'

import type { MdxComponentSpec } from '../index'

import { CrepeBuilder } from '../../../core'
import { isValidMdxExpression } from '../expression'
import { mdx } from '../index'
import { closestJsx, findPropsTarget } from './target'

const Card: MdxComponentSpec = {
  content: 'block',
  label: 'Card box',
  props: {
    title: { type: 'string', default: 'Hello', label: 'Title' },
    count: { type: 'number' },
    open: { type: 'boolean' },
    tone: { type: 'enum', options: ['info', 'warning'], default: 'info' },
    onPick: { type: 'expression' },
  },
}
const Plain: MdxComponentSpec = { content: 'block' }
const Badge: MdxComponentSpec = {
  content: 'inline',
  props: { kind: { type: 'enum', options: ['a', 'b'], required: true } },
}

/// The editors of one suite. Each one is destroyed after its test. It
/// gives the function that creates an editor.
function useEditors() {
  const editors: CrepeBuilder[] = []

  afterEach(async () => {
    await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
    document.body.replaceChildren()
  })

  return async (
    markdown: string,
    components: Record<string, MdxComponentSpec> = { Card, Plain, Badge },
    parent: ParentNode = document.body
  ) => {
    const root = document.createElement('div')
    parent.append(root)
    const builder = new CrepeBuilder({ root, defaultValue: markdown })
    builder.addFeature(mdx, { components })
    editors.push(builder)
    await builder.create()
    const view = builder.editor.ctx.get(editorViewCtx)
    return { builder, view }
  }
}

function posOf(view: EditorView, text: string) {
  let pos = -1
  view.state.doc.descendants((node, at) => {
    if (pos >= 0) return false
    if (node.isText && node.text!.includes(text))
      pos = at + node.text!.indexOf(text)
    return pos < 0
  })
  if (pos < 0) throw new Error(`No text ${text}`)
  return pos
}

function jsxPos(view: EditorView, name: string, nth = 0) {
  let pos = -1
  let seen = 0
  view.state.doc.descendants((node, at) => {
    if (pos >= 0) return false
    if (node.attrs.name === name && seen++ === nth) pos = at
    return pos < 0
  })
  return pos
}

async function cursorAt(view: EditorView, text: string) {
  view.focus()
  const pos = posOf(view, text)
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
  )
  await nextTick()
}

const panel = () =>
  document.querySelector<HTMLElement>('.milkdown-mdx-props-panel')!
const label = () => panel().querySelector('.mdx-props-label')?.textContent
const shown = () => panel().dataset.show === 'true'
const editButton = () =>
  panel().querySelector<HTMLButtonElement>('.mdx-props-edit')!
const field = (name: string) =>
  panel().querySelector<HTMLElement>(`.mdx-prop-field[data-name="${name}"]`)
const control = <T extends HTMLElement = HTMLInputElement>(name: string) =>
  field(name)!.querySelector<T>('input, select, textarea')!

const press = (type: 'pointerdown' | 'pointercancel') =>
  new Event(type, { bubbles: true, composed: true })
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))

async function openForm() {
  editButton().click()
  await nextTick()
}

async function type(name: string, text: string, how: 'blur' | 'enter') {
  const input = control(name)
  input.focus()
  input.value = text
  input.dispatchEvent(new Event('input'))
  if (how === 'enter')
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )
  else input.dispatchEvent(new FocusEvent('blur'))
  await nextTick()
}

async function choose(name: string, value: string) {
  const select = control<HTMLSelectElement>(name)
  select.value = value
  select.dispatchEvent(new Event('change'))
  await nextTick()
}

async function toggle(name: string) {
  control(name).click()
  await nextTick()
}

const card = (attributes: string, content = 'Body') =>
  `<Card${attributes}>\n  ${content}\n</Card>\n`

describe('target picking', () => {
  const create = useEditors()

  test('the element that is node selected', async () => {
    const { view, builder } = await create(card(' title="a"'))
    const pos = jsxPos(view, 'Card')
    view.dispatch(
      view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos))
    )
    const config = builder.editor.ctx.get(mdxComponentsConfig.key)
    expect(findPropsTarget(view.state, config, true)).toMatchObject({
      pos,
      name: 'Card',
    })
  })

  test('the element around the cursor', async () => {
    const { view, builder } = await create(card(''))
    await cursorAt(view, 'Body')
    const config = builder.editor.ctx.get(mdxComponentsConfig.key)
    expect(findPropsTarget(view.state, config, true)?.name).toBe('Card')
    expect(shown()).toBe(true)
    expect(label()).toBe('Card box')
  })

  test('the closest element wins', async () => {
    const markdown =
      '<Plain>\n  <Card>\n    Inner\n  </Card>\n\n  Outer\n</Plain>\n'
    const { view, builder } = await create(markdown)
    const config = builder.editor.ctx.get(mdxComponentsConfig.key)

    await cursorAt(view, 'Inner')
    expect(findPropsTarget(view.state, config, true)?.name).toBe('Card')
    expect(shown()).toBe(true)

    // The closest element has no props, so there is no panel. The one
    // around it does not count.
    await cursorAt(view, 'Outer')
    expect(closestJsx(view.state)?.node.attrs.name).toBe('Plain')
    expect(findPropsTarget(view.state, config, true)).toBeNull()
    expect(shown()).toBe(false)
  })

  test('the closest element of an inline component', async () => {
    const { view } = await create('Press <Badge kind="a">key</Badge> now\n')
    await cursorAt(view, 'key')
    expect(shown()).toBe(true)
    expect(label()).toBe('Badge')
  })

  test('nothing for a component that is not known', async () => {
    const { view, builder } = await create('<Other>\n  Body\n</Other>\n')
    await cursorAt(view, 'Body')
    const config = builder.editor.ctx.get(mdxComponentsConfig.key)
    expect(closestJsx(view.state)).not.toBeNull()
    expect(findPropsTarget(view.state, config, true)).toBeNull()
    expect(shown()).toBe(false)
  })

  test('nothing for a component without props', async () => {
    const { view } = await create('<Plain>\n  Body\n</Plain>\n')
    await cursorAt(view, 'Body')
    expect(shown()).toBe(false)
  })

  test('nothing outside an element', async () => {
    const { view } = await create(`Before\n\n${card('')}`)
    await cursorAt(view, 'Before')
    expect(shown()).toBe(false)
  })

  test('nothing in a read-only editor', async () => {
    const { view, builder } = await create(card(''))
    const config = builder.editor.ctx.get(mdxComponentsConfig.key)
    builder.setReadonly(true)
    await cursorAt(view, 'Body')
    expect(findPropsTarget(view.state, config, false)).toBeNull()
    expect(shown()).toBe(false)
  })

  test('nothing while the editor does not have the focus', async () => {
    const { view } = await create(card(''))
    await cursorAt(view, 'Body')
    expect(shown()).toBe(true)
    view.dom.blur()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(shown()).toBe(false)
  })

  test('the panel does not take the focus when it shows', async () => {
    const { view } = await create(card(''))
    await cursorAt(view, 'Body')
    expect(shown()).toBe(true)
    expect(view.hasFocus()).toBe(true)
  })
})

describe('the form', () => {
  const create = useEditors()

  test('is closed for each new element, and the button toggles it', async () => {
    const { view } = await create(`${card('')}\n${card('', 'Second')}`)
    await cursorAt(view, 'Body')
    expect(panel().querySelector('form')).toBeNull()
    expect(editButton().getAttribute('aria-expanded')).toBe('false')

    await openForm()
    expect(panel().querySelector('form')).not.toBeNull()
    expect(editButton().getAttribute('aria-expanded')).toBe('true')

    // Typing in the element keeps the form open.
    view.dispatch(view.state.tr.insertText('x'))
    await nextTick()
    expect(panel().querySelector('form')).not.toBeNull()

    await cursorAt(view, 'Second')
    expect(panel().querySelector('form')).toBeNull()

    await openForm()
    await openForm()
    expect(panel().querySelector('form')).toBeNull()
  })

  test('has a field with a label for each prop, in order', async () => {
    const { view } = await create(card(''))
    await cursorAt(view, 'Body')
    await openForm()
    const fields = [...panel().querySelectorAll('.mdx-prop-field')]
    expect(fields.map((field) => field.getAttribute('data-name'))).toEqual([
      'title',
      'count',
      'open',
      'tone',
      'onPick',
    ])
    for (const field of fields) {
      const control = field.querySelector('input, select, textarea')!
      const label = field.querySelector('label')!
      expect(label.htmlFor).toBe(control.id)
    }
    expect(fields[0]!.querySelector('label')!.textContent).toBe('Title')
    expect(control('title').placeholder).toBe('Hello')
    expect(control('title').value).toBe('')
  })

  test('closes with Escape and gives the focus back to the editor', async () => {
    const { view } = await create(card(''))
    await cursorAt(view, 'Body')
    const selection = view.state.selection
    await openForm()
    control('title').focus()
    expect(view.hasFocus()).toBe(false)

    control('title').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    )
    await nextTick()
    expect(panel().querySelector('form')).toBeNull()
    expect(view.hasFocus()).toBe(true)
    expect(view.state.selection.eq(selection)).toBe(true)
  })

  test('stays open while the focus is in it', async () => {
    const { view } = await create(card(''))
    await cursorAt(view, 'Body')
    await openForm()
    control('title').focus()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(view.hasFocus()).toBe(false)
    expect(shown()).toBe(true)
    expect(panel().querySelector('form')).not.toBeNull()
  })

  test('stays open while the focus is in it in a shadow root', async () => {
    // jsdom reads as Safari, where the editor asks for a command to find
    // the selection in a shadow root. jsdom does not have the method.
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: () => false,
    })
    onTestFinished(() => {
      Reflect.deleteProperty(document, 'execCommand')
    })

    const host = document.createElement('div')
    document.body.append(host)
    const shadow = host.attachShadow({ mode: 'open' })
    const { view } = await create(card(''), undefined, shadow)
    await cursorAt(view, 'Body')
    const panel = shadow.querySelector<HTMLElement>(
      '.milkdown-mdx-props-panel'
    )!
    panel.querySelector<HTMLButtonElement>('.mdx-props-edit')!.click()
    await nextTick()

    const title = panel.querySelector<HTMLTextAreaElement>(
      '.mdx-prop-field[data-name="title"] textarea'
    )!
    title.focus()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    // The document sees the host and not the field.
    expect(document.activeElement).toBe(host)
    expect(panel.dataset.show).toBe('true')
    expect(panel.querySelector('form')).not.toBeNull()

    // The button writes the field before the form goes away.
    title.value = 'New'
    title.dispatchEvent(new Event('input'))
    const button = panel.querySelector<HTMLButtonElement>('.mdx-props-edit')!
    button.addEventListener('focus', () =>
      title.dispatchEvent(new FocusEvent('blur'))
    )
    button.click()
    await nextTick()
    expect(panel.querySelector('form')).toBeNull()
    expect(view.state.doc.firstChild!.attrs.attributes).toEqual([
      { type: 'mdxJsxAttribute', name: 'title', value: 'New' },
    ])
  })

  test('the button closes the form from a field and writes the field', async () => {
    const { view, builder } = await create(card(''))
    await cursorAt(view, 'Body')
    await openForm()
    const title = control('title')
    title.focus()
    title.value = 'Hi'
    title.dispatchEvent(new Event('input'))

    await openForm()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(builder.getMarkdown()).toBe(card(' title="Hi"'))
    expect(panel().querySelector('form')).toBeNull()
    expect(shown()).toBe(true)
    expect(document.activeElement).toBe(editButton())
  })

  // On iOS Safari a touch on the button takes the focus from the editor,
  // and the button does not get it.
  test('opens after a press that took the focus from the editor', async () => {
    const { view } = await create(card(''))
    await cursorAt(view, 'Body')
    editButton().dispatchEvent(press('pointerdown'))
    view.dom.blur()
    await frame()
    expect(shown()).toBe(true)
    await openForm()
    await frame()
    expect(shown()).toBe(true)
    expect(panel().querySelector('form')).not.toBeNull()
    expect(document.activeElement).toBe(editButton())
  })

  test('hides after a press that was canceled', async () => {
    const { view } = await create(card(''))
    await cursorAt(view, 'Body')
    editButton().dispatchEvent(press('pointerdown'))
    editButton().dispatchEvent(press('pointercancel'))
    view.dom.blur()
    await frame()
    expect(shown()).toBe(false)
  })

  test('hides after a press on it and then a press out of it', async () => {
    const { view } = await create(card(''))
    await cursorAt(view, 'Body')
    editButton().dispatchEvent(press('pointerdown'))
    view.dom.blur()
    await frame()
    expect(shown()).toBe(true)
    document.body.dispatchEvent(press('pointerdown'))
    await frame()
    expect(shown()).toBe(false)
  })

  test('the button used from the keyboard moves the focus to the form', async () => {
    const { view } = await create(card(''))
    await cursorAt(view, 'Body')
    editButton().focus()
    await openForm()
    await nextTick()
    expect(document.activeElement).toBe(control('title'))
  })

  test('closes with Escape in the editor', async () => {
    const { view } = await create(card(''))
    await cursorAt(view, 'Body')
    await openForm()
    view.dom.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    )
    await nextTick()
    expect(panel().querySelector('form')).toBeNull()
  })
})

describe('writing the props', () => {
  const create = useEditors()

  test('each field type', async () => {
    const { view, builder } = await create(card(''))
    await cursorAt(view, 'Body')
    await openForm()

    await type('title', 'Hi', 'blur')
    expect(builder.getMarkdown()).toBe(card(' title="Hi"'))

    await type('count', '3', 'enter')
    expect(builder.getMarkdown()).toBe(card(' title="Hi" count={3}'))

    await toggle('open')
    expect(builder.getMarkdown()).toBe(card(' title="Hi" count={3} open'))

    await choose('tone', 'warning')
    expect(builder.getMarkdown()).toBe(
      card(' title="Hi" count={3} open tone="warning"')
    )

    await type('onPick', '() => pick(1)', 'enter')
    expect(builder.getMarkdown()).toBe(
      card(' title="Hi" count={3} open tone="warning" onPick={() => pick(1)}')
    )

    // Removing.
    await toggle('open')
    await type('title', '', 'blur')
    await choose('tone', '')
    await type('count', '', 'enter')
    await type('onPick', '', 'enter')
    expect(builder.getMarkdown()).toBe(card(''))
  })

  test('the form shows the new values and keeps the focus', async () => {
    const { view } = await create(card(' count={2}'))
    await cursorAt(view, 'Body')
    await openForm()
    expect(control('count').value).toBe('2')
    await type('count', '5', 'enter')
    expect(control('count').value).toBe('5')
    expect(document.activeElement).toBe(control('count'))
  })

  test('moving the focus to the next field writes and keeps the form', async () => {
    const { view, builder } = await create(card(''))
    await cursorAt(view, 'Body')
    await openForm()
    const title = control('title')
    title.focus()
    title.value = 'Hi'
    title.dispatchEvent(new Event('input'))
    control('count').focus()
    await nextTick()
    await new Promise((resolve) => requestAnimationFrame(resolve))

    expect(builder.getMarkdown()).toBe(card(' title="Hi"'))
    expect(shown()).toBe(true)
    expect(document.activeElement).toBe(control('count'))
  })

  test('the source of an expression keeps its lines', async () => {
    const source = '() => {\ngo()\n}'
    const { view } = await create(card(` onPick={${source}}`))
    await cursorAt(view, 'Body')
    await openForm()

    const area = control<HTMLTextAreaElement>('onPick')
    expect(area.tagName).toBe('TEXTAREA')
    expect(area.value).toBe(source)
    expect(area.rows).toBe(3)

    // Enter with Shift is for a line, and it writes nothing.
    const dispatch = vi.spyOn(view, 'dispatch')
    area.focus()
    area.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      })
    )
    expect(dispatch).not.toHaveBeenCalled()
    dispatch.mockRestore()

    await type('onPick', '() => {\nstop()\n}', 'enter')
    const { attributes } = view.state.doc.nodeAt(jsxPos(view, 'Card'))!.attrs
    expect(attributes).toEqual([
      {
        type: 'mdxJsxAttribute',
        name: 'onPick',
        value: {
          type: 'mdxJsxAttributeValueExpression',
          value: '() => {\nstop()\n}',
        },
      },
    ])
  })

  test('the source of an expression with lines comes back from the markdown', async () => {
    const source = '() => {\n  go()\n\n  stop()\n}'
    const { view, builder } = await create(card(''))
    await cursorAt(view, 'Body')
    await openForm()
    await type('onPick', source, 'enter')
    expect(field('onPick')!.classList.contains('invalid')).toBe(false)

    const again = await create(builder.getMarkdown())
    const { attributes } = again.view.state.doc.nodeAt(
      jsxPos(again.view, 'Card')
    )!.attrs
    expect(attributes[0].value.value).toBe(source)
  })

  test('an element in a line refuses a source that would end its paragraph', async () => {
    const Icon: MdxComponentSpec = {
      content: 'inline',
      props: { on: { type: 'expression' } },
    }
    const { view, builder } = await create('a <Icon on={go} /> b\n', { Icon })
    view.focus()
    view.dispatch(
      view.state.tr.setSelection(
        NodeSelection.create(view.state.doc, jsxPos(view, 'Icon'))
      )
    )
    await nextTick()
    await openForm()

    // One line more is fine.
    await type('on', '() =>\n  go()', 'enter')
    expect(field('on')!.classList.contains('invalid')).toBe(false)
    const written = builder.getMarkdown()
    const again = await create(written, { Icon })
    expect(again.view.state.doc.toString()).toBe(view.state.doc.toString())
    expect(
      again.view.state.doc.nodeAt(jsxPos(again.view, 'Icon'))!.attrs
        .attributes[0].value.value
    ).toBe('() =>\n  go()')

    // An empty line, or a line that starts as a list item, is not.
    for (const source of ['[\n  1,\n\n  2\n]', 'a // c\n+ b']) {
      await type('on', source, 'enter')
      expect(field('on')!.classList.contains('invalid')).toBe(true)
      expect(builder.getMarkdown()).toBe(written)
    }
  })

  test('an element in a heading or in a table refuses a source with lines', async () => {
    const Icon: MdxComponentSpec = {
      content: 'inline',
      props: { on: { type: 'expression' } },
    }
    for (const markdown of [
      '# a <Icon on={go} /> b\n',
      '| a <Icon on={go} /> b |\n| --- |\n| c |\n',
    ]) {
      const { view, builder } = await create(markdown, { Icon })
      view.focus()
      view.dispatch(
        view.state.tr.setSelection(
          NodeSelection.create(view.state.doc, jsxPos(view, 'Icon'))
        )
      )
      await nextTick()
      await openForm()
      const written = builder.getMarkdown()

      await type('on', '() =>\n  go()', 'enter')
      expect(field('on')!.classList.contains('invalid')).toBe(true)
      expect(builder.getMarkdown()).toBe(written)

      await type('on', 'stop', 'enter')
      expect(field('on')!.classList.contains('invalid')).toBe(false)
      expect(builder.getMarkdown()).toContain('<Icon on={stop} />')
      await builder.destroy()
      document.body.replaceChildren()
    }
  })

  test('a value is checked against the place of the element', async () => {
    const Icon: MdxComponentSpec = {
      content: 'inline',
      props: { on: { type: 'expression' }, alt: { type: 'string' } },
    }
    const cases: [markdown: string, field: string, bad: string][] = [
      // A string with lines, in a heading and in a table.
      ['# a <Icon alt="x" /> b\n', 'alt', 'x\ny'],
      ['| a <Icon alt="x" /> b |\n| --- |\n| c |\n', 'alt', 'x\ny'],
      // A string with an empty line, in a paragraph.
      ['a <Icon alt="x" /> b\n', 'alt', 'x\n\ny'],
      // A `|` in an expression ends the cell of a table.
      ['| a <Icon on={go} /> b |\n| --- |\n| c |\n', 'on', 'a | b'],
    ]
    for (const [markdown, name, bad] of cases) {
      const { view, builder } = await create(markdown, { Icon })
      view.focus()
      view.dispatch(
        view.state.tr.setSelection(
          NodeSelection.create(view.state.doc, jsxPos(view, 'Icon'))
        )
      )
      await nextTick()
      await openForm()
      const written = builder.getMarkdown()

      await type(name, bad, 'enter')
      expect(field(name)!.classList.contains('invalid'), markdown).toBe(true)
      expect(field(name)!.textContent).toContain('does not fit where')
      expect(builder.getMarkdown()).toBe(written)

      await builder.destroy()
      document.body.replaceChildren()
    }
  })

  test('a large block is checked with the rules of the places only', async () => {
    const Icon: MdxComponentSpec = {
      content: 'inline',
      props: { on: { type: 'expression' } },
    }
    const rows = '| some text here | and more there |\n'.repeat(400)
    const markdown = `| a <Icon on={go} /> | b |\n| --- | --- |\n${rows}`
    const { view, builder } = await create(markdown, { Icon })
    view.focus()
    view.dispatch(
      view.state.tr.setSelection(
        NodeSelection.create(view.state.doc, jsxPos(view, 'Icon'))
      )
    )
    await nextTick()
    await openForm()
    const serializer = builder.editor.ctx.get(serializerCtx)
    const parser = builder.editor.ctx.get(parserCtx)
    const reads = vi.fn(parser)
    builder.editor.ctx.set(parserCtx, reads)

    // A source with lines is still refused in a table.
    await type('on', '() =>\n  go()', 'enter')
    expect(field('on')!.classList.contains('invalid')).toBe(true)
    await type('on', 'stop', 'enter')
    expect(field('on')!.classList.contains('invalid')).toBe(false)
    expect(serializer(view.state.doc)).toContain('<Icon on={stop} />')

    // A `|` would end the cell.
    await type('on', 'a | b', 'enter')
    expect(field('on')!.classList.contains('invalid')).toBe(true)
    expect(serializer(view.state.doc)).toContain('<Icon on={stop} />')

    // The parser never got the table.
    for (const [text] of reads.mock.calls) expect(text.length).toBeLessThan(200)
  })

  test('the last prop of a `br` stays in a large block too', async () => {
    const br: MdxComponentSpec = {
      content: 'inline',
      props: { clear: { type: 'string' } },
    }
    const rows = '| some text here | and more there |\n'.repeat(400)
    const markdown = `| <br clear="all" /> | b |\n| --- | --- |\n${rows}`
    const { view, builder } = await create(markdown, { br })
    view.focus()
    view.dispatch(
      view.state.tr.setSelection(
        NodeSelection.create(view.state.doc, jsxPos(view, 'br'))
      )
    )
    await nextTick()
    await openForm()
    const serializer = builder.editor.ctx.get(serializerCtx)

    await type('clear', '', 'enter')
    expect(field('clear')!.classList.contains('invalid')).toBe(true)
    expect(serializer(view.state.doc)).toContain('<br clear="all" />')

    await type('clear', 'left', 'enter')
    expect(field('clear')!.classList.contains('invalid')).toBe(false)
    expect(serializer(view.state.doc)).toContain('<br clear="left" />')
  })

  test('nothing is written when a check itself changes the document', async () => {
    // A string goes to the check of the place only. The source of an
    // expression goes to the check of the expression first.
    for (const [name, text] of [
      ['title', 'typed'],
      ['onPick', 'typed'],
    ] as const) {
      const { view, builder } = await create(card(' title="a"'))
      await cursorAt(view, 'Body')
      await openForm()

      // A host does this from `formatMessage`, which the parser calls.
      const parser = builder.editor.ctx.get(parserCtx)
      let done = false
      builder.editor.ctx.set(parserCtx, (markdown) => {
        if (!done) {
          done = true
          view.dispatch(view.state.tr.insertText('x', 1))
        }
        return parser(markdown)
      })

      const before = builder.getMarkdown()
      await type(name, text, 'enter')
      expect(done, name).toBe(true)
      expect(builder.getMarkdown()).not.toContain('typed')
      expect(builder.getMarkdown()).not.toBe(before)

      await builder.destroy()
      document.body.replaceChildren()
    }
  })

  test('a string with lines is written where it fits', async () => {
    const Icon: MdxComponentSpec = {
      content: 'inline',
      props: { alt: { type: 'string' } },
    }
    const { view, builder } = await create('a <Icon alt="x" /> b\n', { Icon })
    view.focus()
    view.dispatch(
      view.state.tr.setSelection(
        NodeSelection.create(view.state.doc, jsxPos(view, 'Icon'))
      )
    )
    await nextTick()
    await openForm()

    await type('alt', 'x\ny', 'enter')
    expect(field('alt')!.classList.contains('invalid')).toBe(false)
    const again = await create(builder.getMarkdown(), { Icon })
    expect(
      again.view.state.doc.nodeAt(jsxPos(again.view, 'Icon'))!.attrs
        .attributes[0].value
    ).toBe('x\ny')
  })

  test('the last prop of a `br` stays, because the bare tag is an empty line', async () => {
    const br: MdxComponentSpec = {
      content: 'none',
      props: { clear: { type: 'string' } },
      render: () => ({ dom: document.createElement('div') }),
    }
    const { view, builder } = await create('a\n\n<br clear="all" />\n\nb\n', {
      br,
    })
    view.focus()
    view.dispatch(
      view.state.tr.setSelection(
        NodeSelection.create(view.state.doc, jsxPos(view, 'br'))
      )
    )
    await nextTick()
    await openForm()

    await type('clear', '', 'enter')
    expect(field('clear')!.classList.contains('invalid')).toBe(true)
    expect(builder.getMarkdown()).toBe('a\n\n<br clear="all" />\n\nb\n')

    await type('clear', 'left', 'enter')
    expect(builder.getMarkdown()).toBe('a\n\n<br clear="left" />\n\nb\n')
  })

  test('a string keeps its lines', async () => {
    const { view } = await create(card(' title="a&#10;b"'))
    await cursorAt(view, 'Body')
    await openForm()

    const area = control<HTMLTextAreaElement>('title')
    expect(area.tagName).toBe('TEXTAREA')
    expect(area.value).toBe('a\nb')
    expect(area.rows).toBe(2)

    await type('title', 'a\nc', 'enter')
    const { attributes } = view.state.doc.nodeAt(jsxPos(view, 'Card'))!.attrs
    expect(attributes).toEqual([
      { type: 'mdxJsxAttribute', name: 'title', value: 'a\nc' },
    ])
  })

  test('Escape after a value that is not valid writes nothing', async () => {
    const { view, builder } = await create(card(' title={"a"}'))
    await cursorAt(view, 'Body')
    await openForm()

    // The title is kept as the source of an expression.
    const area = control<HTMLTextAreaElement>('title')
    expect(area.value).toBe('"a"')
    await type('title', 'a ||', 'enter')
    expect(field('title')!.classList.contains('invalid')).toBe(true)

    const dispatch = vi.spyOn(view, 'dispatch')
    area.addEventListener('blur', () => undefined)
    area.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    )
    area.dispatchEvent(new FocusEvent('blur'))
    await nextTick()

    expect(dispatch.mock.calls.every(([tr]) => !tr.docChanged)).toBe(true)
    expect(builder.getMarkdown()).toBe(card(' title={"a"}'))
  })

  test('nothing is dispatched when nothing changed', async () => {
    const { view } = await create(card(' title="a"'))
    await cursorAt(view, 'Body')
    await openForm()
    const dispatch = vi.spyOn(view, 'dispatch')
    await type('title', 'a', 'blur')
    await type('count', '', 'enter')
    const input = control('title')
    input.focus()
    input.dispatchEvent(new FocusEvent('blur'))
    expect(dispatch).not.toHaveBeenCalled()
  })

  test('an expression that is not valid is not written', async () => {
    const { view, builder } = await create(card(''))
    await cursorAt(view, 'Body')
    await openForm()
    const before = view.state.doc
    await type('onPick', 'a +', 'enter')
    expect(view.state.doc).toBe(before)
    expect(control('onPick').value).toBe('a +')
    expect(control('onPick').getAttribute('aria-invalid')).toBe('true')
    expect(field('onPick')!.classList.contains('invalid')).toBe(true)
    expect(field('onPick')!.textContent).toContain('not valid')

    // An expression that would close the braces early is not valid.
    await type('onPick', 'a} b={c', 'enter')
    expect(builder.getMarkdown()).toBe(card(''))

    await type('onPick', 'a + 1', 'enter')
    expect(builder.getMarkdown()).toBe(card(' onPick={a + 1}'))
    expect(control('onPick').getAttribute('aria-invalid')).toBeNull()
  })

  test('each change is one step of the history', async () => {
    const { view, builder } = await create(card(''))
    await cursorAt(view, 'Body')
    view.dispatch(view.state.tr.insertText('x'))
    await openForm()
    const depth = undoDepth(view.state)

    await type('title', 'Hi', 'blur')
    await toggle('open')
    await choose('tone', 'warning')
    expect(undoDepth(view.state)).toBe(depth + 3)

    undo(view.state, view.dispatch)
    expect(builder.getMarkdown()).toBe(card(' title="Hi" open', 'xBody'))
    undo(view.state, view.dispatch)
    expect(builder.getMarkdown()).toBe(card(' title="Hi"', 'xBody'))
    undo(view.state, view.dispatch)
    expect(builder.getMarkdown()).toBe(card('', 'xBody'))
  })

  test('other attributes and spreads stay where they are', async () => {
    const { view, builder } = await create(
      card(' data-x="1" title="a" {...rest} other={b}')
    )
    await cursorAt(view, 'Body')
    await openForm()
    expect(field('data-x')).toBeNull()

    await type('title', 'b', 'blur')
    await toggle('open')
    expect(builder.getMarkdown()).toBe(
      card(' data-x="1" title="b" {...rest} other={b} open')
    )
    await type('title', '', 'blur')
    expect(builder.getMarkdown()).toBe(
      card(' data-x="1" {...rest} other={b} open')
    )
  })

  test('a required enum has no empty choice', async () => {
    const { view, builder } = await create(
      'Press <Badge kind="a">key</Badge>\n'
    )
    await cursorAt(view, 'key')
    await openForm()
    const select = control<HTMLSelectElement>('kind')
    expect([...select.options].map((option) => option.value)).toEqual([
      'a',
      'b',
    ])
    await choose('kind', 'b')
    expect(builder.getMarkdown()).toBe('Press <Badge kind="b">key</Badge>\n')
  })

  test('a required enum that is absent shows no value', async () => {
    const { view } = await create('Press <Badge>key</Badge>\n')
    await cursorAt(view, 'key')
    await openForm()
    const select = control<HTMLSelectElement>('kind')
    expect(select.value).toBe('')
    expect(select.options[0]!.disabled).toBe(true)
  })

  test('a required number refuses to be empty', async () => {
    const { view, builder } = await create(card(' count={2}'), {
      Card: {
        content: 'block',
        props: { count: { type: 'number', required: true } },
      },
    })
    await cursorAt(view, 'Body')
    await openForm()
    await type('count', '', 'enter')
    expect(builder.getMarkdown()).toBe(card(' count={2}'))
    expect(field('count')!.classList.contains('invalid')).toBe(true)
    expect(field('count')!.textContent).toContain('required')
  })

  test('a mismatch is kept until it is edited', async () => {
    const markdown = card(' title={t("a")} count="x" open="yes" tone="other"')
    const { view, builder } = await create(markdown)
    await cursorAt(view, 'Body')
    await openForm()

    for (const name of ['title', 'count', 'open', 'tone']) {
      expect(field(name)!.classList.contains('mismatch')).toBe(true)
      expect(field(name)!.textContent).toContain('kept as written')
      expect(control(name).tagName).toBe('TEXTAREA')
    }
    expect(control('title').value).toBe('t("a")')
    expect(control('count').value).toBe('"x"')

    // A blur without a change writes nothing.
    await type('tone', '"other"', 'blur')
    expect(builder.getMarkdown()).toBe(markdown)

    // Another field does not touch it.
    await type('onPick', 'go', 'enter')
    expect(builder.getMarkdown()).toBe(
      card(' title={t("a")} count="x" open="yes" tone="other" onPick={go}')
    )

    // A literal of the type makes it a usual field again.
    await type('open', 'true', 'enter')
    expect(builder.getMarkdown()).toBe(
      card(' title={t("a")} count="x" open tone="other" onPick={go}')
    )
    expect(control('open').type).toBe('checkbox')

    await type('tone', '"info"', 'enter')
    expect(builder.getMarkdown()).toBe(
      card(' title={t("a")} count="x" open tone="info" onPick={go}')
    )
    expect(control('tone').tagName).toBe('SELECT')
  })
})

describe('changes to the document', () => {
  const create = useEditors()

  // A new state of the editor makes the panel again, and it counts the
  // elements from the start again.
  test('a field of a panel that is gone writes nothing', async () => {
    const { builder, view } = await create(card(' title="a"'))
    await cursorAt(view, 'Body')
    await openForm()
    const input = control('title')
    input.focus()
    input.value = 'draft'
    input.dispatchEvent(new Event('input'))
    builder.editor.action(replaceAll(card(' title="a"'), true))
    input.dispatchEvent(new FocusEvent('blur'))
    await nextTick()
    expect(builder.getMarkdown()).toBe(card(' title="a"'))
  })

  test('the panel survives a view that is made again', async () => {
    const render = vi.fn<MdxComponentRender>(() => {
      const dom = document.createElement('div')
      const contentDOM = document.createElement('div')
      dom.append(contentDOM)
      return { dom, contentDOM }
    })
    const { view, builder } = await create(card(''), {
      Card: { ...Card, render },
    })
    await cursorAt(view, 'Body')
    await openForm()
    const calls = render.mock.calls.length
    const domBefore = view.nodeDOM(jsxPos(view, 'Card'))

    await type('title', 'Hi', 'enter')
    expect(render.mock.calls.length).toBe(calls + 1)
    expect(view.nodeDOM(jsxPos(view, 'Card'))).not.toBe(domBefore)
    expect(shown()).toBe(true)
    expect(panel().querySelector('form')).not.toBeNull()
    expect(document.activeElement).toBe(control('title'))

    await type('count', '7', 'enter')
    expect(builder.getMarkdown()).toBe(card(' title="Hi" count={7}'))
  })

  test('a change from elsewhere is read again, and a stale position is not written', async () => {
    const { view, builder } = await create(card(' title="a"'))
    await cursorAt(view, 'Body')
    await openForm()
    const input = control('title')
    input.focus()

    // Something else puts a block before the element and changes the title.
    const paragraph = view.state.schema.nodes.paragraph!.create(
      null,
      view.state.schema.text('Before')
    )
    view.dispatch(view.state.tr.insert(0, paragraph))
    const pos = jsxPos(view, 'Card')
    const node = view.state.doc.nodeAt(pos)!
    view.dispatch(
      view.state.tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        attributes: [{ type: 'mdxJsxAttribute', name: 'title', value: 'z' }],
      })
    )
    await nextTick()
    expect(panel().querySelector('form')).not.toBeNull()
    expect(control('title').value).toBe('z')

    await type('title', 'b', 'enter')
    expect(builder.getMarkdown()).toBe(`Before\n\n${card(' title="b"')}`)
  })

  test('what was typed for an element does not go to the one that takes its place', async () => {
    const { view, builder } = await create(
      `${card(' title="a"', 'First')}\n${card(' title="a"', 'Second')}`
    )
    await cursorAt(view, 'First')
    await openForm()
    const input = control('title')
    input.focus()
    input.value = 'typed'
    input.dispatchEvent(new Event('input'))

    // Something else takes the first element out. The second one is
    // where the first one was, with the same name and the same title.
    const pos = jsxPos(view, 'Card')
    const node = view.state.doc.nodeAt(pos)!
    view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize))
    await nextTick()
    expect(label()).toBe('Card box')
    expect(panel().querySelector('form')).toBeNull()

    // A field of the form that is gone writes nothing.
    input.dispatchEvent(new FocusEvent('blur'))
    await nextTick()
    expect(builder.getMarkdown()).toBe(card(' title="a"', 'Second'))
  })

  test('what was typed does not go to an element that is put in before', async () => {
    const { view, builder } = await create(card(' title="a"', 'First'))
    await cursorAt(view, 'First')
    await openForm()
    const input = control('title')
    input.focus()
    input.value = 'typed'
    input.dispatchEvent(new Event('input'))

    // Something else puts an element of the same component right before
    // this one, with the same title, and selects it.
    const pos = jsxPos(view, 'Card')
    const twin = view.state.doc.nodeAt(pos)!
    const tr = view.state.tr.insert(pos, twin)
    view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)))
    await nextTick()
    expect(panel().querySelector('form')).toBeNull()

    input.dispatchEvent(new FocusEvent('blur'))
    await nextTick()
    expect(builder.getMarkdown()).toBe(
      `${card(' title="a"', 'First')}\n${card(' title="a"', 'First')}`
    )
  })

  test('what was typed stays when a block is put in before the element', async () => {
    const { view, builder } = await create(card(' title="a"'))
    await cursorAt(view, 'Body')
    await openForm()
    const input = control('title')
    input.focus()
    input.value = 'typed'
    input.dispatchEvent(new Event('input'))

    // Right at the start of the element, and with another name.
    const pos = jsxPos(view, 'Card')
    const paragraph = view.state.schema.nodes.paragraph!.create(
      null,
      view.state.schema.text('Before')
    )
    view.dispatch(view.state.tr.insert(pos, paragraph))
    await nextTick()
    expect(panel().querySelector('form')).not.toBeNull()
    expect(control('title').value).toBe('typed')

    control('title').dispatchEvent(new FocusEvent('blur'))
    await nextTick()
    expect(builder.getMarkdown()).toBe(`Before\n\n${card(' title="typed"')}`)
  })

  test('what was typed does not undo a newer value of the same prop', async () => {
    const { view, builder } = await create(card(' title="a"'))
    await cursorAt(view, 'Body')
    await openForm()
    const input = control('title')
    input.focus()
    input.value = 'typed'
    input.dispatchEvent(new Event('input'))

    // Something else changes the title, and the focus leaves the field
    // before the field shows the new value.
    const pos = jsxPos(view, 'Card')
    const node = view.state.doc.nodeAt(pos)!
    view.dispatch(
      view.state.tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        attributes: [{ type: 'mdxJsxAttribute', name: 'title', value: 'z' }],
      })
    )
    input.dispatchEvent(new FocusEvent('blur'))
    await nextTick()

    expect(builder.getMarkdown()).toBe(card(' title="z"'))
    expect(control('title').value).toBe('z')
  })

  test('the form stays for an element with no content when its props change', async () => {
    const Chart: MdxComponentSpec = {
      content: 'none',
      props: { kind: { type: 'string' }, size: { type: 'string' } },
      render: () => ({ dom: document.createElement('div') }),
    }
    const { view, builder } = await create('<Chart kind="bar" />\n', { Chart })
    view.focus()
    view.dispatch(
      view.state.tr.setSelection(
        NodeSelection.create(view.state.doc, jsxPos(view, 'Chart'))
      )
    )
    await nextTick()
    await openForm()

    await type('kind', 'line', 'enter')
    expect(panel().querySelector('form')).not.toBeNull()
    await type('size', 'big', 'enter')
    expect(builder.getMarkdown()).toBe('<Chart kind="line" size="big" />\n')
  })

  test('the panel closes when the element is gone', async () => {
    const { view, builder } = await create(`Before\n\n${card('')}`)
    await cursorAt(view, 'Body')
    await openForm()
    control('title').focus()

    const pos = jsxPos(view, 'Card')
    const node = view.state.doc.nodeAt(pos)!
    view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize))
    await nextTick()
    expect(shown()).toBe(false)
    expect(panel().querySelector('form')).toBeNull()
    expect(view.hasFocus()).toBe(true)
    expect(builder.getMarkdown()).toBe('Before\n')
  })
})

describe('the expression check', () => {
  const create = useEditors()

  test('accepts and rejects an attribute value', async () => {
    const { builder } = await create('')
    const { ctx } = builder.editor
    expect(isValidMdxExpression(ctx, '1', 'attribute')).toBe(true)
    expect(isValidMdxExpression(ctx, ' a + b ', 'attribute')).toBe(true)
    expect(isValidMdxExpression(ctx, '{ a: "}" }', 'attribute')).toBe(true)
    expect(isValidMdxExpression(ctx, '() => {\ngo()\n}', 'attribute')).toBe(
      true
    )
    // The lines of the source keep their indent, and an empty line
    // stays in an element between blocks.
    for (const source of [
      '() => {\n  go()\n}',
      '[\n  1,\n\n  2\n]',
      'a // c\n+ b',
      '`a\n  b`',
    ])
      expect(isValidMdxExpression(ctx, source, 'attribute'), source).toBe(true)
    expect(isValidMdxExpression(ctx, 'a +', 'attribute')).toBe(false)
    expect(isValidMdxExpression(ctx, '', 'attribute')).toBe(false)
    expect(isValidMdxExpression(ctx, 'a} b={c', 'attribute')).toBe(false)
    expect(isValidMdxExpression(ctx, 'a}', 'attribute')).toBe(false)
    expect(isValidMdxExpression(ctx, '"a', 'attribute')).toBe(false)
  })

  test('accepts and rejects an attribute value of an element in a line', async () => {
    const { builder } = await create('')
    const { ctx } = builder.editor
    const check = (source: string) =>
      isValidMdxExpression(ctx, source, 'inline-attribute')

    expect(check('1')).toBe(true)
    expect(check('() => {\n  go()\n}')).toBe(true)
    expect(check('a +')).toBe(false)
    expect(check('')).toBe(false)
    // An empty line ends the paragraph of the element.
    expect(check('[\n  1,\n\n  2\n]')).toBe(false)
    // A line that starts as a list item does too.
    expect(check('a // c\n+ b')).toBe(false)
  })

  test('accepts and rejects a text expression', async () => {
    const { builder } = await create('')
    const { ctx } = builder.editor
    expect(isValidMdxExpression(ctx, '1 + 1', 'text')).toBe(true)
    expect(isValidMdxExpression(ctx, 'props.value', 'text')).toBe(true)
    expect(isValidMdxExpression(ctx, '', 'text')).toBe(true)
    expect(isValidMdxExpression(ctx, 'a +', 'text')).toBe(false)
    expect(isValidMdxExpression(ctx, 'a} {b', 'text')).toBe(false)
    expect(isValidMdxExpression(ctx, 'a}', 'text')).toBe(false)
    expect(isValidMdxExpression(ctx, 'a +\nb', 'text')).toBe(true)
    expect(isValidMdxExpression(ctx, 'a +\n\nb', 'text')).toBe(false)
    expect(isValidMdxExpression(ctx, 'a // c\n+ b', 'text')).toBe(false)
  })

  test('does not touch the document or the parser', async () => {
    const markdown = `Text {x}\n\n${card(' title="a"')}`
    const { view, builder } = await create(markdown)
    const { ctx } = builder.editor
    const state = view.state
    const dispatch = vi.spyOn(view, 'dispatch')

    for (const source of ['1', 'a +', 'a}', '{', '"x"'])
      for (const place of ['attribute', 'text'] as const)
        isValidMdxExpression(ctx, source, place)

    expect(dispatch).not.toHaveBeenCalled()
    expect(view.state).toBe(state)
    expect(builder.getMarkdown()).toBe(markdown)
    // The parser reads a document the same way after the checks.
    expect(ctx.get(parserCtx)(markdown).eq(state.doc)).toBe(true)
  })
})
