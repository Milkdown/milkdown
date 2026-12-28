import type { Extension } from '@codemirror/state'

import {
  language,
  LanguageDescription,
  LanguageSupport,
  StreamLanguage,
} from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  editorHistoryCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { NodeSelection, TextSelection } from '@milkdown/prose/state'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest'
import { nextTick } from 'vue'

import {
  type CodeBlockConfig,
  codeBlockComponent,
  codeBlockConfig,
  CodeMirrorBlock,
  CodeMirrorNodeView,
} from '..'
import { LanguageLoader } from '../view/loader'

// A manual intersection observer. CodeMirror creates observers of its own,
// so each stub keeps its own callback and targets.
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

// The code block view keeps one observer for the module, so keep the stub
// for the whole file.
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

const isObserved = (target: Element) =>
  Array.from(observers).some((observer) => observer.targets.has(target))

// CodeMirror rejects a value that is not an extension.
const invalidExtension = {} as Extension

const editors: Editor[] = []
const reportError = vi.fn<(error: unknown) => void>()

beforeEach(() => {
  vi.stubGlobal('reportError', reportError)
})

afterEach(async () => {
  for (const editor of editors.splice(0)) await editor.destroy()
  reportError.mockReset()
  vi.unstubAllGlobals()
  vi.stubGlobal('IntersectionObserver', StubIntersectionObserver)
  vi.useRealTimers()
})

async function createEditor(
  config: Partial<CodeBlockConfig>,
  markdown = '```js\nconst a = 1\n```\n'
) {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, markdown)
      ctx.update(codeBlockConfig.key, (prev) => ({ ...prev, ...config }))
    })
    .use(commonmark)
    .use(codeBlockComponent)
  await editor.create()
  editors.push(editor)
  const view = editor.ctx.get(editorViewCtx)
  const dom = view.dom.querySelector<HTMLElement>('.milkdown-code-block')!
  return { editor, view, dom }
}

const placeholderOf = (dom: HTMLElement) =>
  dom.querySelector('.milkdown-code-block-placeholder')

describe('CodeMirrorBlock initialization failure', () => {
  it('keeps a single placeholder and reports the error', async () => {
    const { dom } = await createEditor({ extensions: [invalidExtension] })

    expect(() => setVisible(dom, true)).not.toThrow()

    expect(reportError).toHaveBeenCalledTimes(1)
    expect(dom.children).toHaveLength(1)
    expect(placeholderOf(dom)?.textContent).toBe('const a = 1')
    expect(dom.querySelector('.cm-editor')).toBeNull()
  })

  it('destroys the editor cleanly', async () => {
    const { editor, dom } = await createEditor({
      extensions: [invalidExtension],
    })
    setVisible(dom, true)

    editors.splice(editors.indexOf(editor), 1)
    await expect(editor.destroy()).resolves.toBe(editor)
    expect(isObserved(dom)).toBe(false)
  })

  it('does not schedule a teardown when the block leaves the viewport', async () => {
    vi.useFakeTimers()
    const { dom } = await createEditor({ extensions: [invalidExtension] })
    setVisible(dom, true)

    setVisible(dom, false)

    expect(() =>
      vi.advanceTimersByTime(CodeMirrorBlock.TEARDOWN_DELAY)
    ).not.toThrow()
    expect(placeholderOf(dom)).not.toBeNull()
  })

  it('does not retry with the same extensions', async () => {
    const { view, dom } = await createEditor({
      extensions: [invalidExtension],
    })
    setVisible(dom, true)
    setVisible(dom, false)

    setVisible(dom, true)
    view.dispatch(
      view.state.tr.setSelection(NodeSelection.create(view.state.doc, 0))
    )

    expect(reportError).toHaveBeenCalledTimes(1)
    expect(placeholderOf(dom)).not.toBeNull()
  })

  it('retries after the extensions change', async () => {
    const { editor, dom } = await createEditor({
      extensions: [invalidExtension],
    })
    setVisible(dom, true)
    setVisible(dom, false)

    editor.ctx.update(codeBlockConfig.key, (config) => ({
      ...config,
      extensions: [],
    }))
    setVisible(dom, true)

    expect(dom.querySelector('.cm-editor')).not.toBeNull()
    expect(placeholderOf(dom)).toBeNull()
  })

  it('does not throw when the failed block is selected', async () => {
    const { view, dom } = await createEditor({
      extensions: [invalidExtension],
    })

    expect(() =>
      view.dispatch(
        view.state.tr.setSelection(NodeSelection.create(view.state.doc, 0))
      )
    ).not.toThrow()

    expect(reportError).toHaveBeenCalledTimes(1)
    await nextTick()
    expect(dom.classList.contains('selected')).toBe(true)
    expect(placeholderOf(dom)).not.toBeNull()
  })

  it('does not throw when the caret moves into the failed block', async () => {
    const { view, dom } = await createEditor(
      { extensions: [invalidExtension] },
      'text\n\n```js\nconst a = 1\n```\n'
    )
    view.focus()
    const blockPos = view.state.doc.firstChild!.nodeSize

    expect(() =>
      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.create(view.state.doc, blockPos + 1)
        )
      )
    ).not.toThrow()

    // ProseMirror asked the block for the selection, which tried to
    // initialize it.
    expect(reportError).toHaveBeenCalledTimes(1)
    expect(placeholderOf(dom)).not.toBeNull()
  })
})

