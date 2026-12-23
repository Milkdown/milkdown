import {
  LanguageDescription,
  LanguageSupport,
  StreamLanguage,
} from '@codemirror/language'
import { EditorView as CodeMirror } from '@codemirror/view'
import { commandsCtx, editorViewCtx } from '@milkdown/kit/core'
import {
  insertFrontmatterCommand,
  setFrontmatterCommand,
} from '@milkdown/kit/plugin/frontmatter'
import { browser } from '@milkdown/kit/prose'
import { NodeSelection, TextSelection } from '@milkdown/kit/prose/state'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { FrontmatterFeatureConfig } from './index'

import { CrepeBuilder } from '../../core'
import { codeMirror } from '../code-mirror'
import { FrontmatterCodeView } from './code-view'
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

function show(target: Element) {
  for (const observer of observers) {
    if (!observer.targets.has(target)) continue
    observer.callback(
      [{ target, isIntersecting: true } as IntersectionObserverEntry],
      observer as unknown as IntersectionObserver
    )
  }
}

const markdown = '---\ntitle: Hello\n---\n\nBody\n'

interface Options {
  codeMirror?: boolean
  languages?: LanguageDescription[]
  readonly?: boolean
  frontmatter?: FrontmatterFeatureConfig
}

/// The editors of one suite. Each one is destroyed after its test. It
/// gives the function that creates an editor.
function useEditors() {
  const editors: CrepeBuilder[] = []

  afterEach(async () => {
    await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
    document.body.replaceChildren()
  })

  return async (defaultValue: string, options: Options = {}) => {
    const root = document.createElement('div')
    document.body.append(root)
    const builder = new CrepeBuilder({ root, defaultValue })
    if (options.codeMirror !== false)
      builder.addFeature(codeMirror, {
        languages: options.languages ?? [],
        theme: [],
      })
    // These tests are for the source view.
    builder.addFeature(frontmatter, {
      defaultView: 'source',
      ...options.frontmatter,
    })
    if (options.readonly) builder.setReadonly(true)
    editors.push(builder)
    await builder.create()
    const view = builder.editor.ctx.get(editorViewCtx)
    return { builder, view }
  }
}

const viewDOM = (root: Element) =>
  root.querySelector<HTMLElement>('.milkdown-frontmatter')

// Mount the editor of the view and give it back.
function mount(root: Element) {
  const dom = viewDOM(root)!.querySelector('.frontmatter-code')!
  show(dom)
  const editor = dom.querySelector<HTMLElement>('.cm-editor')
  if (!editor) throw new Error('no editor')
  return CodeMirror.findFromDOM(editor)!
}

// The text that a user types in CodeMirror. The view sends on only what
// happens while CodeMirror has the focus.
function typeIn(cm: CodeMirror, from: number, text: string) {
  vi.spyOn(cm, 'hasFocus', 'get').mockReturnValue(true)
  try {
    cm.dispatch({
      changes: { from, insert: text },
      selection: { anchor: from + text.length },
      userEvent: 'input.type',
    })
  } finally {
    vi.restoreAllMocks()
  }
}

const key = (key: string, keyCode: number, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', {
    key,
    keyCode,
    bubbles: true,
    cancelable: true,
    ...init,
  })

// A language that marks the text box with its name.
function language(name: string) {
  const support = new LanguageSupport(
    StreamLanguage.define({
      name,
      token: (stream) => {
        stream.skipToEnd()
        return null
      },
    })
  )
  return vi.fn(async () => support)
}

