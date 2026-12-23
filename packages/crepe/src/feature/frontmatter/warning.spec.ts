import type { Extension } from '@codemirror/state'
import type { EditorView } from '@milkdown/kit/prose/view'

import { EditorState } from '@codemirror/state'
import { EditorView as CodeMirror } from '@codemirror/view'
import { codeBlockConfig } from '@milkdown/kit/component/code-block'
import { editorViewCtx } from '@milkdown/kit/core'
import { undo, undoDepth } from '@milkdown/kit/prose/history'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { nextTick } from 'vue'

import type { FrontmatterFeatureConfig } from './index'

import { CrepeBuilder } from '../../core'
import { codeMirror } from '../code-mirror'
import { frontmatter } from './index'

// A manual intersection observer, so that a test decides when a view
// mounts its editor. CodeMirror creates observers of its own, so each
// stub keeps its own targets.
const observers = new Set<StubIntersectionObserver>()

class StubIntersectionObserver {
  readonly targets = new Set<Element>()
  constructor(readonly callback: IntersectionObserverCallback) {
    observers.add(this)
  }
  observe(target: Element) {
    this.targets.add(target)
  }
  unobserve(target: Element) {
    this.targets.delete(target)
  }
  disconnect() {
    this.targets.clear()
    observers.delete(this)
  }
}

vi.stubGlobal('IntersectionObserver', StubIntersectionObserver)

interface Options {
  codeMirror?: boolean
  extensions?: Extension[]
  readonly?: boolean
  frontmatter?: FrontmatterFeatureConfig
}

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
      builder.addFeature(codeMirror, {
        languages: [],
        theme: [],
        extensions: options.extensions,
      })
    builder.addFeature(frontmatter, {
      defaultView: 'source',
      ...options.frontmatter,
    })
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

const warning = (root: Element) =>
  block(root).querySelector<HTMLElement>('.frontmatter-warning')!

const reason = (root: Element) =>
  block(root).querySelector<HTMLElement>('.frontmatter-reason')!

const toggle = (root: Element) =>
  block(root).querySelector<HTMLButtonElement>('.frontmatter-toggle')!

// Mount the CodeMirror editor of the view and give it back.
function mount(root: Element) {
  const dom = block(root).querySelector('.frontmatter-code')!
  for (const observer of observers) {
    if (!observer.targets.has(dom)) continue
    observer.callback(
      [{ target: dom, isIntersecting: true } as IntersectionObserverEntry],
      observer as unknown as IntersectionObserver
    )
  }
  return CodeMirror.findFromDOM(dom.querySelector<HTMLElement>('.cm-editor')!)!
}

// A change that a user makes in CodeMirror. The view sends on only what
// happens while CodeMirror has the focus.
function edit(cm: CodeMirror, from: number, to: number, insert: string) {
  const spy = vi.spyOn(cm, 'hasFocus', 'get').mockReturnValue(true)
  try {
    cm.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      userEvent: 'input',
    })
  } finally {
    spy.mockRestore()
  }
}

// The lines of CodeMirror that are marked, by their text.
const markedLines = (cm: CodeMirror) =>
  Array.from(
    cm.contentDOM.querySelectorAll('.cm-line.frontmatter-fence-line'),
    (line) => line.textContent
  )

// The numbers of the lines that the gutter marks.
const markedNumbers = (cm: CodeMirror) =>
  Array.from(
    cm.dom.querySelectorAll(
      '.cm-lineNumbers .cm-gutterElement.frontmatter-fence-gutter'
    ),
    (element) => element.textContent
  )

// The marks of the text that the editor manages, by their text.
const markedText = (root: Element) =>
  Array.from(
    block(root).querySelectorAll('pre .frontmatter-fence-line'),
    (mark) => mark.textContent
  )

// Insert a text in the frontmatter of the editor, as code does.
function insert(view: EditorView, offset: number, text: string) {
  view.dispatch(view.state.tr.insertText(text, 1 + offset))
}

const FENCE =
  'A marked line ends the frontmatter. The text after it becomes part of the document.'
const CR =
  'The text ends with a lone carriage return. It is lost when the document is written.'
const NUL =
  'The text has a U+0000 character. It changes to U+FFFD when the document is written.'

