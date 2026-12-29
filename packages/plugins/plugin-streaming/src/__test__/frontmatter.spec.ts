import type { Ctx } from '@milkdown/ctx'

import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorViewCtx,
  parserCtx,
  serializerCtx,
} from '@milkdown/core'
import { acceptAllDiffsCmd, diff, diffPluginKey } from '@milkdown/plugin-diff'
import {
  frontmatter,
  remarkFrontmatterPlugin,
} from '@milkdown/plugin-frontmatter'
import { commonmark } from '@milkdown/preset-commonmark'
import { history, undo } from '@milkdown/prose/history'
import { Schema } from '@milkdown/prose/model'
import { AllSelection, EditorState, TextSelection } from '@milkdown/prose/state'
import { $prose, getMarkdown } from '@milkdown/utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { StartStreamingOptions } from '../types'

import {
  abortStreamingCmd,
  endStreamingCmd,
  pushChunkCmd,
  startStreamingCmd,
  streaming,
  streamingConfig,
  streamingPluginKey,
} from '..'
import { performFlush } from '../flush'
import { skipLeadingChildren } from '../streaming-commands'

// The history groups the changes by time. The clock stands still, so the
// groups depend only on the changes, and the tests do not depend on time.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
})

afterEach(() => {
  vi.useRealTimers()
})

interface Setup {
  /// Install the plugins of `@milkdown/plugin-frontmatter`. The default
  /// is true.
  frontmatter?: boolean
  /// The formats of the frontmatter.
  formats?: ('yaml' | 'toml')[]
  /// Install the history.
  history?: boolean
}

const historyPlugin = $prose(() => history())

/// Make an editor with commonmark, the frontmatter plugins, diff and
/// streaming. A flush runs at each push, with no timer, because the
/// throttle is 0.
async function createEditor(value: string, setup: Setup = {}) {
  const editor = Editor.make().config((ctx) => {
    ctx.set(defaultValueCtx, value)
    ctx.update(streamingConfig.key, (config) => ({
      ...config,
      throttleMs: 0,
      scrollFollow: false,
    }))
    if (setup.formats)
      ctx.set(remarkFrontmatterPlugin.options.key, setup.formats)
  })
  editor.use(commonmark)
  if (setup.frontmatter !== false) editor.use(frontmatter)
  if (setup.history) editor.use(historyPlugin)
  editor.use(diff).use(streaming)
  await editor.create()
  return editor
}

const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)
const markdownOf = (editor: Editor) => editor.action(getMarkdown())
const call = (editor: Editor, key: any, payload?: unknown) =>
  editor.ctx.get(commandsCtx).call(key, payload)

/// The markdown that the editor writes after it loads `markdown`.
async function loaded(markdown: string, setup: Setup = {}) {
  const editor = await createEditor(markdown, setup)
  try {
    return markdownOf(editor)
  } finally {
    await editor.destroy()
  }
}

/// What the parser and the serializer of `editor` make of `markdown`.
function meaningOf(editor: Editor, markdown: string) {
  const doc = editor.ctx.get(parserCtx)(markdown)
  return editor.ctx.get(serializerCtx)(doc)
}

interface StreamOptions {
  start?: StartStreamingOptions
  /// The stream runs already. Do not start it again.
  started?: boolean
  /// In replace mode, check after each push that the doc means what the
  /// buffer means.
  checkEachStep?: boolean
}

/// Start a stream, push the chunks and check after each push that the
/// doc is valid for the schema. It does not end the stream.
function push(editor: Editor, chunks: string[], options: StreamOptions = {}) {
  if (!options.started)
    expect(call(editor, startStreamingCmd.key, options.start)).toBe(true)
  let buffer = options.started
    ? (streamingPluginKey.getState(viewOf(editor).state)?.buffer ?? '')
    : ''
  for (const chunk of chunks) {
    expect(call(editor, pushChunkCmd.key, chunk)).toBe(true)
    buffer += chunk
    const { doc } = viewOf(editor).state
    doc.check()
    if (options.checkEachStep)
      expect(editor.ctx.get(serializerCtx)(doc)).toBe(meaningOf(editor, buffer))
  }
}

