import { commandsCtx, editorViewCtx } from '@milkdown/kit/core'
import { setFrontmatterCommand } from '@milkdown/kit/plugin/frontmatter'
import { browser } from '@milkdown/kit/prose'
import { redo, undo } from '@milkdown/kit/prose/history'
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

const typeButton = (root: Element, key: string) =>
  row(root, key).querySelector<HTMLButtonElement>('.frontmatter-type')!

const removeButton = (root: Element, key: string) =>
  row(root, key).querySelector<HTMLButtonElement>('.frontmatter-remove')!

const addButton = (root: Element) =>
  block(root).querySelector<HTMLButtonElement>('.frontmatter-add')!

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
      expect(yamlOf(builder)).toContain(`\n${key}:\n`)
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
      const name = row(root, key).querySelector('.frontmatter-key-name')!
      expect(name.textContent).toBe(key)
      expect(field(root, key).getAttribute('aria-labelledby')).toBe(name.id)
    }
    const list = row(root, 'tags').querySelector('.frontmatter-list')!
    expect(list.getAttribute('aria-labelledby')).toBe(
      row(root, 'tags').querySelector('.frontmatter-key-name')!.id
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
    // An editable table has only the button that adds a property.
    expect(dom.querySelector('.frontmatter-empty')).toBeNull()
    expect(dom.querySelector('.frontmatter-add-label')?.textContent).toBe(
      'Add property'
    )
    expect(dom.querySelectorAll('.frontmatter-property')).toHaveLength(0)
  })

  test('says that a read-only table has no properties', async () => {
    const { root } = await create('---\n---\n\nBody\n', { readonly: true })
    const dom = block(root)
    expect(dom.querySelector('.frontmatter-empty')?.textContent).toBe(
      'No properties'
    )
    expect(dom.querySelector('.frontmatter-add')).toBeNull()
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
    const { builder, root } = await create('---\nk: 1\n---\n\nBody\n')
    builder.setLocale({
      'block.frontmatter': 'Document data',
      'frontmatter.addProperty': 'Add one property',
      'frontmatter.source': 'YAML text',
      'frontmatter.typeOf': 'Kind of {key}: {type}',
      'frontmatter.type.number': 'Numeric',
      'frontmatter.removeProperty': 'Delete {key}',
    })
    await nextTick()
    const dom = block(root)
    expect(
      dom.querySelector('[role="group"]')?.getAttribute('aria-label')
    ).toBe('Document data')
    expect(dom.querySelector('.frontmatter-add-label')?.textContent).toBe(
      'Add one property'
    )
    expect(toggle(root).getAttribute('aria-label')).toBe('YAML text')
    expect(typeButton(root, 'k').getAttribute('aria-label')).toBe(
      'Kind of k: Numeric'
    )
    expect(removeButton(root, 'k').getAttribute('aria-label')).toBe('Delete k')

    builder.setReadonly(true)
    builder.setMarkdown('---\n---\n\nBody\n')
    builder.setLocale({ 'frontmatter.empty': 'No property yet' })
    await nextTick()
    expect(block(root).querySelector('.frontmatter-empty')?.textContent).toBe(
      'No property yet'
    )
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
    // Tab leaves from the last control, the button that adds a property.
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 3))
    )
    expect((await press(addButton(root), 'Tab')).defaultPrevented).toBe(true)
    expect(view.state.selection.from).toBe(start)
    // Tab elsewhere is the move of the browser.
    expect((await press(field(root, 'count'), 'Tab')).defaultPrevented).toBe(
      false
    )
  })

  test('gives the focus to the add button for a caret in an empty table', async () => {
    const { root, view } = await create('---\n---\n\nBody\n')
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1))
    )
    await nextTick()
    expect(document.activeElement).toBe(addButton(root))
  })

  test('takes no focus from a caret in an empty read-only table', async () => {
    const { root, view } = await create('---\n---\n\nBody\n', {
      readonly: true,
    })
    const enter = vi.spyOn(toggle(root), 'focus')
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1))
    )
    await nextTick()
    // A read-only table takes no focus from the caret.
    expect(enter).not.toHaveBeenCalled()
  })
})