describe('CodeMirrorBlock mount failure', () => {
  it('restores the placeholder when mounting the UI throws', async () => {
    const { editor, dom } = await createEditor({})
    const error = new Error('insert failed')
    // Vue inserts the UI with `insertBefore`. A DOM error there is not a
    // component error, so it escapes `mount`.
    dom.insertBefore = () => {
      throw error
    }

    expect(() => setVisible(dom, true)).not.toThrow()
    Reflect.deleteProperty(dom, 'insertBefore')

    expect(reportError).toHaveBeenCalledWith(error)
    expect(dom.children).toHaveLength(1)
    expect(placeholderOf(dom)?.textContent).toBe('const a = 1')

    editors.splice(editors.indexOf(editor), 1)
    await expect(editor.destroy()).resolves.toBe(editor)
  })
})

describe('CodeMirrorBlock component errors', () => {
  it('still initializes when renderPreview throws', async () => {
    const error = new Error('preview failed')
    const { editor, dom } = await createEditor({
      renderPreview: () => {
        throw error
      },
    })

    expect(() => setVisible(dom, true)).not.toThrow()

    expect(reportError).toHaveBeenCalledWith(error)
    expect(dom.querySelector('.cm-editor')).not.toBeNull()
    expect(placeholderOf(dom)).toBeNull()

    editors.splice(editors.indexOf(editor), 1)
    await expect(editor.destroy()).resolves.toBe(editor)
  })
})

describe('CodeMirrorBlock teardown', () => {
  const renderPreview = () => '<p>preview</p>'
  const hostOf = (dom: HTMLElement) =>
    dom.querySelector<HTMLElement>('.codemirror-host')

  async function tearDown(dom: HTMLElement) {
    setVisible(dom, false)
    vi.advanceTimersByTime(CodeMirrorBlock.TEARDOWN_DELAY)
    await nextTick()
  }

  async function remount(dom: HTMLElement) {
    setVisible(dom, true)
    await nextTick()
  }

  it('keeps the preview only mode after a teardown', async () => {
    vi.useFakeTimers()
    const { dom } = await createEditor({ renderPreview })
    await remount(dom)
    expect(hostOf(dom)?.classList.contains('hidden')).toBe(false)

    dom.querySelector<HTMLElement>('.preview-toggle-button')!.click()
    await nextTick()
    expect(hostOf(dom)?.classList.contains('hidden')).toBe(true)

    await tearDown(dom)
    expect(placeholderOf(dom)).not.toBeNull()

    await remount(dom)
    expect(hostOf(dom)?.classList.contains('hidden')).toBe(true)
  })

  it('keeps the code visible after a teardown when it was shown', async () => {
    vi.useFakeTimers()
    const { dom } = await createEditor({
      renderPreview,
      previewOnlyByDefault: true,
    })
    await remount(dom)
    expect(hostOf(dom)?.classList.contains('hidden')).toBe(true)

    dom.querySelector<HTMLElement>('.preview-toggle-button')!.click()
    await nextTick()

    await tearDown(dom)
    await remount(dom)
    expect(hostOf(dom)?.classList.contains('hidden')).toBe(false)
  })

  it('keeps the height of the block while it is torn down', async () => {
    vi.useFakeTimers()
    const { dom } = await createEditor({ renderPreview })
    await remount(dom)
    dom.getBoundingClientRect = () => ({ height: 120 }) as DOMRect

    await tearDown(dom)
    expect(placeholderOf(dom)).not.toBeNull()
    expect(dom.style.minHeight).toBe('120px')
    expect(dom.style.boxSizing).toBe('border-box')

    await remount(dom)
    expect(placeholderOf(dom)).toBeNull()
    expect(dom.style.minHeight).toBe('')
    expect(dom.style.boxSizing).toBe('')
  })

  it('drops the kept height when the content changes while torn down', async () => {
    vi.useFakeTimers()
    const { view, dom } = await createEditor({ renderPreview })
    await remount(dom)
    dom.getBoundingClientRect = () => ({ height: 120 }) as DOMRect
    await tearDown(dom)

    view.dispatch(view.state.tr.insertText('// ', 1))

    expect(placeholderOf(dom)?.textContent).toBe('// const a = 1')
    expect(dom.style.minHeight).toBe('')
  })
})