describe('frontmatter warning in CodeMirror', () => {
  const create = useEditors()

  test('shows and goes while the user types', async () => {
    const { root, view } = await create('---\na: 1\n---\n\nBody\n')
    const cm = mount(root)
    expect(warning(root).textContent).toBe('')
    expect(markedLines(cm)).toEqual([])

    edit(cm, 4, 4, '\n---')
    expect(view.state.doc.firstChild!.textContent).toBe('a: 1\n---')
    expect(warning(root).textContent).toBe(FENCE)
    expect(markedLines(cm)).toEqual(['---'])
    expect(markedNumbers(cm)).toEqual(['2'])

    // Text after the fence makes it a plain line.
    edit(cm, 8, 8, '-')
    expect(warning(root).textContent).toBe('')
    expect(markedLines(cm)).toEqual([])
    expect(markedNumbers(cm)).toEqual([])

    // Spaces after the fence do not.
    edit(cm, 8, 9, '  ')
    expect(warning(root).textContent).toBe(FENCE)
    expect(markedLines(cm)).toEqual(['---  '])
  })

  test('marks each line of a paste that ends the frontmatter', async () => {
    const { root, view } = await create('---\na: 1\n---\n\nBody\n')
    const cm = mount(root)
    edit(cm, 0, cm.state.doc.length, '---\nb: 2\n---\n\n# New\n')
    expect(view.state.doc.firstChild!.textContent).toBe(
      '---\nb: 2\n---\n\n# New\n'
    )
    expect(markedLines(cm)).toEqual(['---', '---'])
    expect(markedNumbers(cm)).toEqual(['1', '3'])
    expect(warning(root).textContent).toBe(FENCE)
    // The caret stays at the end of the paste.
    expect(cm.state.selection.main.head).toBe(cm.state.doc.length)
  })

  test('describes the text box of CodeMirror', async () => {
    const { root } = await create('---\na: 1\n---\n')
    const cm = mount(root)
    const message = warning(root)
    expect(message.getAttribute('role')).toBe('status')
    expect(message.id).not.toBe('')
    expect(cm.contentDOM.getAttribute('aria-describedby')).toBe(message.id)
  })

  test('changes nothing in the document and in the history', async () => {
    const { root, view } = await create('---\na: 1\n---\n')
    const cm = mount(root)
    edit(cm, 4, 4, '\n---')
    const doc = view.state.doc
    const depth = undoDepth(view.state)
    const dispatch = vi.spyOn(view, 'dispatch')
    // The view reads the text again, such as after a change elsewhere.
    view.dispatch(view.state.tr.setMeta('test', true))
    await Promise.resolve()
    await nextTick()
    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(view.state.doc).toBe(doc)
    expect(undoDepth(view.state)).toBe(depth)
    expect(warning(root).textContent).toBe(FENCE)

    // Undo takes the fence away, and the warning with it.
    undo(view.state, view.dispatch)
    expect(view.state.doc.firstChild!.textContent).toBe('a: 1')
    expect(cm.state.doc.toString()).toBe('a: 1')
    expect(warning(root).textContent).toBe('')
    expect(markedLines(cm)).toEqual([])
  })

  test('marks the line of a TOML frontmatter', async () => {
    const { root } = await create('+++\na = 1\n+++\n', {
      frontmatter: { formats: ['yaml', 'toml'] },
    })
    const cm = mount(root)
    edit(cm, 5, 5, '\n---')
    expect(warning(root).textContent).toBe('')
    expect(markedLines(cm)).toEqual([])
    edit(cm, 9, 9, '\n+++')
    expect(warning(root).textContent).toBe(FENCE)
    expect(markedLines(cm)).toEqual(['+++'])
  })

  test('writes a change at its offset in a text with carriage returns', async () => {
    const { root, view } = await create('---\na: 1\n---\n')
    insert(view, 4, '\r\nb: 2\r')
    const cm = mount(root)
    expect(cm.state.doc.toString()).toBe('a: 1\r\nb: 2\r')
    edit(cm, 10, 10, '3')
    expect(view.state.doc.firstChild!.textContent).toBe('a: 1\r\nb: 23\r')
  })

  test('writes a change at its offset after the extensions change', async () => {
    const { builder, root, view } = await create('---\na: 1\n---\n')
    insert(view, 4, '\r\nb: 2\r')
    builder.editor.ctx.update(codeBlockConfig.key, (config) => ({
      ...config,
      extensions: [],
    }))
    const cm = mount(root)
    expect(cm.state.doc.toString()).toBe('a: 1\r\nb: 2\r')
    edit(cm, 10, 10, '3')
    expect(view.state.doc.firstChild!.textContent).toBe('a: 1\r\nb: 23\r')
  })

  test('does not throw when CodeMirror breaks the lines in another way', async () => {
    const { root, view } = await create('---\na: 1\n---\n', {
      extensions: [EditorState.lineSeparator.of('\n')],
    })
    const cm = mount(root)
    expect(() => insert(view, 4, '\r---')).not.toThrow()
    expect(view.state.doc.firstChild!.textContent).toBe('a: 1\r---')
    expect(warning(root).textContent).toBe(FENCE)
    // CodeMirror has one line: it has the fence, so it is marked.
    expect(cm.state.doc.lines).toBe(1)
    expect(markedNumbers(cm)).toEqual(['1'])
  })

  test('marks the lines that a mounted editor gets', async () => {
    const { root, view } = await create('---\na: 1\n---\n')
    // The text changes before CodeMirror is mounted.
    insert(view, 4, '\n---')
    expect(warning(root).textContent).toBe(FENCE)
    const cm = mount(root)
    expect(markedLines(cm)).toEqual(['---'])
  })
})