/// A deterministic source of numbers from 0 to 1.
function random(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/// Cut `text` into chunks of 1 to `max` characters, with a fixed seed.
function chunksOf(text: string, seed: number, max = 8): string[] {
  const next = random(seed)
  const chunks: string[] = []
  for (let i = 0; i < text.length;) {
    const size = 1 + Math.floor(next() * max)
    chunks.push(text.slice(i, i + size))
    i += size
  }
  return chunks
}

const characters = (text: string) => Array.from(text)

const SEEDS = [1, 7, 42, 2024, 99991]

const SAMPLES: Array<[string, string, Setup?]> = [
  ['a frontmatter only', '---\ntitle: Hello\n---\n'],
  [
    'a frontmatter and a body',
    '---\ntitle: Hello\ntags: [a, b]\n---\n\n# Heading\n\nSome *text* here.\n',
  ],
  ['an empty frontmatter', '---\n---\n\nBody\n'],
  [
    'a frontmatter with lists and comments',
    '---\n# A comment\ntitle: a # at the end\nlist:\n  - x\n  - y\nmap:\n  k: v\n---\n\n- item\n- other item\n',
  ],
  [
    'a TOML frontmatter',
    '+++\ntitle = "a"\n[table]\nkey = 1\n+++\n\nBody\n',
    { formats: ['yaml', 'toml'] },
  ],
  [
    'thematic breaks and setext headings in the body',
    '---\na: 1\n---\n\nIntro\n\n---\n\nTitle\n---\n\nOther\n===\n\n***\n\nEnd\n',
  ],
  ['CRLF line breaks', '---\r\ntitle: a\r\nb: 2\r\n---\r\n\r\nBody\r\n'],
]

describe('replace mode: a stream that starts with a frontmatter', () => {
  describe.each(SAMPLES)('%s', (_name, markdown, setup = {}) => {
    it('gives the loaded document, character by character', async () => {
      const expected = await loaded(markdown, setup)
      const editor = await createEditor('', setup)
      push(editor, characters(markdown), { checkEachStep: true })
      call(editor, endStreamingCmd.key, { diffReview: false })
      expect(markdownOf(editor)).toBe(expected)
      await editor.destroy()
    })

    it.each(SEEDS)(
      'gives the loaded document in random chunks, seed %i',
      async (seed) => {
        const expected = await loaded(markdown, setup)
        const editor = await createEditor('', setup)
        push(editor, chunksOf(markdown, seed), { checkEachStep: true })
        call(editor, endStreamingCmd.key, { diffReview: false })
        expect(markdownOf(editor)).toBe(expected)
        await editor.destroy()
      }
    )

    it('hands the document to the diff review', async () => {
      const original = 'Old text\n'
      const expected = await loaded(markdown, setup)
      const editor = await createEditor(original, setup)
      push(editor, chunksOf(markdown, 3), { checkEachStep: true })
      call(editor, endStreamingCmd.key, { diffReview: true })
      // The review starts on the original document.
      expect(markdownOf(editor)).toBe(original)
      expect(diffPluginKey.getState(viewOf(editor).state)).toBeTruthy()
      expect(call(editor, acceptAllDiffsCmd.key)).toBe(true)
      viewOf(editor).state.doc.check()
      expect(markdownOf(editor)).toBe(expected)
      await editor.destroy()
    })

    it('keeps the document on abort with keep', async () => {
      const expected = await loaded(markdown, setup)
      const editor = await createEditor('Old text\n', setup)
      push(editor, chunksOf(markdown, 5))
      call(editor, abortStreamingCmd.key, { keep: true })
      expect(markdownOf(editor)).toBe(expected)
      await editor.destroy()
    })

    it('restores the original document on abort', async () => {
      const editor = await createEditor('Old text\n', setup)
      push(editor, chunksOf(markdown, 5))
      call(editor, abortStreamingCmd.key)
      expect(markdownOf(editor)).toBe('Old text\n')
      await editor.destroy()
    })
  })

  it('streams a frontmatter and more than 500 blocks', async () => {
    const body = Array.from({ length: 600 }, (_, i) => `Line ${i}`).join('\n\n')
    const markdown = `---\ntitle: a\n---\n\n${body}\n`
    const expected = await loaded(markdown)
    const editor = await createEditor('')
    // The second chunk closes the frontmatter and brings all the blocks,
    // so the flush that makes the frontmatter diffs more than 500 blocks.
    push(editor, ['---\ntitle: a\n', `---\n\n${body}`, '\n'], {
      checkEachStep: true,
    })
    call(editor, endStreamingCmd.key, { diffReview: false })
    expect(markdownOf(editor)).toBe(expected)
    await editor.destroy()
  })

  it('replaces a document of more than 500 blocks that has a frontmatter', async () => {
    const block = (i: number) => `Line ${i}`
    const old = `---\nold: 1\n---\n\n${Array.from({ length: 600 }, (_, i) => block(i)).join('\n\n')}\n`
    const markdown = `---\nnew: 2\n---\n\n${Array.from({ length: 550 }, (_, i) => block(i + 1)).join('\n\n')}\n`
    const expected = await loaded(markdown)
    const editor = await createEditor(old)
    push(editor, chunksOf(markdown.slice(0, 40), 11), {
      checkEachStep: true,
    })
    push(editor, [markdown.slice(40)], { checkEachStep: true, started: true })
    call(editor, endStreamingCmd.key, { diffReview: false })
    expect(markdownOf(editor)).toBe(expected)
    await editor.destroy()
  })
})

describe('replace mode: a document that has a frontmatter', () => {
  const old = '---\nold: 1\n---\n\nOld body\n'

  it.each([
    ['a buffer with no frontmatter', '# Title\n\nNew body\n'],
    [
      'a buffer with another frontmatter',
      '---\nnew: 2\nlist:\n  - a\n---\n\nNew body\n',
    ],
    ['a buffer with the same frontmatter', '---\nold: 1\n---\n\nNew body\n'],
    ['a buffer that starts with a thematic break', '***\n\nNew body\n'],
  ])('gives the loaded document for %s', async (_name, markdown) => {
    const expected = await loaded(markdown)
    for (const chunks of [
      characters(markdown),
      ...SEEDS.map((seed) => chunksOf(markdown, seed)),
    ]) {
      const editor = await createEditor(old)
      push(editor, chunks, { checkEachStep: true })
      call(editor, endStreamingCmd.key, { diffReview: false })
      expect(markdownOf(editor)).toBe(expected)
      await editor.destroy()
    }
  })
})

describe('insert mode: a buffer that starts with fences', () => {
  const buffer = '---\ntitle: a\n---\n\nMore\n'

  it.each([
    ['in a document with no frontmatter', 'before\n\nafter\n'],
    [
      'in a document with a frontmatter',
      '---\nold: 1\n---\n\nbefore\n\nafter\n',
    ],
  ])(
    'gets the meaning that it has at a place between blocks, %s',
    async (_name, value) => {
      const hasMatter = value.startsWith('---')
      const head = hasMatter ? '---\nold: 1\n---\n\n' : ''
      const expected = await loaded(`${head}before\n\n${buffer}\nafter\n`)
      for (const chunks of [
        characters(buffer),
        ...SEEDS.map((seed) => chunksOf(buffer, seed)),
      ]) {
        const editor = await createEditor(value)
        const { doc } = viewOf(editor).state
        const matter = hasMatter ? doc.firstChild!.nodeSize : 0
        const at = matter + doc.child(hasMatter ? 1 : 0).nodeSize
        push(editor, chunks, { start: { insertAt: at } })
        call(editor, endStreamingCmd.key, { diffReview: false })
        expect(markdownOf(editor)).toBe(expected)
        // The fences make a thematic break and a setext heading, as in
        // the loaded document. No frontmatter goes to the middle.
        const names: string[] = []
        viewOf(editor).state.doc.forEach((node) => names.push(node.type.name))
        expect(names.slice(hasMatter ? 1 : 0)).toEqual([
          'paragraph',
          'hr',
          'heading',
          'paragraph',
          'paragraph',
        ])
        await editor.destroy()
      }
    }
  )

  it('makes a frontmatter in an empty document', async () => {
    const expected = await loaded(buffer)
    for (const chunks of [
      characters(buffer),
      ...SEEDS.map((seed) => chunksOf(buffer, seed)),
    ]) {
      const editor = await createEditor('')
      push(editor, chunks, { start: { insertAt: 'cursor' } })
      call(editor, endStreamingCmd.key, { diffReview: false })
      expect(markdownOf(editor)).toBe(expected)
      // No empty block stays after the stream.
      expect(viewOf(editor).state.doc.toString()).toBe(
        'doc(frontmatter("title: a"), paragraph("More"))'
      )
      await editor.destroy()
    }
  })

  it('makes a frontmatter at the start of a document', async () => {
    const expected = await loaded(`${buffer}\nbefore\n`)
    const editor = await createEditor('before\n')
    push(editor, chunksOf(buffer, 9), { start: { insertAt: 0 } })
    call(editor, endStreamingCmd.key, { diffReview: false })
    expect(markdownOf(editor)).toBe(expected)
    await editor.destroy()
  })

  it('replaces the whole document when the selection covers it', async () => {
    const expected = await loaded(buffer)
    const editor = await createEditor('---\nold: 1\n---\n\nbefore\n')
    const view = viewOf(editor)
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
    push(editor, chunksOf(buffer, 13), { start: { insertAt: 'selection' } })
    call(editor, endStreamingCmd.key, { diffReview: false })
    expect(markdownOf(editor)).toBe(expected)
    await editor.destroy()
  })

  it('goes after the line of the cursor in the body', async () => {
    const editor = await createEditor('---\nold: 1\n---\n\nbefore\n\nafter\n')
    const view = viewOf(editor)
    // The end of `before`.
    const end = view.state.doc.firstChild!.nodeSize + 1 + 'before'.length
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, end))
    )
    push(editor, characters(`!\n${buffer}`), {
      start: { insertAt: 'cursor' },
    })
    call(editor, endStreamingCmd.key, { diffReview: false })
    expect(viewOf(editor).state.doc.toString()).toBe(
      'doc(frontmatter("old: 1"), paragraph("before!"), hr, heading("title: a"), paragraph("More"), paragraph("after"))'
    )
    await editor.destroy()
  })

  it('goes into the text of a code block as it is', async () => {
    const editor = await createEditor('```\ncode\n```\n')
    const view = viewOf(editor)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 5))
    )
    push(editor, chunksOf(buffer, 17), { start: { insertAt: 'cursor' } })
    call(editor, endStreamingCmd.key, { diffReview: false })
    expect(viewOf(editor).state.doc.textContent).toBe(`code${buffer}`)
    await editor.destroy()
  })
})