describe('CodeMirrorBlock async preview', () => {
  it('does not let an old preview replace a newer one', async () => {
    const applies = new Map<string, (value: string) => void>()
    const { view, dom } = await createEditor({
      renderPreview: (_language, content, applyPreview) => {
        applies.set(content, applyPreview)
      },
    })
    setVisible(dom, true)
    await nextTick()

    view.dispatch(view.state.tr.insertText('// ', 1))
    await nextTick()

    applies.get('// const a = 1')!('<p>new</p>')
    applies.get('const a = 1')!('<p>old</p>')
    await nextTick()

    expect(dom.querySelector('.preview')?.innerHTML).toBe('<p>new</p>')
  })
})

describe('CodeMirrorNodeView subclass', () => {
  const afterInitError = new Error('afterInit failed')

  class TestView extends CodeMirrorNodeView {
    protected readonly placeholderClass = 'code:block'
    failAfterInit = false

    constructor(...args: ConstructorParameters<typeof CodeMirrorNodeView>) {
      super(...args)
      this.start()
    }

    protected mount() {
      this.dom.appendChild(this.cm.dom)
    }

    protected unmount() {
      this.cm.dom.remove()
    }

    protected override afterInit() {
      if (this.failAfterInit) throw afterInitError
    }
  }

  async function createView() {
    const { editor, view } = await createEditor({})
    const nodeView = new TestView(
      view.state.doc.child(0),
      view,
      () => 0,
      [],
      () => editor.ctx.get(editorHistoryCtx)
    )
    document.body.appendChild(nodeView.dom)
    onTestFinished(() => {
      nodeView.destroy()
      nodeView.dom.remove()
    })
    return { view, nodeView }
  }

  it('finds a placeholder whose class is not a plain selector', async () => {
    const { view, nodeView } = await createView()
    const node = view.state.schema.nodes.code_block!.create(
      null,
      view.state.schema.text('const b = 2')
    )

    expect(nodeView.update(node)).toBe(true)
    expect(nodeView.dom.textContent).toBe('const b = 2')

    setVisible(nodeView.dom, true)
    expect(reportError).not.toHaveBeenCalled()
    expect(nodeView.dom.querySelector('pre')).toBeNull()
    expect(nodeView.cm.state.doc.toString()).toBe('const b = 2')
  })

  it('reports an error of afterInit and stays initialized', async () => {
    const { nodeView } = await createView()
    nodeView.failAfterInit = true

    expect(() => setVisible(nodeView.dom, true)).not.toThrow()

    expect(reportError).toHaveBeenCalledWith(afterInitError)
    expect(nodeView.dom.querySelector('.cm-editor')).not.toBeNull()
    expect(nodeView.dom.querySelector('pre')).toBeNull()
  })
})

describe('LanguageLoader', () => {
  it('ignores inherited Object.prototype property names', async () => {
    const { LanguageLoader } = await import('../view/loader')
    const loader = new LanguageLoader([])

    await expect(loader.load('__proto__')).resolves.toBeUndefined()
    await expect(loader.load('constructor')).resolves.toBeUndefined()
    await expect(loader.load('toString')).resolves.toBeUndefined()
  })
})

describe('CodeMirrorBlock language', () => {
  async function createBlock() {
    const { editor, view } = await createEditor(
      {},
      '```js title="a.js"\nconst a = 1\n```\n'
    )
    const config = editor.ctx.get(codeBlockConfig.key)
    const block = new CodeMirrorBlock(
      view.state.doc.child(0),
      view,
      () => 0,
      new LanguageLoader(config.languages),
      config,
      () => editor.ctx.get(editorHistoryCtx)
    )
    onTestFinished(() => block.destroy())
    return { view, block }
  }

  it('keeps the meta when the language changes', async () => {
    const { view, block } = await createBlock()
    block.setLanguage('ts')
    expect(view.state.doc.child(0).attrs).toMatchObject({
      language: 'ts',
      meta: 'title="a.js"',
    })
  })

  it('clears the meta with the language', async () => {
    const { view, block } = await createBlock()
    block.setLanguage('')
    expect(view.state.doc.child(0).attrs).toMatchObject({
      language: '',
      meta: null,
    })
  })
})