describe('frontmatter warning in the text of the node', () => {
  const create = useEditors()

  test('shows and goes with the text, and marks the line', async () => {
    const { root, view } = await create('---\na: 1\n---\n\nBody\n', {
      codeMirror: false,
    })
    // The text box is the editor: only the status says the warning.
    const pre = block(root).querySelector('pre')!
    expect(pre.getAttribute('aria-describedby')).toBeNull()
    expect(warning(root).getAttribute('role')).toBe('status')
    expect(warning(root).textContent).toBe('')

    insert(view, 4, '\n---\nb: 2\n---')
    expect(warning(root).textContent).toBe(FENCE)
    expect(markedText(root)).toEqual(['---', '---'])
    // The text is not changed.
    expect(view.state.doc.firstChild!.textContent).toBe('a: 1\n---\nb: 2\n---')

    insert(view, 8, '-')
    expect(markedText(root)).toEqual(['---'])
    view.dispatch(view.state.tr.delete(1 + 14, 1 + 18))
    expect(view.state.doc.firstChild!.textContent).toBe('a: 1\n----\nb: 2')
    expect(warning(root).textContent).toBe('')
    expect(markedText(root)).toEqual([])
  })

  test('keeps the marks where they are in a composition', async () => {
    const { root, view } = await create('---\na\n---\n', { codeMirror: false })
    insert(view, 1, '\n---')
    expect(markedText(root)).toEqual(['---'])
    // A change in a composition moves the marks, and does not read them.
    const composing = vi.spyOn(view, 'composing', 'get').mockReturnValue(true)
    view.dispatch(
      view.state.tr.insertText('x', 1 + 5).setMeta('composition', 1)
    )
    expect(view.state.doc.firstChild!.textContent).toBe('a\n---x')
    expect(markedText(root)).toEqual(['---'])
    // The composition is done: the marks show the text again.
    composing.mockReturnValue(false)
    view.dispatch(view.state.tr.setMeta('test', true))
    expect(markedText(root)).toEqual([])
    expect(warning(root).textContent).toBe('')
  })

  test('reads the marks again at the last change of a composition', async () => {
    const { root, view } = await create('---\na\n---x\n---\n', {
      codeMirror: false,
    })
    expect(view.state.doc.firstChild!.textContent).toBe('a\n---x')
    expect(markedText(root)).toEqual([])
    // The flush after `compositionend` still has the meta, but the editor
    // does not compose any more.
    const dispatch = vi.spyOn(view, 'dispatch')
    view.dispatch(view.state.tr.delete(1 + 5, 1 + 6).setMeta('composition', 1))
    expect(view.state.doc.firstChild!.textContent).toBe('a\n---')
    expect(warning(root).textContent).toBe(FENCE)
    expect(markedText(root)).toEqual(['---'])
    // The marks dispatch nothing.
    expect(dispatch).toHaveBeenCalledTimes(1)
  })
})

