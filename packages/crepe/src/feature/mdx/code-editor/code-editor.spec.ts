import type { Extension } from '@codemirror/state'

import {
  LanguageDescription,
  LanguageSupport,
  StreamLanguage,
} from '@codemirror/language'
import { EditorView as CodeMirror } from '@codemirror/view'
import { editorViewCtx } from '@milkdown/kit/core'
import { mdxInvalidConfig } from '@milkdown/kit/plugin/mdx'
import { TextSelection } from '@milkdown/kit/prose/state'
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest'

import type { MdxFeatureConfig } from '../index'

import { CrepeBuilder } from '../../../core'
import { codeMirror, setCodeMirrorTheme } from '../../code-mirror'
import { mdx } from '../index'
import { MdxCodeView } from './view'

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

function setVisible(target: Element, isIntersecting: boolean) {
  for (const observer of observers) {
    if (!observer.targets.has(target)) continue
    observer.callback(
      [{ target, isIntersecting } as IntersectionObserverEntry],
      observer as unknown as IntersectionObserver
    )
  }
}

const show = (target: Element) => setVisible(target, true)
const hide = (target: Element) => setVisible(target, false)

const markdown = [
  "import { Chart } from './chart'",
  '',
  '# Title',
  '',
  '{props.footer}',
  '',
  'a { b',
  '',
].join('\n')

interface Options {
  codeMirror?: boolean
  languages?: LanguageDescription[]
  theme?: Extension
  readonly?: boolean
  mdx?: MdxFeatureConfig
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
        theme: options.theme ?? [],
      })
    builder.addFeature(mdx, options.mdx)
    if (options.readonly) builder.setReadonly(true)
    editors.push(builder)
    await builder.create()
    const view = builder.editor.ctx.get(editorViewCtx)
    return { builder, view }
  }
}

const viewDOM = (root: Element, type: string) =>
  root.querySelector<HTMLElement>(`.milkdown-mdx-code[data-type="${type}"]`)