describe('CodeMirrorBlock language support', () => {
  const plain = (name: string) =>
    new LanguageSupport(
      StreamLanguage.define({
        name,
        token: (stream) => {
          stream.skipToEnd()
          return null
        },
      })
    )

  async function createBlock(languages: LanguageDescription[]) {
    const { view, dom } = await createEditor({ languages })
    setVisible(dom, true)
    await nextTick()
    const cm = EditorView.findFromDOM(dom.querySelector('.cm-editor')!)!
    const setLanguage = (language: string) =>
      view.dispatch(view.state.tr.setNodeAttribute(0, 'language', language))
    const languageName = () => cm.state.facet(language)?.name ?? null
    return { view, setLanguage, languageName }
  }

  it('drops the language when the new one has no support', async () => {
    const js = LanguageDescription.of({ name: 'js', support: plain('js') })
    const { setLanguage, languageName } = await createBlock([js])
    await vi.waitFor(() => expect(languageName()).toBe('js'))

    setLanguage('')

    await vi.waitFor(() => expect(languageName()).toBeNull())
  })

  it('drops the language when the new one fails to load', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => error.mockRestore())
    const js = LanguageDescription.of({ name: 'js', support: plain('js') })
    const broken = LanguageDescription.of({
      name: 'broken',
      load: () => Promise.reject(new Error('load failed')),
    })
    const { setLanguage, languageName } = await createBlock([js, broken])
    await vi.waitFor(() => expect(languageName()).toBe('js'))

    setLanguage('broken')

    await vi.waitFor(() => expect(languageName()).toBeNull())
    expect(error).toHaveBeenCalled()
  })

  it('tries a load again after the loader throws at once', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => error.mockRestore())
    let calls = 0
    const flaky = LanguageDescription.of({
      name: 'flaky',
      load: () => {
        calls++
        if (calls === 1) throw new Error('load failed')
        return Promise.resolve(plain('flaky'))
      },
    })
    const { view, setLanguage, languageName } = await createBlock([flaky])

    expect(() => setLanguage('flaky')).not.toThrow()
    await vi.waitFor(() => expect(error).toHaveBeenCalled())
    expect(languageName()).toBeNull()

    // Another update of the node with the same language. A change of the
    // meta keeps the text, so CodeMirror has no layout to measure, which
    // jsdom cannot do.
    view.dispatch(view.state.tr.setNodeAttribute(0, 'meta', 'title="a"'))

    await vi.waitFor(() => expect(languageName()).toBe('flaky'))
  })

  it('keeps the last language when an older one loads later', async () => {
    let finishSlow: ((support: LanguageSupport) => void) | undefined
    const slow = LanguageDescription.of({
      name: 'slow',
      load: () => new Promise((resolve) => (finishSlow = resolve)),
    })
    const fast = LanguageDescription.of({
      name: 'fast',
      support: plain('fast'),
    })
    const js = LanguageDescription.of({ name: 'js', support: plain('js') })
    const { setLanguage, languageName } = await createBlock([js, slow, fast])
    await vi.waitFor(() => expect(languageName()).toBe('js'))

    setLanguage('slow')
    setLanguage('fast')
    await vi.waitFor(() => expect(languageName()).toBe('fast'))
    // The slow load started, so the test covers a load that ends late.
    expect(finishSlow).toBeDefined()
    finishSlow!(plain('slow'))
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(languageName()).toBe('fast')
  })
})

describe('CodeMirrorBlock readonly Backspace', () => {
  it('does not unwrap a single-line code block when the editor is readonly', async () => {
    const { view, dom } = await createEditor({})
    setVisible(dom, true)
    const content = dom.querySelector<HTMLElement>('.cm-content')!

    view.setProps({ editable: () => false })
    content.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Backspace',
        bubbles: true,
        cancelable: true,
      })
    )
    expect(view.state.doc.child(0).type.name).toBe('code_block')

    view.setProps({ editable: () => true })
    content.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Backspace',
        bubbles: true,
        cancelable: true,
      })
    )
    expect(view.state.doc.child(0).type.name).toBe('paragraph')
  })
})