describe('frontmatter warning', () => {
  const create = useEditors()

  test('has a message for each reason, in the order of the kinds', async () => {
    const { root, view } = await create('---\na\n---\n', { codeMirror: false })
    insert(view, 1, '\u0000')
    expect(warning(root).textContent).toBe(NUL)
    insert(view, 2, '\r')
    expect(warning(root).textContent).toBe(`${CR} ${NUL}`)
    insert(view, 0, '---\n')
    expect(warning(root).textContent).toBe(`${FENCE} ${CR} ${NUL}`)
  })

  test('takes the texts of the locale, also after setLocale', async () => {
    const { builder, root, view } = await create('---\na\n---\n')
    insert(view, 1, '\n---')
    expect(warning(root).textContent).toBe(FENCE)
    builder.setLocale({ 'frontmatter.issue.fence': 'This line is the end.' })
    expect(warning(root).textContent).toBe('This line is the end.')
  })

  test('shows in a read-only editor', async () => {
    // The parser keeps a CR at the end of the text.
    const { root, view } = await create('---\na: 1\r\r\n---\n\nBody\n', {
      readonly: true,
    })
    expect(view.state.doc.firstChild!.textContent).toBe('a: 1\r')
    expect(warning(root).textContent).toBe(CR)
    // A change by code.
    insert(view, 0, '---\n')
    expect(warning(root).textContent).toBe(`${FENCE} ${CR}`)
    const cm = mount(root)
    expect(markedLines(cm)).toEqual(['---'])
  })

  test('is for each editor', async () => {
    const one = await create('---\na\n---\n')
    const two = await create('---\na\n---\n')
    insert(one.view, 1, '\n---')
    expect(warning(one.root).textContent).toBe(FENCE)
    expect(warning(two.root).textContent).toBe('')
    expect(warning(one.root).id).not.toBe(warning(two.root).id)
  })
})

describe('frontmatter warning and the table', () => {
  const create = useEditors()
  const table = { frontmatter: { defaultView: 'properties' as const } }

  test('shows the source with the warning, and not the reason', async () => {
    const { root, view } = await create('---\na: 1\n---\n', table)
    expect(block(root).dataset.view).toBe('properties')

    // Two documents of YAML.
    insert(view, 4, '\n---\nb: 2')
    expect(block(root).dataset.view).toBe('source')
    expect(warning(root).textContent).toBe(FENCE)
    expect(reason(root).textContent).toBe('')
    expect(toggle(root).disabled).toBe(true)

    // The table shows again without the line.
    view.dispatch(view.state.tr.delete(1 + 4, 1 + 8))
    expect(view.state.doc.firstChild!.textContent).toBe('a: 1\nb: 2')
    expect(block(root).dataset.view).toBe('properties')
    expect(warning(root).textContent).toBe('')
    expect(toggle(root).disabled).toBe(false)
  })

  test('shows the source for a YAML that the table can read', async () => {
    const { root, view } = await create('---\na: 1\n---\n', table)
    // One document of YAML, with the marker of its start.
    insert(view, 0, '---\n')
    expect(block(root).dataset.view).toBe('source')
    expect(warning(root).textContent).toBe(FENCE)
    expect(reason(root).textContent).toBe('')

    // A CR at the end, and a U+0000.
    view.dispatch(view.state.tr.delete(1, 1 + 4))
    insert(view, 4, '\r')
    expect(block(root).dataset.view).toBe('source')
    expect(warning(root).textContent).toBe(CR)
    view.dispatch(view.state.tr.delete(1 + 4, 1 + 5))
    insert(view, 3, '\u0000')
    expect(warning(root).textContent).toBe(NUL)
    view.dispatch(view.state.tr.delete(1 + 3, 1 + 4))
    expect(block(root).dataset.view).toBe('properties')
  })

  test('shows the reason again when only the reason is left', async () => {
    const { root, view } = await create('---\na: [\n---\n', table)
    expect(reason(root).textContent).toBe('The YAML has an error.')
    insert(view, 4, '\n---')
    expect(warning(root).textContent).toBe(FENCE)
    expect(reason(root).textContent).toBe('')
    view.dispatch(view.state.tr.delete(1 + 4, 1 + 8))
    expect(warning(root).textContent).toBe('')
    expect(reason(root).textContent).toBe('The YAML has an error.')
  })

  test('keeps the source that the user chose', async () => {
    const { root, view } = await create('---\na: 1\n---\n', table)
    toggle(root).click()
    expect(block(root).dataset.view).toBe('source')
    insert(view, 4, '\n---')
    expect(toggle(root).disabled).toBe(true)
    expect(toggle(root).getAttribute('aria-pressed')).toBe('true')
    view.dispatch(view.state.tr.delete(1 + 4, 1 + 8))
    // The user chose the source: it stays.
    expect(block(root).dataset.view).toBe('source')
    expect(toggle(root).disabled).toBe(false)
    toggle(root).click()
    expect(block(root).dataset.view).toBe('properties')
  })
})
