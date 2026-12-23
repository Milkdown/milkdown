import { commandsCtx, editorViewCtx } from '@milkdown/kit/core'
import { setFrontmatterCommand } from '@milkdown/kit/plugin/frontmatter'
import { browser } from '@milkdown/kit/prose'
import { undo } from '@milkdown/kit/prose/history'
import { Plugin, TextSelection } from '@milkdown/kit/prose/state'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { nextTick } from 'vue'

import type { FrontmatterFeatureConfig } from './index'

import { CrepeBuilder } from '../../core'
import { codeMirror } from '../code-mirror'
import { frontmatter } from './index'

// jsdom has no IntersectionObserver. A stub that never fires keeps
// CodeMirror unmounted: these tests are for the table.
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)

const all = [
  '---',
  'title: Hello   # a comment',
  'count: 3',
  'draft: false',
  'date: 2026-01-15',
  'updated: 2026-01-20T09:30',
  'tags: [a, b]',
  '---',
  '',
  'Body',
  '',
].join('\n')

interface Options {
  codeMirror?: boolean
  readonly?: boolean
  frontmatter?: FrontmatterFeatureConfig
}

/// The editors of one suite. Each one is destroyed after its test. It
/// gives the function that creates an editor.
function useEditors() {
  const editors: CrepeBuilder[] = []

  afterEach(async () => {
    vi.restoreAllMocks()
    await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
    document.body.replaceChildren()
  })

  return async (defaultValue: string, options: Options = {}) => {
    const root = document.createElement('div')
    document.body.append(root)
    const builder = new CrepeBuilder({ root, defaultValue })
    if (options.codeMirror !== false)
      builder.addFeature(codeMirror, { languages: [], theme: [] })
    builder.addFeature(frontmatter, options.frontmatter)
    if (options.readonly) builder.setReadonly(true)
    editors.push(builder)
    await builder.create()
    await nextTick()
    const view = builder.editor.ctx.get(editorViewCtx)
    return { builder, view, root }
  }
}

const block = (root: Element) =>
  root.querySelector<HTMLElement>('.milkdown-frontmatter')!

const row = (root: Element, key: string) =>
  block(root).querySelector<HTMLElement>(
    `.frontmatter-property[data-key="${key}"]`
  )!

const field = <T extends HTMLElement = HTMLInputElement>(
  root: Element,
  key: string
) => row(root, key).querySelector<T>('[data-primary]')!

const toggle = (root: Element) =>
  block(root).querySelector<HTMLButtonElement>('.frontmatter-toggle')!

const reason = (root: Element) =>
  block(root).querySelector<HTMLElement>('.frontmatter-reason')!

const yamlOf = (builder: CrepeBuilder) =>
  builder.getMarkdown().split('\n---\n')[0]!.slice(4)

function setText(builder: CrepeBuilder, value: string) {
  builder.editor.ctx.get(commandsCtx).call(setFrontmatterCommand.key, { value })
}

// Type a text into a field, as a user does.
async function input(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string
) {
  element.focus()
  element.value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}

async function press(
  element: HTMLElement,
  key: string,
  init: KeyboardEventInit = {}
) {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  })
  element.dispatchEvent(event)
  await nextTick()
  return event
}

async function blur(element: HTMLElement) {
  element.dispatchEvent(new FocusEvent('blur'))
  element.blur()
  await nextTick()
}

const mod = browser.mac ? { metaKey: true } : { ctrlKey: true }

// A browser blurs the element with the focus when it is removed. jsdom
// does not: this makes it do so.
function blurOnRemove() {
  const blurIn = (node: Node) => {
    const active = document.activeElement
    if (active && node.contains(active))
      active.dispatchEvent(new FocusEvent('blur'))
  }
  // oxlint-disable-next-line typescript/unbound-method
  const removeChild = Node.prototype.removeChild
  vi.spyOn(Node.prototype, 'removeChild').mockImplementation(function <
    T extends Node,
  >(this: Node, child: T): T {
    blurIn(child)
    return removeChild.call(this, child) as T
  })
  // oxlint-disable-next-line typescript/unbound-method
  const replaceChild = Node.prototype.replaceChild
  vi.spyOn(Node.prototype, 'replaceChild').mockImplementation(function <
    T extends Node,
  >(this: Node, node: Node, child: T): T {
    blurIn(child)
    return replaceChild.call(this, node, child) as T
  })
  // oxlint-disable-next-line typescript/unbound-method
  const remove = Element.prototype.remove
  vi.spyOn(Element.prototype, 'remove').mockImplementation(function (
    this: Element
  ) {
    blurIn(this)
    remove.call(this)
  })
}