describe('insert mode: at the start of a document', () => {
  const head = '---\nold: 1\n---\n\n'

  it.each([
    [
      'Hello world\n',
      'doc(frontmatter("old: 1"), paragraph("Hello world"), paragraph("before"))',
    ],
    [
      '# Title\n\nPara\n',
      'doc(frontmatter("old: 1"), heading("Title"), paragraph("Para"), paragraph("before"))',
    ],
    [
      '---\nx: 1\n---\n\nBody\n',
      'doc(frontmatter("old: 1"), hr, heading("x: 1"), paragraph("Body"), paragraph("before"))',
    ],
  ])('goes after a frontmatter: %j', async (buffer, doc) => {
    const expected = await loaded(`${head}${buffer}\nbefore\n`)
    const editor = await createEditor(`${head}before\n`)
    push(editor, characters(buffer), { start: { insertAt: 0 } })
    call(editor, endStreamingCmd.key, { diffReview: false })
    expect(markdownOf(editor)).toBe(expected)
    expect(viewOf(editor).state.doc.toString()).toBe(doc)
    await editor.destroy()
  })

  it.each([true, false])(
    'goes first in a document with no frontmatter, plugin installed: %s',
    async (installed) => {
      const setup = { frontmatter: installed }
      const expected = await loaded('Hello world\n\nbefore\n', setup)
      const editor = await createEditor('before\n', setup)
      push(editor, characters('Hello world\n'), { start: { insertAt: 0 } })
      call(editor, endStreamingCmd.key, { diffReview: false })
      expect(markdownOf(editor)).toBe(expected)
      expect(viewOf(editor).state.doc.toString()).toBe(
        'doc(paragraph("Hello world"), paragraph("before"))'
      )
      await editor.destroy()
    }
  )
})