describe('frontmatter table: whole properties', () => {
  const create = useEditors()

  const keyName = (root: Element, key: string) =>
    row(root, key).querySelector<HTMLElement>('.frontmatter-key-name')!

  const newRow = (root: Element) =>
    block(root).querySelector<HTMLElement>('.frontmatter-new')

  const nameInput = (root: Element) =>
    block(root).querySelector<HTMLInputElement>('.frontmatter-key-input')!

  const menuOf = (button: HTMLElement) =>
    button.ownerDocument.getElementById(button.getAttribute('aria-controls')!)

  // The menu takes its place, and then the focus, after a promise.
  const placed = () => new Promise((resolve) => setTimeout(resolve, 0))

  const options = (button: HTMLElement) => [
    ...menuOf(button)!.querySelectorAll<HTMLButtonElement>(
      '[role="menuitemradio"]'
    ),
  ]

  const announced = (root: Element) =>
    block(root).querySelector('.frontmatter-announce')!.textContent

  // Open the menu of a type button, and choose a type in it.
  async function chooseType(button: HTMLElement, type: string) {
    button.click()
    await nextTick()
    options(button)
      .find((option) => option.dataset.type === type)!
      .click()
    await nextTick()
  }

  async function addProperty(root: Element, name: string, type?: string) {
    addButton(root).click()
    await nextTick()
    if (type)
      await chooseType(newRow(root)!.querySelector('.frontmatter-type')!, type)
    await input(nameInput(root), name)
    await press(nameInput(root), 'Enter')
    await nextTick()
  }

  const simple = '---\ntitle: Hello # a comment\ncount: 3\n---\n\nBody\n'

  test('adds a property of each type with one change', async () => {
    const { builder, root, view } = await create(simple)
    const lines: Record<string, string> = {
      text: 'txt:',
      number: 'num:',
      checkbox: 'chk: false',
      date: 'day:',
      datetime: 'at:',
      list: 'tags: []',
    }
    for (const [type, line] of Object.entries(lines)) {
      const key = line.split(':')[0]!
      const before = builder.getMarkdown()
      await addProperty(root, key, type)
      expect(yamlOf(builder)).toBe(
        `${before.split('\n---\n')[0]!.slice(4)}\n${line}`
      )
      expect(row(root, key).dataset.type).toBe(type)
      // The focus goes to the value.
      expect(document.activeElement).toBe(field(root, key))
      expect(announced(root)).toBe(`Added ${key}.`)
      // One change is one step of the history.
      undo(view.state, view.dispatch)
      expect(builder.getMarkdown()).toBe(before)
      redo(view.state, view.dispatch)
      await nextTick()
      expect(yamlOf(builder)).toContain(`\n${line}`)
    }
  })

  test('shows a row with a name field, the type and no write', async () => {
    const { builder, root } = await create(simple)
    addButton(root).click()
    await nextTick()
    const name = nameInput(root)
    expect(document.activeElement).toBe(name)
    expect(name.getAttribute('aria-label')).toBe('Property name')
    expect(name.placeholder).toBe('Property name')
    const type = newRow(root)!.querySelector<HTMLElement>('.frontmatter-type')!
    expect(type.getAttribute('aria-label')).toBe('Type: Text')
    // The row takes the place of the button.
    expect(block(root).querySelector('.frontmatter-add')).toBeNull()
    expect(builder.getMarkdown()).toBe(simple)
  })

  test('drops the new property on Escape, or with an empty name', async () => {
    const { builder, root } = await create(simple)
    addButton(root).click()
    await nextTick()
    await input(nameInput(root), 'draft')
    await press(nameInput(root), 'Escape')
    await nextTick()
    expect(newRow(root)).toBeNull()
    expect(document.activeElement).toBe(addButton(root))

    addButton(root).click()
    await nextTick()
    await input(nameInput(root), '   ')
    await press(nameInput(root), 'Enter')
    await nextTick()
    expect(newRow(root)).toBeNull()
    expect(builder.getMarkdown()).toBe(simple)
  })

  test('refuses a name that a property has, with a message', async () => {
    const { builder, root } = await create(simple)
    addButton(root).click()
    await nextTick()
    await input(nameInput(root), ' count ')
    await press(nameInput(root), 'Enter')
    const name = nameInput(root)
    expect(name.getAttribute('aria-invalid')).toBe('true')
    const message = newRow(root)!.querySelector('.frontmatter-message')!
    expect(message.textContent).toBe('A property has this name already.')
    expect(message.getAttribute('role')).toBe('alert')
    expect(name.getAttribute('aria-describedby')).toBe(message.id)
    expect(builder.getMarkdown()).toBe(simple)
    // A new input clears the error.
    await input(name, 'other')
    expect(name.getAttribute('aria-invalid')).toBeNull()
  })

  test('quotes a name that needs quotes', async () => {
    const { builder, root } = await create(simple)
    await addProperty(root, 'a: b')
    expect(yamlOf(builder)).toContain('\n"a: b":')
    expect(row(root, 'a: b')).not.toBeNull()
  })

  test('adds the property on blur, and keeps the focus where it goes', async () => {
    const { builder, root, view } = await create(simple)
    addButton(root).click()
    await nextTick()
    await input(nameInput(root), 'tags')
    // The focus that goes to the type of the new row writes nothing.
    const type = newRow(root)!.querySelector<HTMLElement>('.frontmatter-type')!
    nameInput(root).dispatchEvent(
      new FocusEvent('blur', { relatedTarget: type })
    )
    await nextTick()
    expect(builder.getMarkdown()).toBe(simple)
    // The focus that goes to the body writes it.
    view.dom.focus()
    nameInput(root).dispatchEvent(
      new FocusEvent('blur', { relatedTarget: view.dom })
    )
    await nextTick()
    await nextTick()
    expect(yamlOf(builder)).toContain('\ntags:')
    expect(document.activeElement).toBe(view.dom)
  })

  test('chooses the type of a new property with the keys', async () => {
    const { builder, root } = await create(simple)
    addButton(root).click()
    await nextTick()
    await input(nameInput(root), 'tags')
    const type = newRow(root)!.querySelector<HTMLElement>('.frontmatter-type')!
    await press(type, 'ArrowDown')
    await nextTick()
    await placed()
    // The menu opens on the current type.
    expect(type.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(options(type)[0])
    await press(document.activeElement as HTMLElement, 'End')
    expect(document.activeElement).toBe(options(type)[5])
    ;(document.activeElement as HTMLElement).click()
    await nextTick()
    await nextTick()
    // The focus goes back to the name, which keeps its text.
    expect(document.activeElement).toBe(nameInput(root))
    expect(nameInput(root).value).toBe('tags')
    expect(newRow(root)!.dataset.type).toBe('list')
    await press(nameInput(root), 'Enter')
    expect(yamlOf(builder)).toContain('\ntags: []')
  })

  test('has a menu of the types on each row', async () => {
    const { root } = await create(simple)
    const button = typeButton(root, 'count')
    expect(button.getAttribute('aria-haspopup')).toBe('menu')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.getAttribute('aria-label')).toBe('Type of count: Number')
    button.click()
    await nextTick()
    await placed()
    const menu = menuOf(button)!
    expect(menu.getAttribute('role')).toBe('menu')
    expect(menu.style.visibility).toBe('')
    expect(menu.getAttribute('aria-labelledby')).toBe(button.id)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(
      options(button).map(
        (option) =>
          `${option.textContent!.trim()}:${option.getAttribute('aria-checked')}`
      )
    ).toEqual([
      'Text:false',
      'Number:true',
      'Checkbox:false',
      'Date:false',
      'Date and time:false',
      'List:false',
    ])
    // The checked item has the focus. The arrows move it, and wrap.
    expect(document.activeElement).toBe(options(button)[1])
    await press(options(button)[1]!, 'ArrowDown')
    expect(document.activeElement).toBe(options(button)[2])
    await press(options(button)[2]!, 'ArrowUp')
    await press(options(button)[1]!, 'ArrowUp')
    await press(options(button)[0]!, 'ArrowUp')
    expect(document.activeElement).toBe(options(button)[5])
    await press(options(button)[5]!, 'Home')
    expect(document.activeElement).toBe(options(button)[0])

    // Escape closes it, and gives the focus back.
    const event = await press(options(button)[0]!, 'Escape')
    expect(event.defaultPrevented).toBe(true)
    expect(menuOf(button)).toBeNull()
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button)
  })

  test('closes the menu on a press out of it', async () => {
    const { root } = await create(simple)
    const button = typeButton(root, 'count')
    button.click()
    await nextTick()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await nextTick()
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })

  test('changes the type of a property', async () => {
    const { builder, root, view } = await create(simple)
    await chooseType(typeButton(root, 'count'), 'text')
    expect(yamlOf(builder)).toBe('title: Hello # a comment\ncount: "3"')
    expect(row(root, 'count').dataset.type).toBe('text')
    expect(document.activeElement).toBe(typeButton(root, 'count'))

    await chooseType(typeButton(root, 'title'), 'list')
    expect(yamlOf(builder)).toBe('title: # a comment\n  - Hello\ncount: "3"')
    // The same type writes nothing.
    await chooseType(typeButton(root, 'title'), 'list')
    expect(yamlOf(builder)).toBe('title: # a comment\n  - Hello\ncount: "3"')
    undo(view.state, view.dispatch)
    undo(view.state, view.dispatch)
    expect(builder.getMarkdown()).toBe(simple)
  })

  test('keeps the type of a value that does not convert', async () => {
    const { builder, root } = await create(simple)
    await chooseType(typeButton(root, 'title'), 'number')
    expect(yamlOf(builder)).toContain('title: # a comment')
    expect(row(root, 'title').dataset.type).toBe('number')
    // An empty value changes only its type in the table.
    await chooseType(typeButton(root, 'title'), 'date')
    expect(row(root, 'title').dataset.type).toBe('date')
    expect(yamlOf(builder)).toContain('title: # a comment')
    await chooseType(typeButton(root, 'title'), 'text')
    expect(row(root, 'title').dataset.type).toBe('text')
  })

  test('removes a property, and moves the focus to the next key', async () => {
    const { builder, root, view } = await create(
      '---\n# about a\na: 1\nb: 2\nc: 3\n---\n\nBody\n'
    )
    removeButton(root, 'b').focus()
    removeButton(root, 'b').click()
    await nextTick()
    await nextTick()
    expect(yamlOf(builder)).toBe('# about a\na: 1\nc: 3')
    expect(document.activeElement).toBe(keyName(root, 'c'))
    expect(announced(root)).toBe('Removed b.')

    // The last row gives the focus to the row before it.
    removeButton(root, 'c').click()
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(keyName(root, 'a'))

    // A comment on the first line of the text belongs to the text, and
    // stays. The only row gives the focus to the add button.
    removeButton(root, 'a').click()
    await nextTick()
    await nextTick()
    expect(yamlOf(builder)).toBe('# about a')
    expect(block(root).dataset.view).toBe('properties')
    expect(document.activeElement).toBe(addButton(root))

    undo(view.state, view.dispatch)
    expect(yamlOf(builder)).toBe('# about a\na: 1')
  })

  test('renames a key with Enter, and keeps the focus on it', async () => {
    const { builder, root, view } = await create(simple)
    keyName(root, 'count').click()
    await nextTick()
    const name = nameInput(root)
    expect(document.activeElement).toBe(name)
    expect(name.value).toBe('count')
    // The field of the value is still named by the key, not by the field
    // of the rename.
    const label = field(root, 'count').getAttribute('aria-labelledby')!
    expect(label).not.toBe(name.id)
    expect(document.getElementById(label)!.textContent).toBe('count')
    await input(name, 'total')
    await press(name, 'Enter')
    await nextTick()
    expect(yamlOf(builder)).toBe('title: Hello # a comment\ntotal: 3')
    expect(document.activeElement).toBe(keyName(root, 'total'))
    undo(view.state, view.dispatch)
    expect(builder.getMarkdown()).toBe(simple)
  })

  test('renames with F2, refuses a bad name and drops it on Escape', async () => {
    const { builder, root } = await create(simple)
    await press(keyName(root, 'count'), 'F2')
    await nextTick()
    const name = nameInput(root)
    await input(name, 'title')
    await press(name, 'Enter')
    expect(name.getAttribute('aria-invalid')).toBe('true')
    expect(
      row(root, 'count').querySelector('.frontmatter-message')?.textContent
    ).toBe('A property has this name already.')
    await input(name, '')
    await press(name, 'Enter')
    expect(
      row(root, 'count').querySelector('.frontmatter-message')?.textContent
    ).toBe('Enter a name.')
    await press(name, 'Escape')
    await nextTick()
    await nextTick()
    expect(nameInput(root)).toBeNull()
    expect(document.activeElement).toBe(keyName(root, 'count'))

    // The same name writes nothing.
    keyName(root, 'count').click()
    await nextTick()
    await press(nameInput(root), 'Enter')
    await nextTick()
    expect(builder.getMarkdown()).toBe(simple)
    expect(nameInput(root)).toBeNull()
  })

  test('keeps the type of an empty value through a rename', async () => {
    const { builder, root } = await create(simple)
    await input(field(root, 'count'), '')
    await press(field(root, 'count'), 'Enter')
    expect(yamlOf(builder)).toBe('title: Hello # a comment\ncount:')
    keyName(root, 'count').click()
    await nextTick()
    await input(nameInput(root), 'total')
    await press(nameInput(root), 'Enter')
    await nextTick()
    expect(row(root, 'total').dataset.type).toBe('number')
  })

  test('drops the stale type of the new name in the rename of a key with no type', async () => {
    const { root } = await create(simple)
    // The key that goes leaves its type behind.
    await addProperty(root, 'day', 'date')
    removeButton(root, 'day').click()
    await nextTick()
    await nextTick()
    await addProperty(root, 'x')
    expect(row(root, 'x').dataset.type).toBe('text')
    keyName(root, 'x').click()
    await nextTick()
    await input(nameInput(root), 'day')
    await press(nameInput(root), 'Enter')
    await nextTick()
    expect(row(root, 'day').dataset.type).toBe('text')
  })

  test('writes nothing for a name with spaces at its ends and no edit', async () => {
    const text = '---\n" title ": 1\n---\n\nBody\n'
    const { builder, root } = await create(text)
    keyName(root, ' title ').click()
    await nextTick()
    expect(nameInput(root).value).toBe(' title ')
    await press(nameInput(root), 'Enter')
    await nextTick()
    expect(nameInput(root)).toBeNull()
    expect(builder.getMarkdown()).toBe(text)

    // A name that the user changed has no spaces at its ends.
    keyName(root, ' title ').click()
    await nextTick()
    await input(nameInput(root), ' name ')
    await press(nameInput(root), 'Enter')
    await nextTick()
    expect(yamlOf(builder)).toBe('name: 1')
  })

  test('has no buttons of whole properties when read-only', async () => {
    const { root } = await create(simple, { readonly: true })
    const dom = block(root)
    expect(dom.querySelector('.frontmatter-add')).toBeNull()
    expect(dom.querySelector('.frontmatter-remove')).toBeNull()
    expect(dom.querySelector('.frontmatter-type')).toBeNull()
    expect(keyName(root, 'count').tagName).toBe('SPAN')
    expect(dom.querySelector('.frontmatter-type-icon')).not.toBeNull()
  })

  test('keeps the fields of names while the editor is read-only', async () => {
    const { builder, root } = await create(simple)
    addButton(root).click()
    await nextTick()
    await input(nameInput(root), 'extra')
    builder.setReadonly(true)
    await nextTick()
    expect(nameInput(root).disabled).toBe(true)
    expect(nameInput(root).value).toBe('extra')
    expect(newRow(root)!.querySelector('.frontmatter-type')).toBeNull()
    // A blur in a read-only editor writes nothing.
    nameInput(root).dispatchEvent(new FocusEvent('blur'))
    await nextTick()
    expect(builder.getMarkdown()).toBe(simple)
    builder.setReadonly(false)
    await nextTick()
    expect(nameInput(root).disabled).toBe(false)
    await press(nameInput(root), 'Enter')
    expect(yamlOf(builder)).toBe('title: Hello # a comment\ncount: 3\nextra:')

    keyName(root, 'count').click()
    await nextTick()
    await input(nameInput(root), 'total')
    builder.setReadonly(true)
    await nextTick()
    expect(nameInput(root).disabled).toBe(true)
    expect(nameInput(root).value).toBe('total')
    builder.setReadonly(false)
    await nextTick()
    await press(nameInput(root), 'Enter')
    expect(yamlOf(builder)).toBe('title: Hello # a comment\ntotal: 3\nextra:')
  })

  test('keeps a rename and a menu while their key is there', async () => {
    const { builder, root } = await create(simple)
    keyName(root, 'count').click()
    await nextTick()
    await input(nameInput(root), 'total')
    setText(builder, 'title: Other\ncount: 4')
    await nextTick()
    expect(nameInput(root).value).toBe('total')
    expect(document.activeElement).toBe(nameInput(root))

    // The key goes: the rename goes too.
    setText(builder, 'title: Other')
    await nextTick()
    expect(nameInput(root)).toBeNull()

    const button = typeButton(root, 'title')
    button.click()
    await nextTick()
    await placed()
    setText(builder, 'title: Changed\nmore: 1')
    await nextTick()
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(options(button)[0])
    // The row goes: its menu goes, and the focus goes to the next key.
    setText(builder, 'more: 1')
    await nextTick()
    await nextTick()
    expect(block(root).querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(keyName(root, 'more'))
  })

  test('keeps a new property through a change elsewhere', async () => {
    const { builder, root } = await create(simple)
    addButton(root).click()
    await nextTick()
    await input(nameInput(root), 'extra')
    setText(builder, 'title: Other\nextra: 1')
    await nextTick()
    expect(nameInput(root).value).toBe('extra')
    // The name is there now.
    await press(nameInput(root), 'Enter')
    expect(nameInput(root).getAttribute('aria-invalid')).toBe('true')
    expect(yamlOf(builder)).toBe('title: Other\nextra: 1')
  })

  test('has the controls of a row in the order of Tab', async () => {
    const { root } = await create(simple)
    const controls = [
      ...row(root, 'count').querySelectorAll<HTMLElement>(
        'button, input, textarea'
      ),
    ]
    expect(controls.map((control) => control.className)).toEqual([
      'frontmatter-type',
      'frontmatter-key-name',
      'frontmatter-input',
      'frontmatter-remove',
    ])
    expect(removeButton(root, 'count').getAttribute('aria-label')).toBe(
      'Remove count'
    )
    expect(keyName(root, 'count').title).toBe('Rename count')
  })

  test('sends Mod-z to the history from the buttons', async () => {
    const { builder, root } = await create(simple)
    await addProperty(root, 'extra')
    expect(yamlOf(builder)).toContain('\nextra:')
    const event = await press(typeButton(root, 'extra'), 'z', mod)
    expect(event.defaultPrevented).toBe(true)
    expect(builder.getMarkdown()).toBe(simple)
  })

  test('writes a name that is typed when the views are made again', async () => {
    const { builder, root } = await create(simple)
    addButton(root).click()
    await nextTick()
    await input(nameInput(root), 'extra')
    blurOnRemove()
    builder.setLocale({ 'frontmatter.source': 'YAML' })
    await Promise.resolve()
    await nextTick()
    expect(yamlOf(builder)).toBe('title: Hello # a comment\ncount: 3\nextra:')
  })

  test('keeps the table and shows why when a whole change is refused', async () => {
    const { builder, root } = await create(simple)
    // A name that is too long for YAML.
    addButton(root).click()
    await nextTick()
    const long = 'x'.repeat(1100)
    await input(nameInput(root), long)
    await press(nameInput(root), 'Enter')
    expect(block(root).dataset.view).toBe('properties')
    expect(nameInput(root).value).toBe(long)
    expect(nameInput(root).getAttribute('aria-invalid')).toBe('true')
    expect(
      newRow(root)!.querySelector('.frontmatter-message')!.textContent
    ).toBe('This name is too long.')
    expect(document.activeElement).toBe(nameInput(root))
    expect(builder.getMarkdown()).toBe(simple)
  })

  test('keeps the row and shows why when a plugin refuses a whole change', async () => {
    const { builder, view, root } = await create(simple)
    const refuse = new Plugin({ filterTransaction: (tr) => !tr.docChanged })
    view.updateState(
      view.state.reconfigure({ plugins: [...view.state.plugins, refuse] })
    )
    await nextTick()
    addButton(root).click()
    await nextTick()
    await input(nameInput(root), 'extra')
    await press(nameInput(root), 'Enter')
    await nextTick()
    expect(nameInput(root).value).toBe('extra')
    expect(nameInput(root).getAttribute('aria-invalid')).toBe('true')
    expect(
      newRow(root)!.querySelector('.frontmatter-message')!.textContent
    ).toContain('cannot be written exactly')

    removeButton(root, 'count').click()
    await nextTick()
    expect(
      row(root, 'count').querySelector('.frontmatter-message')!.textContent
    ).toContain('cannot be written exactly')
    expect(block(root).dataset.view).toBe('properties')
    expect(builder.getMarkdown()).toBe(simple)
  })

  test('shows in the row a removal that cannot be written', async () => {
    const text = '---\n{a: 1, # c\n k: 2}\n---\n\nBody\n'
    const { builder, root } = await create(text)
    removeButton(root, 'k').focus()
    removeButton(root, 'k').click()
    await nextTick()
    expect(block(root).dataset.view).toBe('properties')
    const message = row(root, 'k').querySelector('.frontmatter-message')!
    expect(message.getAttribute('role')).toBe('alert')
    expect(message.textContent).toContain('cannot be written exactly')
    expect(removeButton(root, 'k').getAttribute('aria-describedby')).toBe(
      message.id
    )
    expect(document.activeElement).toBe(removeButton(root, 'k'))
    expect(builder.getMarkdown()).toBe(text)
  })

  test('shows in the row a datetime that a flow map cannot have', async () => {
    const text = '---\n{k: 2026-01-01}\n---\n\nBody\n'
    const { builder, root } = await create(text)
    await chooseType(typeButton(root, 'k'), 'datetime')
    await nextTick()
    expect(block(root).dataset.view).toBe('properties')
    const message = row(root, 'k').querySelector('.frontmatter-message')!
    expect(message.textContent).toContain('A date and time cannot be')
    expect(typeButton(root, 'k').getAttribute('aria-describedby')).toBe(
      message.id
    )
    expect(builder.getMarkdown()).toBe(text)
  })

  test('moves the focus after a name only on Enter and Tab', async () => {
    const { builder, root } = await create(simple)
    // A blur adds the property, and the focus stays where it goes.
    addButton(root).click()
    await nextTick()
    await input(nameInput(root), 'extra')
    field(root, 'title').focus()
    await nextTick()
    await nextTick()
    expect(yamlOf(builder)).toContain('\nextra:')
    expect(document.activeElement).toBe(field(root, 'title'))

    // Tab adds it, and the focus goes to its value.
    addButton(root).click()
    await nextTick()
    await input(nameInput(root), 'more')
    const tab = await press(nameInput(root), 'Tab')
    await nextTick()
    await nextTick()
    expect(tab.defaultPrevented).toBe(true)
    expect(yamlOf(builder)).toContain('\nmore:')
    expect(document.activeElement).toBe(field(root, 'more'))

    // Tab after a rename goes to the value of the row.
    keyName(root, 'count').click()
    await nextTick()
    await input(nameInput(root), 'total')
    await press(nameInput(root), 'Tab')
    await nextTick()
    await nextTick()
    expect(yamlOf(builder)).toContain('\ntotal: 3')
    expect(document.activeElement).toBe(field(root, 'total'))

    // A blur after a rename leaves the focus where it goes.
    keyName(root, 'total').click()
    await nextTick()
    await input(nameInput(root), 'sum')
    field(root, 'title').focus()
    await nextTick()
    await nextTick()
    expect(yamlOf(builder)).toContain('\nsum: 3')
    expect(document.activeElement).toBe(field(root, 'title'))
  })

  test('gives the focus to the part of its row that a rename blurs to', async () => {
    const { builder, root } = await create(simple)
    keyName(root, 'count').click()
    await nextTick()
    await input(nameInput(root), 'total')
    // The row is drawn again for its new key before the focus gets there.
    nameInput(root).dispatchEvent(
      new FocusEvent('blur', { relatedTarget: field(root, 'count') })
    )
    await nextTick()
    await nextTick()
    expect(yamlOf(builder)).toBe('title: Hello # a comment\ntotal: 3')
    expect(document.activeElement).toBe(field(root, 'total'))
  })

  test('keeps the type of an empty value through undo and redo', async () => {
    const { builder, root, view } = await create(simple)
    await addProperty(root, 'day', 'date')
    expect(row(root, 'day').dataset.type).toBe('date')
    undo(view.state, view.dispatch)
    await nextTick()
    expect(row(root, 'day')).toBeNull()
    redo(view.state, view.dispatch)
    await nextTick()
    expect(row(root, 'day').dataset.type).toBe('date')

    // A rename gives the hint to the new key, and the old key keeps it.
    keyName(root, 'day').click()
    await nextTick()
    await input(nameInput(root), 'when')
    await press(nameInput(root), 'Enter')
    await nextTick()
    expect(row(root, 'when').dataset.type).toBe('date')
    undo(view.state, view.dispatch)
    await nextTick()
    expect(row(root, 'day').dataset.type).toBe('date')
    expect(yamlOf(builder)).toBe('title: Hello # a comment\ncount: 3\nday:')
  })

  test('closes a menu on Escape before and after it has its place', async () => {
    const { root } = await create(simple)
    const button = typeButton(root, 'count')
    // Before: the menu is hidden, and the button has the focus.
    button.focus()
    await press(button, 'ArrowDown')
    await nextTick()
    expect(menuOf(button)!.style.visibility).toBe('hidden')
    const early = await press(button, 'Escape')
    await nextTick()
    expect(early.defaultPrevented).toBe(true)
    expect(menuOf(button)).toBeNull()
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button)
    // The place that comes after the close does nothing.
    await placed()
    expect(block(root).querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(button)

    // After: the checked item has the focus.
    await press(button, 'ArrowDown')
    await nextTick()
    await placed()
    expect(document.activeElement).toBe(options(button)[1])
    const late = await press(options(button)[1]!, 'Escape')
    await nextTick()
    expect(late.defaultPrevented).toBe(true)
    expect(menuOf(button)).toBeNull()
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button)
  })

  test('closes the menu of a new property first, then drops it', async () => {
    const { builder, root } = await create(simple)
    addButton(root).click()
    await nextTick()
    await input(nameInput(root), 'extra')
    const type = () =>
      newRow(root)!.querySelector<HTMLElement>('.frontmatter-type')!
    // A press opens the menu, and the focus stays in the name. Escape
    // before the place closes the menu, and the name stays.
    type().dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, cancelable: true })
    )
    await nextTick()
    expect(type().getAttribute('aria-expanded')).toBe('true')
    await press(nameInput(root), 'Escape')
    await nextTick()
    await placed()
    expect(type().getAttribute('aria-expanded')).toBe('false')
    expect(nameInput(root).value).toBe('extra')
    expect(document.activeElement).toBe(nameInput(root))

    // After the place, Escape in the menu closes it, and the focus goes
    // to the button.
    type().focus()
    await press(type(), 'ArrowDown')
    await nextTick()
    await placed()
    await press(document.activeElement as HTMLElement, 'Escape')
    await nextTick()
    expect(document.activeElement).toBe(type())
    expect(newRow(root)).not.toBeNull()
    expect(builder.getMarkdown()).toBe(simple)
  })

  test('drops a new property on Escape from its type button', async () => {
    const { builder, root } = await create(simple)
    addButton(root).click()
    await nextTick()
    await input(nameInput(root), 'extra')
    // jsdom gives no next element to a blur: the key goes to the button
    // with no blur of the name.
    const type = newRow(root)!.querySelector<HTMLElement>('.frontmatter-type')!
    const event = await press(type, 'Escape')
    await nextTick()
    await nextTick()
    expect(event.defaultPrevented).toBe(true)
    expect(newRow(root)).toBeNull()
    expect(document.activeElement).toBe(addButton(root))
    expect(builder.getMarkdown()).toBe(simple)
  })

  test('describes the key as a button that renames it', async () => {
    const { root } = await create(simple)
    const key = keyName(root, 'count')
    const description = document.getElementById(
      key.getAttribute('aria-describedby')!
    )!
    expect(description.textContent).toBe('Rename count')
    expect(key.textContent).toBe('count')
  })

  test('hides the menu until it has its place', async () => {
    const { root } = await create(simple)
    const button = typeButton(root, 'count')
    button.click()
    await nextTick()
    expect(menuOf(button)!.style.visibility).toBe('hidden')
    expect(document.activeElement).not.toBe(options(button)[1])
    await placed()
    expect(menuOf(button)!.style.visibility).toBe('')
    expect(document.activeElement).toBe(options(button)[1])
  })
})