describe('frontmatter code editor', () => {
  const create = useEditors()

  test('is used only when the CodeMirror feature is on', async () => {
    const { view } = await create(markdown, { codeMirror: false })
    expect(viewDOM(view.dom)?.querySelector('.frontmatter-code')).toBeNull()
    expect(view.dom.querySelector('pre[data-type="frontmatter"]')).not.toBe(
      null
    )

    const { view: withCodeMirror } = await create(markdown)
    expect(
      viewDOM(withCodeMirror.dom)?.querySelector('.frontmatter-code')
    ).not.toBeNull()
    expect(
      withCodeMirror.dom.querySelector('pre[data-type="frontmatter"]')
    ).toBeNull()
  })

  test('shows a placeholder until the view is on the screen', async () => {
    const { view } = await create(markdown)
    const dom = viewDOM(view.dom)!
    expect(dom.querySelector('.cm-editor')).toBeNull()
    expect(
      dom.querySelector('.milkdown-frontmatter-placeholder')?.textContent
    ).toBe('title: Hello')
    const cm = mount(view.dom)
    expect(cm.state.doc.toString()).toBe('title: Hello')
    expect(dom.querySelector('.milkdown-frontmatter-placeholder')).toBeNull()
  })

  test('has a label, and a name for assistive technology', async () => {
    const { view } = await create(markdown)
    const dom = viewDOM(view.dom)!
    expect(dom.dataset.format).toBe('yaml')
    // Only the text box has the name, so it is not said two times.
    expect(dom.getAttribute('role')).toBeNull()
    expect(dom.getAttribute('aria-label')).toBeNull()
    const label = dom.querySelector('.frontmatter-header .frontmatter-label')!
    expect(label.getAttribute('aria-hidden')).toBe('true')
    expect(label.textContent).toBe('Frontmatter')
    // The usual format is not shown.
    expect(dom.querySelector<HTMLElement>('.frontmatter-format')?.hidden).toBe(
      true
    )
    const cm = mount(view.dom)
    expect(cm.contentDOM.getAttribute('aria-label')).toBe('Frontmatter')
  })

  test('shows a format that is not YAML', async () => {
    const { view } = await create('+++\na = 1\n+++\n', {
      frontmatter: { formats: ['yaml', 'toml'] },
    })
    const dom = viewDOM(view.dom)!
    expect(dom.dataset.format).toBe('toml')
    const format = dom.querySelector<HTMLElement>('.frontmatter-format')!
    expect(format.hidden).toBe(false)
    expect(format.textContent).toBe('toml')
    expect(mount(view.dom).contentDOM.getAttribute('aria-label')).toBe(
      'Frontmatter (toml)'
    )
  })

  test('takes the label of its config', async () => {
    const { view } = await create(markdown, {
      frontmatter: { label: 'Metadata' },
    })
    expect(viewDOM(view.dom)?.textContent).toContain('Metadata')
    expect(mount(view.dom).contentDOM.getAttribute('aria-label')).toBe(
      'Metadata'
    )
  })

  test('takes the label of the locale, also after setLocale', async () => {
    const { builder, view } = await create(markdown)
    builder.setLocale({ 'block.frontmatter': 'Document data' })
    const dom = viewDOM(view.dom)!
    expect(dom.querySelector('.frontmatter-label')?.textContent).toBe(
      'Document data'
    )
    expect(mount(view.dom).contentDOM.getAttribute('aria-label')).toBe(
      'Document data'
    )
  })

  test('highlights with the language of its format', async () => {
    const loadYaml = language('yaml')
    const loadToml = language('toml')
    const { builder, view } = await create(markdown, {
      languages: [
        LanguageDescription.of({
          name: 'YAML',
          alias: ['yml'],
          load: loadYaml,
        }),
        LanguageDescription.of({ name: 'TOML', load: loadToml }),
      ],
      frontmatter: { formats: ['yaml', 'toml'] },
    })
    const cm = mount(view.dom)
    await vi.waitFor(() => {
      expect(cm.contentDOM.dataset.language).toBe('yaml')
    })

    // Another format takes another language, and the label follows.
    builder.editor.ctx
      .get(commandsCtx)
      .call(setFrontmatterCommand.key, { value: 'a = 1', format: 'toml' })
    expect(
      viewDOM(view.dom)?.querySelector('.frontmatter-format')
    ).toHaveProperty('hidden', false)
    await vi.waitFor(() => {
      expect(cm.contentDOM.dataset.language).toBe('toml')
    })
    expect(cm.contentDOM.getAttribute('aria-label')).toBe('Frontmatter (toml)')
    expect(loadYaml).toHaveBeenCalledTimes(1)
    expect(loadToml).toHaveBeenCalledTimes(1)
  })

  test('has no highlighting without a language', async () => {
    const python = LanguageDescription.of({
      name: 'Python',
      load: () => Promise.reject(new Error('not loaded')),
    })
    const { view } = await create(markdown, { languages: [python] })
    const cm = mount(view.dom)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(cm.contentDOM.dataset.language).toBeUndefined()
  })

  test('shows a node selection with a class', async () => {
    const { view } = await create(markdown)
    mount(view.dom)
    view.dispatch(
      view.state.tr.setSelection(NodeSelection.create(view.state.doc, 0))
    )
    expect(viewDOM(view.dom)?.classList.contains('selected')).toBe(true)
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.atEnd(view.state.doc) as TextSelection
      )
    )
    expect(viewDOM(view.dom)?.classList.contains('selected')).toBe(false)
  })

  test('keeps the text in step both ways', async () => {
    const { builder, view } = await create(markdown)
    const cm = mount(view.dom)

    typeIn(cm, cm.state.doc.length, '\ntags: [a]')
    expect(builder.getMarkdown()).toBe(
      '---\ntitle: Hello\ntags: [a]\n---\n\nBody\n'
    )

    builder.editor.ctx
      .get(commandsCtx)
      .call(setFrontmatterCommand.key, { value: 'title: Bye' })
    expect(cm.state.doc.toString()).toBe('title: Bye')
  })

  test('does not take edits in a read-only editor', async () => {
    const { builder, view } = await create(markdown, { readonly: true })
    const cm = mount(view.dom)
    expect(cm.state.readOnly).toBe(true)
    typeIn(cm, 0, 'X')
    expect(builder.getMarkdown()).toBe(markdown)

    // Backspace in an empty editor does not remove it either.
    builder.editor.ctx
      .get(commandsCtx)
      .call(setFrontmatterCommand.key, { value: '' })
    cm.contentDOM.dispatchEvent(key('Backspace', 8))
    expect(view.state.doc.firstChild?.type.name).toBe('frontmatter')
  })

  test('removes an empty frontmatter with Backspace', async () => {
    const { builder, view } = await create('---\n---\n\nBody\n')
    const cm = mount(view.dom)
    const focus = vi.spyOn(view, 'focus')
    cm.contentDOM.dispatchEvent(key('Backspace', 8))
    expect(builder.getMarkdown()).toBe('Body\n')
    // The caret is at the start of the body, and the body has the focus.
    expect(view.state.selection.from).toBe(1)
    expect(focus).toHaveBeenCalled()
  })

  test('keeps a frontmatter with text on Backspace', async () => {
    const { builder, view } = await create(markdown)
    const cm = mount(view.dom)
    cm.contentDOM.dispatchEvent(key('Backspace', 8))
    expect(builder.getMarkdown()).toBe(markdown)
  })

  test('gives the fence back with Backspace right after the input rule', async () => {
    const { builder, view } = await create('')
    for (const char of '---') {
      const { from, to } = view.state.selection
      const handled = view.someProp('handleTextInput', (f) =>
        f(view, from, to, char, () => view.state.tr.insertText(char, from, to))
      )
      if (!handled) view.dispatch(view.state.tr.insertText(char, from, to))
    }
    expect(view.state.doc.firstChild?.type.name).toBe('frontmatter')
    const cm = mount(view.dom)
    cm.contentDOM.dispatchEvent(key('Backspace', 8))
    expect(view.state.doc.firstChild?.type.name).toBe('paragraph')
    expect(view.state.doc.firstChild?.textContent).toBe('---')
    expect(builder.getMarkdown()).not.toContain('---\n---')
  })

  test('moves into the frontmatter with the arrow keys', async () => {
    const { view } = await create(markdown)
    mount(view.dom)
    vi.spyOn(view, 'endOfTextblock').mockReturnValue(true)
    const start = view.state.doc.firstChild!.nodeSize + 1
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, start))
    )
    view.dom.dispatchEvent(key('ArrowUp', 38))
    // The caret is at the end of the text of the frontmatter.
    const end = view.state.doc.firstChild!.nodeSize - 1
    expect(view.state.selection.from).toBe(end)
  })

  test('leaves the frontmatter downward at its last line', async () => {
    const { view } = await create(markdown)
    const cm = mount(view.dom)
    cm.dispatch({ selection: { anchor: cm.state.doc.length } })
    cm.contentDOM.dispatchEvent(key('ArrowDown', 40))
    const start = view.state.doc.firstChild!.nodeSize + 1
    expect(view.state.selection.from).toBe(start)
  })

  test('puts the caret at the end of the frontmatter on Backspace in the body', async () => {
    const { view } = await create(markdown)
    mount(view.dom)
    const setSelection = vi.spyOn(FrontmatterCodeView.prototype, 'setSelection')
    const start = view.state.doc.firstChild!.nodeSize + 1
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, start))
    )
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)
    view.dom.dispatchEvent(key('Backspace', 8))
    const end = view.state.doc.firstChild!.nodeSize - 1
    expect(view.state.selection.from).toBe(end)
    expect(view.state.doc.child(1).textContent).toBe('Body')
    // The view gives the caret to CodeMirror, at the end of its text.
    expect(setSelection).toHaveBeenLastCalledWith(12, 12)
  })

  test('gives the focus back to the editor when an undo from CodeMirror removes the frontmatter', async () => {
    const { builder, view } = await create('Body\n')
    const commands = builder.editor.ctx.get(commandsCtx)
    expect(commands.call(insertFrontmatterCommand.key)).toBe(true)
    const cm = mount(view.dom)
    cm.focus()
    expect(document.activeElement).toBe(cm.contentDOM)
    const mod = browser.mac ? { metaKey: true } : { ctrlKey: true }
    cm.contentDOM.dispatchEvent(key('z', 90, mod))
    expect(builder.getMarkdown()).toBe('Body\n')
    expect(document.activeElement).toBe(view.dom)
    expect(view.state.selection.from).toBe(1)
  })

  test('gives the focus to CodeMirror again when the view is made again', async () => {
    const { builder, view } = await create(markdown)
    const cm = mount(view.dom)
    cm.focus()
    // CodeMirror sends its selection to the editor while it has the focus.
    vi.spyOn(cm, 'hasFocus', 'get').mockReturnValue(true)
    cm.dispatch({ selection: { anchor: 3 } })
    vi.restoreAllMocks()
    expect(view.state.selection.from).toBe(4)
    builder.setLocale({ 'block.frontmatter': 'Document data' })
    const next = CodeMirror.findFromDOM(
      viewDOM(view.dom)!.querySelector<HTMLElement>('.cm-editor')!
    )!
    expect(next).not.toBe(cm)
    expect(document.activeElement).toBe(next.contentDOM)
    expect(next.state.selection.main.head).toBe(3)
  })
})