describe('the history', () => {
  /// Stream `markdown` into `value` and count the undo steps that bring
  /// back the original document. The count depends on how
  /// prosemirror-history groups adjacent steps into one event, and on the
  /// frozen `Date`: with a clock that moves, a pause longer than the
  /// `newGroupDelay` of the history starts a new event.
  async function undoSteps(value: string, markdown: string, setup: Setup) {
    const editor = await createEditor(value, { ...setup, history: true })
    const view = viewOf(editor)
    const original = view.state.doc
    push(editor, characters(markdown))
    call(editor, endStreamingCmd.key, { diffReview: false })
    let steps = 0
    while (!view.state.doc.eq(original) && undo(view.state, view.dispatch))
      steps++
    expect(view.state.doc.eq(original)).toBe(true)
    await editor.destroy()
    return steps
  }

  it('takes back a stream with a frontmatter in as many steps as one without', async () => {
    const body = '# Title\n\nSome text.\n'
    const withMatter = await undoSteps('', `---\na: 1\n---\n\n${body}`, {})
    const plain = await undoSteps('', body, { frontmatter: false })
    expect(plain).toBe(2)
    expect(withMatter).toBe(plain)
  })

  it('takes back a stream over a document with a frontmatter in one step', async () => {
    const steps = await undoSteps(
      '---\nold: 1\n---\n\nOld\n',
      '---\nnew: 2\n---\n\nNew\n',
      {}
    )
    expect(steps).toBe(1)
  })
})