// Mount the editor of a view and give it back.
function mount(root: Element, type: string) {
  const dom = viewDOM(root, type)!
  show(dom)
  const editor = dom.querySelector<HTMLElement>('.cm-editor')
  if (!editor) throw new Error(`no editor in ${type}`)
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

function posOf(builder: CrepeBuilder, type: string) {
  const { doc } = builder.editor.ctx.get(editorViewCtx).state
  let found = -1
  doc.descendants((node, pos) => {
    if (found < 0 && node.type.name === type) found = pos
    return found < 0
  })
  return found
}

describe('mdx code editor', () => {
  const create = useEditors()

  test('is used only when the CodeMirror feature is on', async () => {
    const { view } = await create(markdown, { codeMirror: false })
    expect(view.dom.querySelector('.milkdown-mdx-code')).toBeNull()
    expect(view.dom.querySelector('pre[data-type="mdx-esm"]')).not.toBeNull()
    expect(
      view.dom.querySelector('pre[data-type="mdx-flow-expression"]')
    ).not.toBeNull()
    expect(
      view.dom.querySelector('pre[data-type="mdx-invalid"]')
    ).not.toBeNull()

    const { view: withCodeMirror } = await create(markdown)
    for (const type of ['mdx-esm', 'mdx-flow-expression', 'mdx-invalid'])
      expect(viewDOM(withCodeMirror.dom, type)).not.toBeNull()
  })

  test('upgrades invalid MDX while typing only without CodeMirror', async () => {
    const plain = await create(markdown, { codeMirror: false })
    expect(
      plain.builder.editor.ctx.get(mdxInvalidConfig.key).upgradeWhileTyping
    ).toBe(true)

    const withCodeMirror = await create(markdown)
    expect(
      withCodeMirror.builder.editor.ctx.get(mdxInvalidConfig.key)
        .upgradeWhileTyping
    ).toBe(false)
  })

  test('writes back the document unchanged', async () => {
    const { builder, view } = await create(markdown)
    for (const type of ['mdx-esm', 'mdx-flow-expression', 'mdx-invalid'])
      mount(view.dom, type)
    expect(builder.getMarkdown()).toBe(markdown)
  })

  test('works in a list item, a blockquote and a component', async () => {
    const nested = '* {a}\n\n> {b}\n\n<A>\n  {c}\n</A>\n'
    const { builder, view } = await create(nested, {
      mdx: { components: { A: { content: 'block' } } },
    })
    const doms = view.dom.querySelectorAll<HTMLElement>(
      '.milkdown-mdx-code[data-type="mdx-flow-expression"]'
    )
    expect(doms).toHaveLength(3)
    doms.forEach((dom) => show(dom))
    expect(
      [...doms].map((dom) =>
        CodeMirror.findFromDOM(
          dom.querySelector('.cm-editor')!
        )!.state.doc.toString()
      )
    ).toEqual(['a', 'b', 'c'])
    expect(builder.getMarkdown()).toBe(nested)
  })

  test('shows a placeholder until the view is on the screen', async () => {
    const { view } = await create(markdown)
    const dom = viewDOM(view.dom, 'mdx-esm')!
    expect(dom.querySelector('.cm-editor')).toBeNull()
    expect(
      dom.querySelector('.milkdown-mdx-code-placeholder')?.textContent
    ).toBe("import { Chart } from './chart'")
    mount(view.dom, 'mdx-esm')
    expect(dom.querySelector('.milkdown-mdx-code-placeholder')).toBeNull()
  })

  test.each([
    ['mdx-esm', 'mdx_esm', "import { Chart } from './chart'"],
    ['mdx-flow-expression', 'mdx_flow_expression', 'props.footer'],
    ['mdx-invalid', 'mdx_invalid', 'a { b'],
  ])('keeps the text of %s in step', async (type, name, text) => {
    const { builder, view } = await create(markdown)
    const cm = mount(view.dom, type)
    expect(cm.state.doc.toString()).toBe(text)

    // From ProseMirror to CodeMirror.
    const pos = posOf(builder, name)
    view.dispatch(view.state.tr.insertText('X', pos + 1))
    expect(cm.state.doc.toString()).toBe(`X${text}`)

    // From CodeMirror to ProseMirror.
    typeIn(cm, cm.state.doc.length, 'Y')
    expect(view.state.doc.nodeAt(pos)?.textContent).toBe(`X${text}Y`)
    expect(view.state.selection.from).toBe(pos + 1 + text.length + 2)
  })

  test('keeps the braces of an expression out of the document', async () => {
    const { builder, view } = await create('{a}\n')
    const dom = viewDOM(view.dom, 'mdx-flow-expression')!
    const cm = mount(view.dom, 'mdx-flow-expression')
    const braces = dom.querySelectorAll('.mdx-code-brace')
    expect([...braces].map((brace) => brace.textContent)).toEqual(['{', '}'])
    expect(cm.state.doc.toString()).toBe('a')

    typeIn(cm, 1, ' + b')
    expect(view.state.doc.child(0).textContent).toBe('a + b')
    expect(builder.getMarkdown()).toBe('{a + b}\n')
  })

  test('shows the message of invalid MDX as text', async () => {
    const { builder, view } = await create('a { b\n')
    const message = viewDOM(view.dom, 'mdx-invalid')!.querySelector(
      '.mdx-code-message'
    ) as HTMLElement
    expect(message.textContent).not.toBe('')
    expect(message.hidden).toBe(false)

    const pos = posOf(builder, 'mdx_invalid')
    const html = '<img src=x onerror=alert(1)>'
    view.dispatch(view.state.tr.setNodeAttribute(pos, 'message', html))
    expect(message.textContent).toBe(html)
    expect(message.querySelector('img')).toBeNull()

    view.dispatch(view.state.tr.setNodeAttribute(pos, 'message', ''))
    expect(message.hidden).toBe(true)
  })

  test('takes its texts from the config', async () => {
    const { view } = await create(markdown, {
      mdx: {
        codeEditor: { esmLabel: 'Module', expressionLabel: 'Ausdruck' },
      },
    })
    const esm = viewDOM(view.dom, 'mdx-esm')!
    expect(esm.querySelector('.mdx-code-label')?.textContent).toBe('Module')
    expect(esm.getAttribute('aria-label')).toBe('Module')
    expect(
      viewDOM(view.dom, 'mdx-flow-expression')!.getAttribute('aria-label')
    ).toBe('Ausdruck')
    expect(viewDOM(view.dom, 'mdx-invalid')!.getAttribute('aria-label')).toBe(
      'Invalid MDX'
    )
  })

  test('names the text box of CodeMirror, after it is made again too', async () => {
    vi.useFakeTimers()
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const { view } = await create(markdown, {
      mdx: { codeEditor: { expressionLabel: 'Ausdruck' } },
    })
    const dom = viewDOM(view.dom, 'mdx-flow-expression')!
    expect(dom.getAttribute('role')).toBe('group')

    let cm = mount(view.dom, 'mdx-flow-expression')
    expect(cm.contentDOM.getAttribute('aria-label')).toBe('Ausdruck')

    hide(dom)
    vi.advanceTimersByTime(MdxCodeView.TEARDOWN_DELAY)
    expect(dom.querySelector('.cm-editor')).toBeNull()
    cm = mount(view.dom, 'mdx-flow-expression')
    expect(cm.contentDOM.getAttribute('aria-label')).toBe('Ausdruck')
  })

  test('does not take edits in a read-only editor', async () => {
    const { builder, view } = await create(markdown, { readonly: true })
    const cm = mount(view.dom, 'mdx-esm')
    expect(cm.state.readOnly).toBe(true)
    typeIn(cm, 0, 'X')
    expect(cm.state.doc.toString()).toBe("import { Chart } from './chart'")
    expect(builder.getMarkdown()).toBe(markdown)
  })

  test('follows the theme of the code blocks', async () => {
    const light = CodeMirror.theme({}, { dark: false })
    const dark = CodeMirror.theme({}, { dark: true })
    const { builder, view } = await create(markdown, { theme: light })
    const cm = mount(view.dom, 'mdx-esm')
    expect(cm.state.facet(CodeMirror.darkTheme)).toBe(false)

    builder.editor.action(setCodeMirrorTheme(dark))
    expect(cm.state.facet(CodeMirror.darkTheme)).toBe(true)
  })

  test('highlights with a language that it finds', async () => {
    const support = new LanguageSupport(
      StreamLanguage.define({
        name: 'jsx',
        token: (stream) => {
          stream.skipToEnd()
          return null
        },
      })
    )
    const load = vi.fn(async () => support)
    const jsx = LanguageDescription.of({ name: 'JSX', load })
    const { view } = await create(markdown, { languages: [jsx] })
    const esm = mount(view.dom, 'mdx-esm')
    const expression = mount(view.dom, 'mdx-flow-expression')
    const invalid = mount(view.dom, 'mdx-invalid')
    await vi.waitFor(() => {
      expect(esm.contentDOM.dataset.language).toBe('jsx')
      expect(expression.contentDOM.dataset.language).toBe('jsx')
    })
    // It is loaded once for the editor.
    expect(load).toHaveBeenCalledTimes(1)
    expect(invalid.contentDOM.dataset.language).toBeUndefined()
  })

  test('has no highlighting without a language', async () => {
    const other = LanguageDescription.of({
      name: 'Python',
      load: () => Promise.reject(new Error('not loaded')),
    })
    const { view } = await create(markdown, { languages: [other] })
    const cm = mount(view.dom, 'mdx-esm')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(cm.contentDOM.dataset.language).toBeUndefined()
    expect(cm.state.doc.toString()).toBe("import { Chart } from './chart'")
  })

  test('keeps an emptied block editable, and writes nothing for it', async () => {
    const { builder, view } = await create(markdown)
    const cm = mount(view.dom, 'mdx-esm')
    const pos = posOf(builder, 'mdx_esm')
    const size = view.state.doc.nodeAt(pos)!.content.size
    view.dispatch(view.state.tr.delete(pos + 1, pos + 1 + size))
    expect(cm.state.doc.toString()).toBe('')
    expect(builder.getMarkdown()).toBe(markdown.split('\n').slice(2).join('\n'))

    // The editor is still there, and takes text again.
    expect(viewDOM(view.dom, 'mdx-esm')!.querySelector('.cm-editor')).toBe(
      cm.dom
    )
    typeIn(cm, 0, 'export const a = 1')
    expect(builder.getMarkdown()).toBe(
      `export const a = 1\n\n${markdown.split('\n').slice(2).join('\n')}`
    )
  })

  test('removes an empty block with Backspace', async () => {
    const { builder, view } = await create('Before\n\nimport a from "a"\n')
    const cm = mount(view.dom, 'mdx-esm')
    const pos = posOf(builder, 'mdx_esm')
    const size = view.state.doc.nodeAt(pos)!.content.size
    view.dispatch(view.state.tr.delete(pos + 1, pos + 1 + size))

    const backspace = new KeyboardEvent('keydown', {
      key: 'Backspace',
      keyCode: 8,
      bubbles: true,
      cancelable: true,
    })
    cm.contentDOM.dispatchEvent(backspace)
    // The last paragraph is the trailing one of the editor.
    expect(view.state.doc.toString()).toBe(
      'doc(paragraph("Before"), paragraph)'
    )
    expect(view.state.selection.from).toBe(7)
  })

  const backspace = () =>
    new KeyboardEvent('keydown', {
      key: 'Backspace',
      keyCode: 8,
      bubbles: true,
      cancelable: true,
    })

  test('removes an empty block in a component', async () => {
    const { builder, view } = await create('Before\n\n<A>\n  {a}\n</A>\n', {
      mdx: { components: { A: { content: 'block' } } },
    })
    const cm = mount(view.dom, 'mdx-flow-expression')
    const pos = posOf(builder, 'mdx_flow_expression')
    view.dispatch(view.state.tr.delete(pos + 1, pos + 2))

    cm.contentDOM.dispatchEvent(backspace())
    expect(view.state.doc.child(1).toString()).toBe('mdx_jsx_flow')
    // The caret is at the end of the text before.
    expect(view.state.selection.from).toBe(7)
  })

  test('puts the caret in the paragraph that takes the place of an empty block', async () => {
    const { builder, view } = await create('Before\n\n> {a}\n')
    const cm = mount(view.dom, 'mdx-flow-expression')
    const pos = posOf(builder, 'mdx_flow_expression')
    view.dispatch(view.state.tr.delete(pos + 1, pos + 2))

    cm.contentDOM.dispatchEvent(backspace())
    expect(view.state.doc.child(1).toString()).toBe('blockquote(paragraph)')
    const { $head } = view.state.selection
    expect($head.node(1).type.name).toBe('blockquote')
    expect($head.parent.type.name).toBe('paragraph')
  })

  test('puts the caret in the code before an empty block that is removed', async () => {
    const { builder, view } = await create('import a from "a"\n\n{a}\n')
    const cm = mount(view.dom, 'mdx-flow-expression')
    const pos = posOf(builder, 'mdx_flow_expression')
    view.dispatch(view.state.tr.delete(pos + 1, pos + 2))

    cm.contentDOM.dispatchEvent(backspace())
    expect(view.state.doc.childCount).toBe(2)
    const { $head } = view.state.selection
    expect($head.parent.type.name).toBe('mdx_esm')
    expect($head.parentOffset).toBe($head.parent.content.size)
  })

  test('leaves downward with Mod-Enter', async () => {
    const { builder, view } = await create('{a}\n')
    const cm = mount(view.dom, 'mdx-flow-expression')
    const pos = posOf(builder, 'mdx_flow_expression')
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 2))
    )
    cm.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        keyCode: 13,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      })
    )
    const { doc, selection } = view.state
    // A new paragraph, before the trailing one of the editor.
    expect(doc.toString()).toBe(
      'doc(mdx_flow_expression("a"), paragraph, paragraph)'
    )
    expect(selection.from).toBe(doc.child(0).nodeSize + 1)
  })

  test('changes nothing with the keys in a read-only editor', async () => {
    const { builder, view } = await create('{a}\n')
    const cm = mount(view.dom, 'mdx-flow-expression')
    typeIn(cm, 1, 'b')
    expect(builder.getMarkdown()).toBe('{ab}\n')

    // The editor of the code is open when the host makes it read-only.
    builder.setReadonly(true)
    const doc = view.state.doc
    const press = (key: string, keyCode: number, shiftKey = false) =>
      cm.contentDOM.dispatchEvent(
        new KeyboardEvent('keydown', {
          key,
          keyCode,
          shiftKey,
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        })
      )
    press('z', 90)
    expect(view.state.doc.eq(doc)).toBe(true)
    press('Enter', 13)
    expect(view.state.doc.eq(doc)).toBe(true)

    builder.setReadonly(false)
    press('z', 90)
    expect(builder.getMarkdown()).toBe('{a}\n')

    // There is a step to do again now.
    builder.setReadonly(true)
    press('z', 90, true)
    press('y', 89)
    expect(builder.getMarkdown()).toBe('{a}\n')
  })

  test('undoes in the history of the editor', async () => {
    const { builder, view } = await create('{a}\n')
    const cm = mount(view.dom, 'mdx-flow-expression')
    typeIn(cm, 1, 'b')
    expect(builder.getMarkdown()).toBe('{ab}\n')

    cm.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'z',
        keyCode: 90,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      })
    )
    expect(builder.getMarkdown()).toBe('{a}\n')
    expect(cm.state.doc.toString()).toBe('a')
  })
})