describe('frontmatter table', () => {
  const create = useEditors()

  test('writes the input that is not committed when the views are made again', async () => {
    const { builder, root } = await create(all)
    await input(field<HTMLTextAreaElement>(root, 'title'), 'Typed')
    blurOnRemove()
    builder.setLocale({ 'frontmatter.source': 'YAML' })
    // The input is written once, after the old view goes.
    await Promise.resolve()
    await nextTick()
    expect(yamlOf(builder)).toContain('title: Typed   # a comment')
    // A field of the new view writes into the text of the document.
    await input(field(root, 'count'), '6')
    await press(field(root, 'count'), 'Enter')
    const yaml = yamlOf(builder)
    expect(yaml).toContain('title: Typed   # a comment')
    expect(yaml).toContain('\ncount: 6\n')
  })

  test('writes no input into a document that the host put in its place', async () => {
    const { builder, root } = await create(all)
    await input(field<HTMLTextAreaElement>(root, 'title'), 'Typed')
    blurOnRemove()
    builder.setLocale({ 'frontmatter.source': 'YAML' })
    const next = '---\ntitle: Other\n---\n\nBody\n'
    builder.setMarkdown(next)
    await Promise.resolve()
    await nextTick()
    expect(builder.getMarkdown()).toBe(next)
  })

  test('writes no input that does not fit when the views are made again', async () => {
    const { builder, root } = await create(all)
    const count = field(root, 'count')
    // jsdom cleans the value of a number field. A browser gives
    // `badInput` and an empty value for a text such as `1e`.
    Object.defineProperty(count, 'validity', {
      value: { badInput: true },
    })
    await input(count, '')
    blurOnRemove()
    builder.setLocale({ 'frontmatter.source': 'YAML' })
    await Promise.resolve()
    await nextTick()
    expect(yamlOf(builder)).toContain('\ncount: 3\n')
  })

  test('keeps the input of an item when the list changed elsewhere', async () => {
    const { builder, root } = await create(all)
    const items = () =>
      row(root, 'tags').querySelectorAll<HTMLInputElement>(
        '.frontmatter-item-input'
      )
    await input(items()[0]!, 'typed')
    setText(builder, yamlOf(builder).replace('[a, b]', '[b]'))
    await nextTick()
    // The field is now at the item `b`, and its text was for `a`.
    await press(items()[0]!, 'Enter')
    expect(yamlOf(builder)).toContain('\ntags: [b]')
    expect(items()[0]!.value).toBe('typed')
    expect(items()[0]!.getAttribute('aria-invalid')).toBe('true')
    expect(items()[0]!.title).not.toBe('')
    // Escape drops the text, and the field shows the item.
    await press(items()[0]!, 'Escape')
    expect(items()[0]!.value).toBe('b')
    expect(items()[0]!.getAttribute('aria-invalid')).toBeNull()
  })

  test('shows the value of the document when a plugin refuses the change', async () => {
    const { builder, view, root } = await create(all)
    // The review of a diff and a stream refuse the changes of the user.
    const refuse = new Plugin({ filterTransaction: (tr) => !tr.docChanged })
    view.updateState(
      view.state.reconfigure({ plugins: [...view.state.plugins, refuse] })
    )
    await nextTick()
    const count = field(root, 'count')
    await input(count, '')
    await press(count, 'Enter')
    expect(yamlOf(builder)).toContain('\ncount: 3\n')
    expect(field(root, 'count').value).toBe('3')
    // The empty field left no type for the key.
    view.updateState(
      view.state.reconfigure({
        plugins: view.state.plugins.filter((plugin) => plugin !== refuse),
      })
    )
    setText(builder, 'count:')
    await nextTick()
    expect(field(root, 'count').type).not.toBe('number')
  })

  test('takes the retry of an item that is as before again', async () => {
    const { builder, root } = await create(all)
    const items = () =>
      row(root, 'tags').querySelectorAll<HTMLInputElement>(
        '.frontmatter-item-input'
      )
    const yaml = yamlOf(builder)
    await input(items()[0]!, 'typed')
    setText(builder, yaml.replace('[a, b]', '[b]'))
    await nextTick()
    await press(items()[0]!, 'Enter')
    expect(items()[0]!.getAttribute('aria-invalid')).toBe('true')
    setText(builder, yaml)
    await nextTick()
    await press(items()[0]!, 'Enter')
    expect(yamlOf(builder)).toContain('\ntags: [typed, b]')
    expect(items()[0]!.getAttribute('aria-invalid')).toBeNull()
    expect(items()[0]!.title).toBe('')
  })

  test('leaves the keys of a composition to the input method', async () => {
    const { root } = await create(all)
    const title = field<HTMLTextAreaElement>(root, 'title')
    title.focus()
    const event = await press(title, 'ArrowDown', { isComposing: true })
    expect(event.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(title)
  })

  test('keeps the type of a field that is made empty when the views are made again', async () => {
    const { builder, root } = await create(all)
    await input(field(root, 'count'), '')
    blurOnRemove()
    builder.setLocale({ 'frontmatter.source': 'YAML' })
    await Promise.resolve()
    await nextTick()
    expect(yamlOf(builder)).not.toContain('count: 3')
    expect(field(root, 'count').type).toBe('number')
  })

  test('keeps the type of a field that is made empty when the value is empty already', async () => {
    const { builder, root } = await create(all)
    await input(field(root, 'count'), '')
    setText(builder, yamlOf(builder).replace('count: 3', 'count: null'))
    await nextTick()
    await press(field(root, 'count'), 'Enter')
    await nextTick()
    expect(yamlOf(builder)).toContain('\ncount: null\n')
    expect(field(root, 'count').type).toBe('number')
  })

  test('writes nothing for the input of an editor that is destroyed', async () => {
    const { builder, root } = await create(all)
    await input(field<HTMLTextAreaElement>(root, 'title'), 'Typed')
    blurOnRemove()
    const errors: unknown[] = []
    const onError = (event: ErrorEvent) => {
      errors.push(event.error)
      event.preventDefault()
    }
    window.addEventListener('error', onError)
    vi.spyOn(console, 'error').mockImplementation((error) => errors.push(error))
    try {
      await builder.destroy()
      await Promise.resolve()
    } finally {
      window.removeEventListener('error', onError)
    }
    expect(errors).toEqual([])
  })

  test('does not write a text with a line break at its end again', async () => {
    const markdown = '---\ntitle: Hello\n---\n\nBody\n'
    const { builder, root, view } = await create(markdown)
    const title = field<HTMLTextAreaElement>(root, 'title')
    await input(title, 'Hello\n')
    await blur(title)
    await nextTick()
    expect(yamlOf(builder)).toBe('title: "Hello\\n"')
    expect(title.value).toBe('Hello\n')
    expect(title.dataset.dirty).toBeUndefined()
    // A new blur writes nothing.
    title.focus()
    await blur(title)
    title.focus()
    await blur(title)
    expect(yamlOf(builder)).toBe('title: "Hello\\n"')
    undo(view.state, view.dispatch)
    expect(builder.getMarkdown()).toBe(markdown)
  })

  test('shows the value again after a commit, in the form that it reads', async () => {
    const { builder, root } = await create(all)
    const count = field(root, 'count')
    await input(count, '1.50')
    await press(count, 'Enter')
    await nextTick()
    expect(yamlOf(builder)).toContain('\ncount: 1.5\n')
    expect(count.value).toBe('1.5')
    expect(count.dataset.dirty).toBeUndefined()

    await input(count, '1e3')
    await press(count, 'Enter')
    await nextTick()
    expect(yamlOf(builder)).toContain('\ncount: 1000\n')
    expect(count.value).toBe('1000')

    const items = () =>
      row(root, 'tags').querySelectorAll<HTMLInputElement>(
        '.frontmatter-item-input'
      )
    await input(items()[0]!, ' a ')
    await press(items()[0]!, 'Enter')
    await nextTick()
    expect(items()[0]!.value).toBe(' a ')
    expect(items()[0]!.dataset.dirty).toBeUndefined()
  })

  test('keeps the type and the focus of a field that is made empty', async () => {
    const { builder, root } = await create(all)
    for (const [key, value] of [
      ['count', '7'],
      ['date', '2027-01-02'],
      ['updated', '2027-01-02T03:04'],
    ] as const) {
      const control = field(root, key)
      await input(control, '')
      await press(control, 'Enter')
      await nextTick()
      expect(yamlOf(builder)).toContain(`\n${key}: null\n`)
      expect(row(root, key).dataset.type).not.toBe('text')
      expect(field(root, key)).toBe(control)
      expect(document.activeElement).toBe(control)

      await input(control, value)
      await press(control, 'Enter')
      await nextTick()
      expect(yamlOf(builder)).toContain(`\n${key}: ${value}\n`)
    }
  })

  test('keeps the field with input when its type changes elsewhere', async () => {
    const { builder, root } = await create(all)
    const count = field(root, 'count')
    await input(count, '5')
    setText(builder, 'title: Hello\ncount: many')
    await nextTick()
    // The field stays, with the focus, the input and a message.
    expect(field(root, 'count')).toBe(count)
    expect(document.activeElement).toBe(count)
    expect(count.value).toBe('5')
    const message = row(root, 'count').querySelector('.frontmatter-message')!
    expect(message.getAttribute('role')).toBe('status')
    expect(message.textContent).toContain('changed elsewhere')

    // Enter writes the input, with the type of the field.
    await press(count, 'Enter')
    await nextTick()
    expect(yamlOf(builder)).toBe('title: Hello\ncount: 5')
    expect(row(root, 'count').querySelector('.frontmatter-message')).toBeNull()

    // Escape shows the new value, in a field of its type, with the focus.
    await input(field(root, 'count'), '6')
    setText(builder, 'title: Hello\ncount: many')
    await nextTick()
    await press(field(root, 'count'), 'Escape')
    await nextTick()
    const text = field<HTMLTextAreaElement>(root, 'count')
    expect(text.tagName).toBe('TEXTAREA')
    expect(text.value).toBe('many')
    expect(document.activeElement).toBe(text)
  })

  test('keeps the input of a field when the editor becomes read-only', async () => {
    const { builder, root } = await create(all)
    const count = field(root, 'count')
    await input(count, '5')
    builder.setReadonly(true)
    await nextTick()
    expect(count.disabled).toBe(true)
    await blur(count)
    expect(count.value).toBe('5')
    expect(builder.getMarkdown()).toBe(all)

    builder.setReadonly(false)
    await nextTick()
    count.focus()
    await blur(count)
    expect(yamlOf(builder)).toContain('\ncount: 5\n')
  })

  test('removes the only item of a block list next to a comment', async () => {
    const { builder, root } = await create(
      '---\ntags: # the tags\n  - a\n---\n\nBody\n'
    )
    row(root, 'tags')
      .querySelector<HTMLButtonElement>('.frontmatter-item-remove')!
      .click()
    await nextTick()
    expect(yamlOf(builder)).toBe('tags: [] # the tags')
    expect(block(root).dataset.view).toBe('properties')
  })

  test('names the remove button of an empty item by its place', async () => {
    const { root } = await create('---\nk: [a, null]\n---\n')
    const remove = row(root, 'k').querySelectorAll('.frontmatter-item-remove')
    expect(remove[1]!.getAttribute('aria-label')).toBe('Remove Item 2')
  })

  test('runs Mod-z with the keys of the editor, also on the toggle', async () => {
    const { builder, root, view } = await create(all)
    await input(field(root, 'count'), '4')
    await press(field(root, 'count'), 'Enter')
    const keys = vi.fn(() => false)
    view.setProps({ handleKeyDown: keys })
    const event = await press(toggle(root), 'z', mod)
    expect(keys).toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(true)
    expect(builder.getMarkdown()).toBe(all)
  })

  test('shows each type with its own field', async () => {
    const { root } = await create(all)
    const dom = block(root)
    expect(dom.dataset.view).toBe('properties')
    expect(
      [...dom.querySelectorAll<HTMLElement>('.frontmatter-property')].map(
        (row) => `${row.dataset.key}:${row.dataset.type}`
      )
    ).toEqual([
      'title:text',
      'count:number',
      'draft:checkbox',
      'date:date',
      'updated:datetime',
      'tags:list',
    ])
    expect(field(root, 'title').tagName).toBe('TEXTAREA')
    expect(field(root, 'title').value).toBe('Hello')
    expect(field(root, 'count').type).toBe('number')
    expect(field(root, 'count').value).toBe('3')
    expect(field(root, 'draft').type).toBe('checkbox')
    expect(field(root, 'draft').checked).toBe(false)
    expect(field(root, 'date').type).toBe('date')
    expect(field(root, 'date').value).toBe('2026-01-15')
    expect(field(root, 'updated').type).toBe('datetime-local')
    expect(field(root, 'updated').value).toBe('2026-01-20T09:30')
    const items = row(root, 'tags').querySelectorAll<HTMLInputElement>(
      '.frontmatter-item-input'
    )
    expect([...items].map((item) => item.value)).toEqual(['a', 'b'])
    expect(items[1]!.getAttribute('aria-label')).toBe('Item 2')
  })

  test('is a named group, with each field named by its key', async () => {
    const { root } = await create(all)
    const table = block(root).querySelector('[role="group"]')!
    expect(table.getAttribute('aria-label')).toBe('Frontmatter')
    for (const key of ['title', 'count', 'draft', 'date', 'updated']) {
      const label = row(root, key).querySelector('label')!
      expect(label.textContent).toBe(key)
      expect(label.htmlFor).toBe(field(root, key).id)
    }
    const list = row(root, 'tags').querySelector('.frontmatter-list')!
    expect(list.getAttribute('aria-labelledby')).toBe(
      row(root, 'tags').querySelector('label')!.id
    )
    expect(toggle(root).getAttribute('aria-label')).toBe('Source')
    expect(toggle(root).getAttribute('aria-pressed')).toBe('false')
    expect(reason(root).getAttribute('role')).toBe('status')
  })

  test('writes a text on blur, and changes only its bytes', async () => {
    const { builder, root, view } = await create(all)
    const title = field<HTMLTextAreaElement>(root, 'title')
    // A text that YAML reads as another type takes quotes. The
    // document has none, so they are double quotes.
    await input(title, 'true')
    // Nothing is written before the commit.
    expect(yamlOf(builder)).toContain('title: Hello   # a comment')
    await blur(title)
    expect(yamlOf(builder)).toBe(
      all.slice(4).split('\n---\n')[0]!.replace('Hello', '"true"')
    )
    // One commit is one step of the history.
    undo(view.state, view.dispatch)
    expect(builder.getMarkdown()).toBe(all)
  })

  test('writes a text on Enter, and reverts it on Escape', async () => {
    const { builder, root } = await create(all)
    const title = field<HTMLTextAreaElement>(root, 'title')
    await input(title, 'Bye')
    await press(title, 'Escape')
    expect(title.value).toBe('Hello')
    expect(builder.getMarkdown()).toBe(all)

    await input(title, 'Bye')
    const event = await press(title, 'Enter')
    expect(event.defaultPrevented).toBe(true)
    expect(yamlOf(builder)).toContain('title: Bye   # a comment')

    // Shift-Enter makes a line.
    await input(title, 'Bye')
    expect(
      (await press(title, 'Enter', { shiftKey: true })).defaultPrevented
    ).toBe(false)
  })

  test('writes a number, a date and a datetime', async () => {
    const { builder, root } = await create(all)
    await input(field(root, 'count'), '4.5')
    await press(field(root, 'count'), 'Enter')
    await input(field(root, 'date'), '2027-02-03')
    await press(field(root, 'date'), 'Enter')
    await input(field(root, 'updated'), '2027-02-03T04:05')
    await press(field(root, 'updated'), 'Enter')
    const yaml = yamlOf(builder)
    expect(yaml).toContain('\ncount: 4.5\n')
    expect(yaml).toContain('\ndate: 2027-02-03\n')
    expect(yaml).toContain('\nupdated: 2027-02-03T04:05\n')
  })

  test('shows an error for input that does not fit, and writes nothing', async () => {
    const { builder, root } = await create(all)
    const count = field(root, 'count')
    // jsdom cleans the value of a number field. A browser gives
    // `badInput` for a text such as `1e`.
    Object.defineProperty(count, 'validity', {
      value: { badInput: true },
    })
    await input(count, '')
    await press(count, 'Enter')
    expect(count.getAttribute('aria-invalid')).toBe('true')
    const message = row(root, 'count').querySelector('.frontmatter-message')!
    expect(message.textContent).toBe('Enter a number.')
    expect(message.getAttribute('role')).toBe('alert')
    expect(count.getAttribute('aria-describedby')).toBe(message.id)
    expect(builder.getMarkdown()).toBe(all)

    await press(count, 'Escape')
    expect(count.getAttribute('aria-invalid')).toBeNull()
    expect(count.value).toBe('3')
  })

  test('writes a checkbox at once', async () => {
    const { builder, root } = await create(all)
    const draft = field(root, 'draft')
    draft.click()
    await nextTick()
    expect(yamlOf(builder)).toContain('\ndraft: true\n')
  })

  test('edits, adds and removes the items of a list', async () => {
    const { builder, root } = await create(all)
    const items = () =>
      row(root, 'tags').querySelectorAll<HTMLInputElement>(
        '.frontmatter-item-input'
      )
    await input(items()[0]!, 'x y')
    await press(items()[0]!, 'Enter')
    expect(yamlOf(builder)).toContain('\ntags: [x y, b]')

    const add = field(root, 'tags')
    expect(add.classList.contains('frontmatter-item-add')).toBe(true)
    await input(add, 'yes')
    await press(add, 'Enter')
    expect(yamlOf(builder)).toContain('\ntags: [x y, b, "yes"]')
    expect(add.value).toBe('')

    const remove = row(root, 'tags').querySelectorAll<HTMLButtonElement>(
      '.frontmatter-item-remove'
    )
    expect(remove[1]!.getAttribute('aria-label')).toBe('Remove b')
    remove[1]!.click()
    await nextTick()
    expect(yamlOf(builder)).toContain('\ntags: [x y, "yes"]')
  })

  test('is an empty table for an empty frontmatter', async () => {
    const { root } = await create('---\n---\n\nBody\n')
    const dom = block(root)
    expect(dom.dataset.view).toBe('properties')
    expect(dom.querySelector('.frontmatter-empty')?.textContent).toBe(
      'No properties'
    )
    expect(dom.querySelectorAll('.frontmatter-property')).toHaveLength(0)
  })

  test('keeps the field that is edited when the text changes elsewhere', async () => {
    const { builder, root } = await create(all)
    const title = field<HTMLTextAreaElement>(root, 'title')
    await input(title, 'Typed')
    expect(document.activeElement).toBe(title)

    setText(builder, 'title: Other\ncount: 7\nextra: 1')
    await nextTick()
    // The rows show the new text.
    expect(field(root, 'count').value).toBe('7')
    expect(row(root, 'extra')).not.toBeNull()
    expect(row(root, 'tags')).toBeNull()
    // The edited field is the same element, with the focus and the
    // input that is not committed.
    expect(field(root, 'title')).toBe(title)
    expect(document.activeElement).toBe(title)
    expect(title.value).toBe('Typed')
    expect(title.dataset.dirty).toBe('true')

    // A field that is not edited takes the new value.
    setText(builder, 'title: Other\ncount: 8\nextra: 1')
    await nextTick()
    expect(field(root, 'count').value).toBe('8')
  })

  test('shows the source with a reason when the table cannot show the text', async () => {
    const { builder, root } = await create(all)
    setText(builder, 'title: x\nobj:\n  a: 1')
    await nextTick()
    const dom = block(root)
    expect(dom.dataset.view).toBe('source')
    expect(reason(root).textContent).toBe('A value has keys of its own.')
    expect(toggle(root).disabled).toBe(true)
    expect(toggle(root).getAttribute('aria-pressed')).toBe('true')

    setText(builder, 'title: [x')
    await nextTick()
    expect(reason(root).textContent).toBe('The YAML has an error.')

    // A text that the table can show again brings the table back.
    setText(builder, 'title: x')
    await nextTick()
    expect(dom.dataset.view).toBe('properties')
    expect(reason(root).textContent).toBe('')
    expect(toggle(root).getAttribute('aria-pressed')).toBe('false')
  })

  test('brings the table back with setMarkdown', async () => {
    const { builder, root } = await create(all)
    builder.setMarkdown('---\nk: [x\n---\n\nBody\n')
    await nextTick()
    expect(block(root).dataset.view).toBe('source')
    builder.setMarkdown(all)
    await nextTick()
    expect(block(root).dataset.view).toBe('properties')
    expect(block(root).querySelectorAll('.frontmatter-property')).toHaveLength(
      6
    )
  })

  test('keeps the source that has the focus until the focus leaves it', async () => {
    const { builder, root, view } = await create(all, { codeMirror: false })
    setText(builder, 'title: [x')
    await nextTick()
    // The caret is in the source.
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 3))
    )
    setText(builder, 'title: x')
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 3))
    )
    await nextTick()
    expect(block(root).dataset.view).toBe('source')
    expect(toggle(root).disabled).toBe(false)

    // The caret goes to the body.
    const body = view.state.doc.firstChild!.nodeSize + 1
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, body))
    )
    await nextTick()
    expect(block(root).dataset.view).toBe('properties')
  })

  test('keeps the source that the user chose', async () => {
    const { builder, root } = await create(all)
    toggle(root).click()
    setText(builder, 'title: [x')
    setText(builder, 'title: x')
    await nextTick()
    expect(block(root).dataset.view).toBe('source')
  })

  test('gives the focus to the source when it falls back from the table', async () => {
    const { builder, root, view } = await create(all)
    field(root, 'count').focus()
    setText(builder, 'title: [x')
    await Promise.resolve()
    expect(block(root).dataset.view).toBe('source')
    expect(view.state.selection.from).toBe(1)
  })

  test('switches between the table and the source', async () => {
    const { builder, root } = await create(all)
    const dom = block(root)
    toggle(root).click()
    expect(dom.dataset.view).toBe('source')
    expect(toggle(root).getAttribute('aria-pressed')).toBe('true')
    expect(dom.querySelector('.frontmatter-properties')).toHaveProperty(
      'hidden',
      true
    )
    expect(dom.querySelector('.frontmatter-code')).not.toBeNull()

    // The view stays after the node views are drawn again.
    builder.setLocale({ 'frontmatter.source': 'YAML' })
    await nextTick()
    expect(block(root).dataset.view).toBe('source')
    expect(toggle(root).getAttribute('aria-label')).toBe('YAML')

    toggle(root).click()
    await nextTick()
    expect(block(root).dataset.view).toBe('properties')
    expect(block(root).querySelectorAll('.frontmatter-property')).toHaveLength(
      6
    )
  })

  test('starts with the source with `defaultView`', async () => {
    const { root } = await create(all, {
      frontmatter: { defaultView: 'source' },
    })
    expect(block(root).dataset.view).toBe('source')
    expect(reason(root).textContent).toBe('')
    expect(toggle(root).disabled).toBe(false)
  })

  test('shows only the source for TOML', async () => {
    const { root } = await create('+++\ntitle = "x"\n+++\n\nBody\n', {
      frontmatter: { formats: ['yaml', 'toml'] },
    })
    const dom = block(root)
    expect(dom.dataset.format).toBe('toml')
    expect(dom.dataset.view).toBe('source')
    expect(toggle(root).hidden).toBe(true)
    expect(reason(root).textContent).toBe('')
  })

  test('works without CodeMirror', async () => {
    const { builder, root, view } = await create(all, { codeMirror: false })
    const dom = block(root)
    expect(dom.dataset.view).toBe('properties')
    await input(field(root, 'count'), '5')
    await press(field(root, 'count'), 'Enter')
    expect(yamlOf(builder)).toContain('\ncount: 5\n')

    toggle(root).click()
    const pre = dom.querySelector('pre[data-type="frontmatter"]')!
    expect(pre.closest('.frontmatter-source')).toHaveProperty('hidden', false)
    expect(pre.textContent).toBe(view.state.doc.firstChild!.textContent)
  })

  test('disables the fields in a read-only editor, but not the toggle', async () => {
    const { builder, root } = await create(all, { readonly: true })
    const dom = block(root)
    const controls = dom.querySelectorAll<HTMLInputElement>(
      '.frontmatter-properties input, .frontmatter-properties textarea'
    )
    expect(controls.length).toBeGreaterThan(0)
    for (const control of controls) expect(control.disabled).toBe(true)
    expect(dom.querySelector('.frontmatter-item-remove')).toBeNull()
    expect(dom.querySelector('.frontmatter-item-add')).toBeNull()
    toggle(root).click()
    expect(dom.dataset.view).toBe('source')

    // The fields follow the editable state.
    builder.setReadonly(false)
    toggle(root).click()
    await nextTick()
    expect(field(root, 'count').disabled).toBe(false)
  })

  test('takes its texts from the locale', async () => {
    const { builder, root } = await create('---\n---\n\nBody\n')
    builder.setLocale({
      'block.frontmatter': 'Document data',
      'frontmatter.empty': 'No property yet',
      'frontmatter.source': 'YAML text',
    })
    await nextTick()
    const dom = block(root)
    expect(
      dom.querySelector('[role="group"]')?.getAttribute('aria-label')
    ).toBe('Document data')
    expect(dom.querySelector('.frontmatter-empty')?.textContent).toBe(
      'No property yet'
    )
    expect(toggle(root).getAttribute('aria-label')).toBe('YAML text')
  })

  test('keeps two editors apart', async () => {
    const one = await create(all)
    const two = await create(all, { frontmatter: { defaultView: 'source' } })
    expect(block(one.root).dataset.view).toBe('properties')
    expect(block(two.root).dataset.view).toBe('source')

    toggle(two.root).click()
    await input(field(two.root, 'count'), '9')
    await press(field(two.root, 'count'), 'Enter')
    expect(yamlOf(two.builder)).toContain('\ncount: 9\n')
    expect(one.builder.getMarkdown()).toBe(all)
    // The ids of the fields are not the same.
    expect(field(one.root, 'count').id).not.toBe(field(two.root, 'count').id)
  })

  test('sends Mod-z to the history, unless the field has input', async () => {
    const { builder, root } = await create(all)
    const count = field(root, 'count')
    await input(count, '4')
    await press(count, 'Enter')
    expect(yamlOf(builder)).toContain('\ncount: 4\n')

    // The field has input that is not committed: it undoes it on its own.
    await input(count, '5')
    expect((await press(count, 'z', mod)).defaultPrevented).toBe(false)
    expect(yamlOf(builder)).toContain('\ncount: 4\n')

    await press(count, 'Escape')
    expect((await press(count, 'z', mod)).defaultPrevented).toBe(true)
    expect(builder.getMarkdown()).toBe(all)
    await press(count, 'z', { ...mod, shiftKey: true })
    expect(yamlOf(builder)).toContain('\ncount: 4\n')
  })

  test('moves between the body and the rows with the keys', async () => {
    const { root, view } = await create(all)
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)
    vi.spyOn(view, 'endOfTextblock').mockReturnValue(true)
    const start = view.state.doc.firstChild!.nodeSize + 1
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, start))
    )
    // ArrowUp at the start of the body goes to the last row.
    await press(view.dom, 'ArrowUp')
    await nextTick()
    const add = field(root, 'tags')
    expect(document.activeElement).toBe(add)

    // ArrowUp and ArrowDown move between the rows.
    await press(add, 'ArrowUp')
    expect(document.activeElement).toBe(field(root, 'updated'))
    await press(field(root, 'draft'), 'ArrowDown')
    expect(document.activeElement).toBe(field(root, 'date'))

    // ArrowDown and Tab leave the last row for the body.
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 3))
    )
    expect((await press(add, 'ArrowDown')).defaultPrevented).toBe(true)
    expect(view.state.selection.from).toBe(start)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 3))
    )
    expect((await press(add, 'Tab')).defaultPrevented).toBe(true)
    expect(view.state.selection.from).toBe(start)
    // Tab elsewhere is the move of the browser.
    expect((await press(field(root, 'count'), 'Tab')).defaultPrevented).toBe(
      false
    )
  })

  test('gives the focus to the toggle for a caret in an empty table', async () => {
    const { root, view } = await create('---\n---\n\nBody\n')
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1))
    )
    await nextTick()
    expect(document.activeElement).toBe(toggle(root))
  })
})