describe('a stream with no frontmatter', () => {
  it.each([
    ['a setext heading', 'Title\n=====\n\nText\n'],
    ['a fenced code block', '```js\nconst a = 1\n```\n\nText\n'],
    ['a list', 'Intro\n\n- a\n- b\n\n1. c\n'],
    ['a thematic break after a paragraph', 'Para\n\n---\n\nTitle\n---\n'],
  ])(
    'gives the loaded document when a block changes its type: %s',
    async (_name, markdown) => {
      const setup = { frontmatter: false }
      const expected = await loaded(markdown, setup)
      for (const chunks of [
        characters(markdown),
        ...SEEDS.map((seed) => chunksOf(markdown, seed)),
      ]) {
        const editor = await createEditor('Old\n\nText\n', setup)
        push(editor, chunks, { checkEachStep: true })
        call(editor, endStreamingCmd.key, { diffReview: false })
        expect(markdownOf(editor)).toBe(expected)
        await editor.destroy()
      }
    }
  )

  // A schema with no frontmatter: `title` is valid only as the first
  // child of the doc. A flush that changes the first block to a title
  // removes the old block and inserts the title. The two changes touch,
  // so they apply as one replace, and the title is not fitted into a
  // paragraph after the old block.
  const schema = new Schema({
    nodes: {
      doc: { content: 'title? paragraph+' },
      title: { content: 'text*' },
      paragraph: { content: 'text*' },
      text: {},
    },
  })
  const parse = (markdown: string) => {
    const [first = '', ...rest] = markdown.split('\n\n')
    const head = first.startsWith('# ')
      ? schema.node('title', null, schema.text(first.slice(2)))
      : schema.node('paragraph', null, first ? schema.text(first) : undefined)
    const paragraphs = rest.map((line) =>
      schema.node('paragraph', null, line ? schema.text(line) : undefined)
    )
    if (head.type.name === 'title' && !paragraphs.length)
      paragraphs.push(schema.node('paragraph'))
    return schema.node('doc', null, [head, ...paragraphs])
  }
  const ctx = {
    get: (slice: unknown) => {
      if (slice === parserCtx) return parse
      if (slice === streamingConfig.key) return {}
      throw new Error('unexpected slice requested from the test ctx')
    },
  } as unknown as Ctx

  it('moves a collapsed insert point past a node that must be first', () => {
    const doc = parse('# t\n\na\n\nb')
    const title = doc.firstChild!.nodeSize
    expect(skipLeadingChildren(doc, 0)).toBe(title)
    // A point after the title, in a textblock or at the end stays.
    expect(skipLeadingChildren(doc, title)).toBe(title)
    expect(skipLeadingChildren(doc, 1)).toBe(1)
    expect(skipLeadingChildren(doc, doc.content.size)).toBe(doc.content.size)
    // With no title, the point at the start stays.
    expect(skipLeadingChildren(parse('a\n\nb'), 0)).toBe(0)
  })

  it('moves a collapsed insert point past a first node that the doc must have', () => {
    // The default block of this doc is the title, and a title cannot go
    // after the title. A paragraph can.
    const strict = new Schema({
      nodes: {
        doc: { content: 'title paragraph+' },
        title: { content: 'text*' },
        paragraph: { content: 'text*' },
        text: {},
      },
    })
    const doc = strict.node('doc', null, [
      strict.node('title', null, strict.text('t')),
      strict.node('paragraph', null, strict.text('a')),
      strict.node('paragraph', null, strict.text('b')),
    ])
    const title = doc.firstChild!.nodeSize
    expect(skipLeadingChildren(doc, 0)).toBe(title)
    expect(skipLeadingChildren(doc, title)).toBe(title)
  })

  it('keeps an insert point where only some blocks together can go', () => {
    // One heading or one paragraph cannot go before the pair. A heading
    // and a paragraph together can.
    const pairs = new Schema({
      nodes: {
        doc: { content: '(heading paragraph)+' },
        heading: { content: 'text*' },
        paragraph: { content: 'text*' },
        text: {},
      },
    })
    const doc = pairs.node('doc', null, [
      pairs.node('heading', null, pairs.text('h')),
      pairs.node('paragraph', null, pairs.text('p')),
    ])
    expect(skipLeadingChildren(doc, 0)).toBe(0)
    // A paragraph and a heading together can go between the two.
    expect(skipLeadingChildren(doc, 3)).toBe(3)
  })

  it('splits a buffer at the end of the doc for a custom strategy', () => {
    const custom = {
      get: (slice: unknown) =>
        slice === streamingConfig.key
          ? { insertStrategy: () => ({ type: 'split-block' as const }) }
          : ctx.get(slice as never),
    } as unknown as Ctx
    const state = EditorState.create({ doc: parse('a') })
    const end = state.doc.content.size
    const flush = () =>
      performFlush(custom, state.tr, {
        id: null,
        buffer: 'b\n\nc',
        baseDoc: state.doc,
        baseEndPos: null,
        active: true,
        lastApplyTime: 0,
        insertPos: end,
        insertEndPos: end,
      })
    expect(flush).not.toThrow()
    flush().tr.doc.check()
  })

  it.each([
    ['a', '# a'],
    ['a\n\nb', '# a\n\nb'],
    ['a\n\nb\n\nc', '# a\n\nb\n\nc'],
    ['# a\n\nb', 'a\n\nb'],
  ])(
    'keeps a node that is valid only first in the doc: %j to %j',
    (from, to) => {
      const state = EditorState.create({ doc: parse(from) })
      const { tr, newDoc } = performFlush(ctx, state.tr, {
        id: null,
        buffer: to,
        baseDoc: state.doc,
        baseEndPos: null,
        active: true,
        lastApplyTime: 0,
        insertPos: null,
        insertEndPos: null,
      })
      tr.doc.check()
      expect(tr.doc.eq(newDoc!)).toBe(true)
    }
  )
})
