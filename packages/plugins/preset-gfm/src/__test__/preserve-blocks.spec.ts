import type { Ctx } from '@milkdown/ctx'

import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  parserCtx,
  preserveSourceCtx,
  remarkCtx,
  remarkStringifyOptionsCtx,
  schemaCtx,
  serializerCtx,
} from '@milkdown/core'
import {
  commonmark,
  remarkCjkFriendlyPlugin,
} from '@milkdown/preset-commonmark'
import { Fragment, Slice } from '@milkdown/prose/model'
import { TextSelection } from '@milkdown/prose/state'
import { recordDetachedSource, SerializerState } from '@milkdown/transformer'
import {
  $node,
  $remark,
  getMarkdown,
  insert,
  insertPos,
  parseMarkdown,
  replaceAll,
} from '@milkdown/utils'
import { describe, expect, it, vi } from 'vitest'

import { gfm } from '..'

type EditorPlugins = Parameters<Editor['use']>[0]

async function withEditor<T>(
  markdown: string,
  fn: (editor: Editor) => T | Promise<T>,
  options: { config?: (ctx: Ctx) => void; plugins?: EditorPlugins[] } = {}
): Promise<T> {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, markdown)
      ctx.set(preserveSourceCtx, true)
      options.config?.(ctx)
    })
    .use(commonmark)
    .use(gfm)
  options.plugins?.forEach((plugin) => editor.use(plugin))
  await editor.create()
  try {
    return await fn(editor)
  } finally {
    await editor.destroy().catch(() => {})
  }
}

const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)
const markdownOf = (editor: Editor) => editor.action(getMarkdown())

// The position of a top-level block.
function blockPos(editor: Editor, index: number) {
  const { doc } = viewOf(editor).state
  let pos = 0
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize
  return pos
}

// Type at the end of the first textblock of a top-level block.
function typeIn(editor: Editor, index: number, text: string) {
  const view = viewOf(editor)
  const from = blockPos(editor, index)
  const block = view.state.doc.child(index)
  let pos = -1
  view.state.doc.nodesBetween(from, from + block.nodeSize, (node, offset) => {
    if (pos >= 0) return false
    if (node.isTextblock) pos = offset + 1 + node.content.size
    return true
  })
  // A block such as a thematic break has no text.
  if (pos >= 0) view.dispatch(view.state.tr.insertText(text, pos))
}

function removeBlock(editor: Editor, index: number) {
  const view = viewOf(editor)
  const from = blockPos(editor, index)
  const to = from + view.state.doc.child(index).nodeSize
  view.dispatch(view.state.tr.delete(from, to))
}

function insertParagraph(editor: Editor, index: number, text: string) {
  const view = viewOf(editor)
  const { schema } = view.state
  const paragraph = schema.nodes.paragraph!.create(null, schema.text(text))
  view.dispatch(view.state.tr.insert(blockPos(editor, index), paragraph))
}

// Put the top-level block at `from` before the block at `to`.
function moveBlock(editor: Editor, from: number, to: number) {
  const view = viewOf(editor)
  const block = view.state.doc.child(from)
  const start = blockPos(editor, from)
  const tr = view.state.tr.delete(start, start + block.nodeSize)
  const target = tr.mapping.map(blockPos(editor, to))
  view.dispatch(tr.insert(target, block))
}

const title = 'Title\n====='
const list = '- a\n- b'
const table = '|x|y|\n|-|-|\n|1|2|'
const linked = 'See [the link][ref] and _this_.'
const definition = '[ref]: https://example.com'
const code = '~~~js\ncode\n~~~'
const last = 'last'
// The list has two blank lines after it, and the text has no line ending
// at its end.
const markdown = `${title}\n\n${list}\n\n\n${table}\n\n${linked}\n\n${definition}\n\n${code}\n\n${last}`

describe('preserveSourceCtx with an edited document', () => {
  it('writes only the block that changed', async () => {
    await withEditor(markdown, (editor) => {
      typeIn(editor, 5, '!')
      expect(markdownOf(editor)).toBe(`${markdown}!`)
    })
  })

  it('writes the blank lines of the serializer around a changed block', async () => {
    await withEditor(markdown, (editor) => {
      typeIn(editor, 1, '!')
      expect(markdownOf(editor)).toBe(
        `${title}\n\n- a!\n- b\n\n${table}\n\n${linked}\n\n${definition}\n\n${code}\n\n${last}`
      )
    })
  })

  it('keeps writing only the changed block while the user types', async () => {
    await withEditor(markdown, (editor) => {
      // A space at the end of a paragraph is gone after a reload, so what
      // the serializer writes here does not parse back to the same text.
      typeIn(editor, 5, ' ')
      expect(markdownOf(editor)).toBe(`${markdown} `)

      typeIn(editor, 5, 'x')
      expect(markdownOf(editor)).toBe(`${markdown} x`)
    })
  })

  it('gives the source back once the edit is gone', async () => {
    await withEditor(markdown, (editor) => {
      insertParagraph(editor, 2, 'new')
      expect(markdownOf(editor)).not.toBe(markdown)

      removeBlock(editor, 2)
      expect(markdownOf(editor)).toBe(markdown)
    })
  })

  it('keeps the text of a block that moved', async () => {
    await withEditor(markdown, (editor) => {
      moveBlock(editor, 5, 0)
      expect(markdownOf(editor)).toBe(
        `${last}\n\n${title}\n\n${list}\n\n\n${table}\n\n${linked}\n\n${definition}\n\n${code}`
      )
    })
  })

  describe('link definitions', () => {
    it('drops a definition when its only reference is written inline', async () => {
      await withEditor(markdown, (editor) => {
        typeIn(editor, 3, '!')
        expect(markdownOf(editor)).toBe(
          `${title}\n\n${list}\n\n\n${table}\n\nSee [the link](https://example.com) and _this_.!\n\n${code}\n\n${last}`
        )
      })
    })

    it('keeps a definition that another block still refers to', async () => {
      const source = `[a][ref] one\n\n[b][ref] two\n\n${definition}\n`
      await withEditor(source, (editor) => {
        typeIn(editor, 0, '!')
        expect(markdownOf(editor)).toBe(
          `[a](https://example.com) one!\n\n[b][ref] two\n\n${definition}\n`
        )
      })
    })

    it('keeps a definition where it is when the block before it changes', async () => {
      const source = 'one [x][ref]\n\ntwo\n\n[ref]: /url\n'
      await withEditor(source, (editor) => {
        typeIn(editor, 1, '!')
        expect(markdownOf(editor)).toBe(source.replace('two', 'two!'))
      })
    })

    it('keeps a definition between a changed block and the block after it', async () => {
      const source = 'one\n\ntwo\n\n[ref]: /url\n\n[x][ref]\n'
      await withEditor(source, (editor) => {
        typeIn(editor, 1, '!')
        expect(markdownOf(editor)).toBe(source.replace('two', 'two!'))
      })
    })

    it('keeps a definition that nothing refers to', async () => {
      const source = 'one\n\ntwo\n\n[unused]: /url\n'
      await withEditor(source, (editor) => {
        typeIn(editor, 1, '!')
        expect(markdownOf(editor)).toBe(source.replace('two', 'two!'))
      })
    })

    it('leaves no definition behind when everything is replaced', async () => {
      await withEditor(markdown, (editor) => {
        const view = viewOf(editor)
        view.dispatch(view.state.tr.delete(0, view.state.doc.content.size))
        typeIn(editor, 0, 'new')
        expect(markdownOf(editor)).toBe('new\n')
      })
    })
  })

  describe('a text that would read differently in its new place', () => {
    it('closes a code fence before a new block', async () => {
      await withEditor('text\n\n```js\ncode', (editor) => {
        insertParagraph(editor, 2, 'new')
        expect(markdownOf(editor)).toBe('text\n\n```js\ncode\n```\n\nnew')
      })
    })

    it('keeps two lists apart when the block between them is gone', async () => {
      await withEditor(
        '_intro_\n\n- a\n\nmiddle\n\n- b\n\n_outro_',
        (editor) => {
          removeBlock(editor, 2)
          // The second list gets another marker, or the two would merge.
          expect(markdownOf(editor)).toBe('_intro_\n\n- a\n\n* b\n\n_outro_')
        }
      )
    })

    it('keeps the indentation of a block', async () => {
      const source = 'text\n\n   # h\n\n   - a\n   - b\n\n_end_'
      await withEditor(source, (editor) => {
        typeIn(editor, 0, '!')
        expect(markdownOf(editor)).toBe(source.replace('text', 'text!'))
      })
    })
  })

  describe('the form of the source', () => {
    it('does not change the line endings inside a code block that it writes', async () => {
      // A code block with a line ending of its own kind in it.
      await withEditor('a\r\n\r\n```\r\nx\r\n```\r\n\r\nd\r\n', (editor) => {
        const view = viewOf(editor)
        const pos = blockPos(editor, 1) + 2
        view.dispatch(view.state.tr.insertText('\ny', pos))
        const code = view.state.doc.child(1).textContent
        expect(code).toBe('x\ny')

        const reloaded = editor.ctx.get(parserCtx)(markdownOf(editor))
        expect(reloaded.child(1).textContent).toBe(code)
      })
    })

    it('follows windows line endings', async () => {
      await withEditor('a\r\n\r\n- b\r\n- c\r\n\r\nd\r\n', (editor) => {
        typeIn(editor, 0, '!')
        insertParagraph(editor, 1, 'new')
        expect(markdownOf(editor)).toBe(
          'a!\r\n\r\nnew\r\n\r\n- b\r\n- c\r\n\r\nd\r\n'
        )
      })
    })

    it('follows the line endings between the blocks, not inside them', async () => {
      // The only windows line ending is inside the code block.
      const source =
        'First.\n\n```\nline one\r\nline two\n```\n\nSecond.\n\nThird.\n'
      await withEditor(source, (editor) => {
        typeIn(editor, 2, '!')
        expect(markdownOf(editor)).toBe(
          'First.\n\n```\nline one\r\nline two\n```\n\nSecond.!\n\nThird.\n'
        )
      })
    })

    it('keeps a byte order mark', async () => {
      await withEditor('\uFEFFTitle\n===\n\ntext\n', (editor) => {
        typeIn(editor, 1, '!')
        expect(markdownOf(editor)).toBe('\uFEFFTitle\n===\n\ntext!\n')
      })
    })

    it('reads the marker of an emphasis behind a byte order mark', async () => {
      await withEditor('\uFEFF_a_ b\n', (editor) => {
        expect(
          viewOf(editor).state.doc.firstChild?.firstChild?.marks[0]?.attrs
        ).toMatchObject({ marker: '_' })
      })
    })

    it('drops an empty paragraph at the end, as the serializer does', async () => {
      await withEditor('a\n\n- b\n\n<br />\n', (editor) => {
        expect(markdownOf(editor)).toBe('a\n\n- b\n\n<br />\n')

        typeIn(editor, 0, '!')
        expect(markdownOf(editor)).toBe('a!\n\n- b\n')
      })
    })
  })

  it('keeps the blocks of the previous source after an undo of replaceAll', async () => {
    await withEditor(markdown, (editor) => {
      const view = viewOf(editor)
      const before = view.state.doc

      editor.action(replaceAll('+ other'))
      // What an undo does: the old content comes back in a transaction
      // that says nothing about the source.
      view.dispatch(
        view.state.tr.replace(
          0,
          view.state.doc.content.size,
          new Slice(before.content, 0, 0)
        )
      )
      typeIn(editor, 5, '!')

      expect(markdownOf(editor)).toBe(`${markdown}!`)
    })
  })

  describe('markdown that is inserted, not loaded', () => {
    const loaded = `${title}\n\n-   x\n\n${table}\n\nend`
    const snippet = 'p1\n\np2\n\np3\n\np4\n\np5'

    it('does not become the source, however large it is', async () => {
      await withEditor(loaded, (editor) => {
        const end = viewOf(editor).state.doc.content.size
        editor.action(insertPos(snippet, end))

        // Every block of the loaded document keeps its text.
        expect(markdownOf(editor)).toBe(`${loaded}\n\n${snippet}`)
      })
    })

    it('does not give its blank lines to the document', async () => {
      await withEditor(loaded, (editor) => {
        const view = viewOf(editor)
        view.dispatch(
          view.state.tr.setSelection(TextSelection.atEnd(view.state.doc))
        )
        editor.action(insert(`\n\n${snippet}`))

        // The blocks of the snippet are there, and the loaded blocks
        // before them have the text they had.
        expect(viewOf(editor).state.doc.textContent).toContain('p1')
        const output = markdownOf(editor)
        expect(output.startsWith(`${title}\n\n-   x\n\n${table}\n\n`)).toBe(
          true
        )
        expect(output.endsWith(snippet)).toBe(true)
      })
    })
  })

  it('writes the document again when the empty paragraph at its end is removed', async () => {
    await withEditor('a\n\n<br />\n', (editor) => {
      const view = viewOf(editor)
      expect(view.state.doc.childCount).toBe(2)
      expect(markdownOf(editor)).toBe('a\n\n<br />\n')

      removeBlock(editor, 1)
      const output = markdownOf(editor)
      // The source has text for a node that the document no longer has.
      expect(output).toBe('a\n')
      expect(editor.ctx.get(parserCtx)(output).childCount).toBe(1)
    })
  })

  it('takes the source that has more of the document', async () => {
    // Both sources have a thematic break, and nothing else in common.
    const source = `${title}\n\n---\n\n${list}`

    await withEditor(source, (editor) => {
      const view = viewOf(editor)
      const before = view.state.doc

      editor.action(replaceAll('new\n\n---'))
      view.dispatch(
        view.state.tr.replace(
          0,
          view.state.doc.content.size,
          new Slice(before.content, 0, 0)
        )
      )
      insertParagraph(editor, 3, 'end')

      expect(markdownOf(editor)).toBe(`${source}\n\nend`)
    })
  })

  describe('a setup that cannot tell the blocks apart', () => {
    it('uses a serializer that replaced the default one', async () => {
      await withEditor('- a\n\n_b_', (editor) => {
        const serializer = editor.ctx.get(serializerCtx)
        editor.ctx.set(serializerCtx, (doc) => serializer(doc).toUpperCase())

        expect(markdownOf(editor)).toBe('- a\n\n_b_')
        typeIn(editor, 1, '!')
        expect(markdownOf(editor)).toBe('- A\n\n_B!_\n')
      })
    })

    it('only loses the block that has no place in the text', async () => {
      // A plugin that makes a node of its own for a thematic break and
      // does not say where it is in the text.
      const noRulePosition = $remark('noRulePosition', () => () => (tree) => {
        tree.children.forEach((node) => {
          if (node.type === 'thematicBreak') delete node.position
        })
      })

      await withEditor(
        'Title\n===\n\n---\n\n_b_\n\n|x|\n|-|\n|1|',
        (editor) => {
          typeIn(editor, 2, '!')
          // The rule is written by the serializer. Every other block that
          // did not change keeps its text.
          expect(markdownOf(editor)).toBe(
            'Title\n===\n\n***\n\n_b!_\n\n|x|\n|-|\n|1|'
          )
        },
        { plugins: [noRulePosition] }
      )
    })

    it('writes the whole document when a block has no place in the text', async () => {
      const noPosition = $remark('noPosition', () => () => (tree) => {
        tree.children.forEach((node) => delete node.position)
      })

      await withEditor(
        '- a\n\n_b_',
        (editor) => {
          // No block has a place, so no block has a text to keep.
          expect(editor.action(parseMarkdown('- a\n\n_b_')).blocks).toEqual([
            null,
            null,
          ])
          expect(markdownOf(editor)).toBe('- a\n\n_b_')

          typeIn(editor, 1, '!')
          expect(markdownOf(editor)).toBe('- a\n\n_b!_\n')
        },
        { plugins: [noPosition] }
      )
    })
  })

  it('still tells the blocks apart when a config replaces the handlers', async () => {
    await withEditor(
      '* a\n\n_b_',
      (editor) => {
        // The handlers that keep a marker are an extension and not one
        // of these options, so the emphasis still has its own marker.
        typeIn(editor, 1, '!')
        expect(markdownOf(editor)).toBe('* a\n\n_b!_')

        // And so does the list.
        typeIn(editor, 0, '!')
        expect(markdownOf(editor)).toBe('* a!\n\n_b!_\n')
      },
      { config: (ctx) => ctx.set(remarkStringifyOptionsCtx, { bullet: '-' }) }
    )
  })

  it('still tells the blocks apart with the CJK plugin', async () => {
    // A mark that ends in a fullwidth colon, with text right after it.
    const marked = '**\u7c97\u4f53\uff1a**\u6b63\u6587'
    await withEditor(
      `*   a\n\n${marked}\n\n| ${marked} |\n| - |\n| b |`,
      (editor) => {
        // The plugin has a handler for the root, and it hands the root to
        // the handler that tells the blocks apart. The list keeps its
        // spaces, and the changed blocks have no character reference.
        typeIn(editor, 1, '!')
        typeIn(editor, 2, '!')
        expect(markdownOf(editor)).toBe(
          `*   a\n\n${marked}!\n\n| ${marked}! |\n| ---------- |\n| b          |`
        )
      },
      { plugins: [remarkCjkFriendlyPlugin] }
    )
  })

  // Any remark plugin can take nodes out of the tree. The parser only
  // knows what happened to their text when the plugin says so.
  describe('a remark plugin that takes nodes out of the tree', () => {
    const source = '_a_\n\n---\n\n_b_'
    // A plugin that wants no thematic break in the document.
    const removeRules = (record: boolean) =>
      $remark(`removeRules${record}`, () => () => (tree) => {
        const isRule = (node: { type: string }) => node.type === 'thematicBreak'
        if (record)
          recordDetachedSource(tree, {
            detached: tree.children.filter(isRule).map((node, index) => ({
              from: node.position!.start.offset!,
              to: node.position!.end.offset!,
              id: `rule-${index}`,
            })),
            uses: [],
          })
        tree.children = tree.children.filter((node) => !isRule(node))
      })

    it('keeps the text that the plugin recorded', async () => {
      await withEditor(
        source,
        (editor) => {
          const { ast, blocks, detached } = editor.action(parseMarkdown(source))
          expect(blocks).toHaveLength(2)
          expect(detached).toEqual([{ from: 5, to: 8, id: 'rule-0' }])
          // What the plugin recorded travels with the tree.
          expect(ast?.data).toMatchObject({
            milkdownDetachedSource: {
              detached: [{ from: 5, to: 8, id: 'rule-0' }],
            },
          })

          typeIn(editor, 1, '!')
          expect(markdownOf(editor)).toBe('_a_\n\n---\n\n_b!_')

          // Nothing needs the rule. It goes with the blocks around it.
          typeIn(editor, 0, '!')
          expect(markdownOf(editor)).toBe('_a!_\n\n_b!_\n')
        },
        { plugins: [removeRules(true)] }
      )
    })

    it('cannot tell the blocks apart when the plugin recorded nothing', async () => {
      await withEditor(
        source,
        (editor) => {
          expect(editor.action(parseMarkdown(source)).blocks).toBeNull()
          expect(markdownOf(editor)).toBe(source)

          typeIn(editor, 1, '!')
          expect(markdownOf(editor)).toBe('_a_\n\n_b!_\n')
        },
        { plugins: [removeRules(false)] }
      )
    })
  })

  // The editor adds its root handler with the lowest precedence. Whoever
  // brings a root handler of its own keeps it, with the option on or off.
  describe('a remark plugin with a root handler of its own', () => {
    const ownRoot = $remark(
      'ownRoot',
      () =>
        function () {
          const data = this.data() as { toMarkdownExtensions?: unknown[] }
          data.toMarkdownExtensions ??= []
          data.toMarkdownExtensions.push({
            handlers: {
              root: (
                node: unknown,
                _: unknown,
                state: {
                  containerFlow: (node: unknown, info: unknown) => string
                },
                info: unknown
              ) => `<!-- mine -->\n\n${state.containerFlow(node, info)}`,
            },
          })
        }
    )

    it('still writes the root', async () => {
      await withEditor(
        '- a\n\n_b_',
        (editor) => {
          const { doc } = viewOf(editor).state
          expect(editor.ctx.get(serializerCtx)(doc)).toMatch(/^<!-- mine -->/)

          // The document was not edited, so the source comes back.
          expect(markdownOf(editor)).toBe('- a\n\n_b_')

          // The blocks cannot be told apart with that handler, so the
          // whole document is written, by that handler.
          typeIn(editor, 1, '!')
          expect(markdownOf(editor)).toMatch(/^<!-- mine -->\n\n/)
        },
        { plugins: [ownRoot] }
      )
    })
  })

  it('writes the document when a block cannot be written on its own', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await withEditor(
        `${title}\n\n> quote\n\ntext`,
        (editor) => {
          typeIn(editor, 2, '!')
          expect(markdownOf(editor)).toBe(
            editor.ctx.get(serializerCtx)(viewOf(editor).state.doc)
          )
          expect(warn).toHaveBeenCalledTimes(1)
        },
        {
          config: (ctx) =>
            ctx.update(remarkStringifyOptionsCtx, (options) => ({
              ...options,
              handlers: {
                ...options.handlers,
                // Fails for a quote that is the only block of a document.
                blockquote: (node, parent, state, info) => {
                  if (
                    (parent as { children?: unknown[] }).children?.length === 1
                  )
                    throw new Error('alone')
                  return state.containerFlow(node, info)
                },
              },
            })),
        }
      )
    } finally {
      warn.mockRestore()
    }
  })

  it('does not bring back a removed node that wrote nothing', async () => {
    // A thematic break that this editor reads but does not write.
    const silentRule = $node('hr', () => ({
      group: 'block',
      toDOM: () => ['hr'],
      parseMarkdown: {
        match: ({ type }) => type === 'thematicBreak',
        runner: (state, _node, type) => {
          state.addNode(type)
        },
      },
      toMarkdown: {
        match: (node) => node.type.name === 'hr',
        runner: () => {},
      },
    }))

    await withEditor(
      'one\n\n---\n\nthree\n\nfour',
      (editor) => {
        expect(viewOf(editor).state.doc.child(1).type.name).toBe('hr')
        removeBlock(editor, 1)
        typeIn(editor, 2, '!')

        const output = markdownOf(editor)
        expect(output).not.toContain('---')
        expect(editor.ctx.get(parserCtx)(output).childCount).toBe(3)
      },
      { plugins: [silentRule] }
    )

    // Another node that writes nothing takes the place of the rule. The
    // markdown is the same, and so is the number of such nodes.
    await withEditor(
      'one\n\n---',
      (editor) => {
        expect(markdownOf(editor)).toBe('one\n\n---')
        removeBlock(editor, 1)
        const view = viewOf(editor)
        view.dispatch(
          view.state.tr.insert(
            view.state.doc.content.size,
            view.state.schema.nodes.paragraph!.create()
          )
        )
        expect(view.state.doc.childCount).toBe(2)

        // The paragraph keeps its text, and the rule is gone.
        expect(markdownOf(editor)).toBe('one')
      },
      { plugins: [silentRule] }
    )
  })

  it('tries the other source when a block of one source cannot be written on its own', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await withEditor(
        '> quote\n\ntext',
        (editor) => {
          editor.action(replaceAll(`${title}\n\n${list}`))
          typeIn(editor, 0, '!')
          // The source from before has the quote. The current one is
          // still used.
          expect(markdownOf(editor)).toBe(`# Title!\n\n${list}`)
        },
        {
          config: (ctx) =>
            ctx.update(remarkStringifyOptionsCtx, (options) => ({
              ...options,
              handlers: {
                ...options.handlers,
                blockquote: (node, parent, state, info) => {
                  if (
                    (parent as { children?: unknown[] }).children?.length === 1
                  )
                    throw new Error('alone')
                  return state.containerFlow(node, info)
                },
              },
            })),
        }
      )
    } finally {
      warn.mockRestore()
    }
  })

  it('writes a document after a document that failed to serialize', async () => {
    const failing = $node('failing', () => ({
      group: 'block',
      atom: true,
      toDOM: () => ['hr', { 'data-type': 'failing' }],
      parseMarkdown: {
        match: ({ type }) => type === 'failing',
        runner: (state, _node, type) => {
          state.addNode(type)
        },
      },
      toMarkdown: {
        match: (node) => node.type.name === 'failing',
        runner: () => {
          throw new Error('cannot write')
        },
      },
    }))

    await withEditor(
      `${title}\n\n${list}`,
      (editor) => {
        const view = viewOf(editor)
        const odd = view.state.schema.nodes.failing!.create()
        view.dispatch(view.state.tr.insert(blockPos(editor, 2), odd))
        expect(() => markdownOf(editor)).toThrow('cannot write')
        expect(() => editor.ctx.get(serializerCtx)(view.state.doc)).toThrow()

        removeBlock(editor, 2)
        typeIn(editor, 0, '!')
        // Nothing of the failed runs is in here.
        expect(markdownOf(editor)).toBe(`# Title!\n\n${list}`)
        // One heading and one list, not the blocks of the failed runs.
        const plain = editor.ctx.get(serializerCtx)(view.state.doc)
        expect(editor.ctx.get(parserCtx)(plain).childCount).toBe(2)
      },
      { plugins: [failing] }
    )
  })

  it('asks the parser again when the parser is another one', async () => {
    await withEditor(`${title}\n\n${list}`, (editor) => {
      typeIn(editor, 0, '!')
      expect(markdownOf(editor)).toBe(`# Title!\n\n${list}`)

      // A parser that reads the kept list as another list, so its text
      // no longer reads back as the node it was.
      const parse = editor.ctx.get(parserCtx)
      editor.ctx.set(parserCtx, (text) => parse(text.replace('- a', '- z')))
      expect(markdownOf(editor)).toBe(
        editor.ctx.get(serializerCtx)(viewOf(editor).state.doc)
      )
    })
  })

  it('keeps the attributes of the document when it writes a block on its own', async () => {
    const docWithId = $node('doc', () => ({
      content: 'block+',
      attrs: { documentId: {} },
      parseMarkdown: {
        match: ({ type }) => type === 'root',
        runner: (state, node, type) => {
          state.injectRoot(node, type, { documentId: 'id' })
        },
      },
      toMarkdown: {
        match: (node) => node.type.name === 'doc',
        runner: (state, node) => {
          state.injectRoot('root', node.content)
        },
      },
    }))

    await withEditor(
      `${title}\n\n${list}`,
      (editor) => {
        expect(viewOf(editor).state.doc.attrs.documentId).toBe('id')
        typeIn(editor, 0, '!')
        expect(markdownOf(editor)).toBe(`# Title!\n\n${list}`)
      },
      { plugins: [docWithId] }
    )
  })

  describe('a document whose blocks cannot be told apart', () => {
    it('is written once when a root handler of the user takes over', async () => {
      await withEditor(
        '- a\n\n_b_',
        (editor) => {
          // The first call also writes the document of the source.
          typeIn(editor, 1, '!')
          markdownOf(editor)

          typeIn(editor, 1, '!')
          const written = editor.ctx.get(serializerCtx)(
            viewOf(editor).state.doc
          )
          const stringify = vi.spyOn(editor.ctx.get(remarkCtx), 'stringify')
          try {
            expect(markdownOf(editor)).toBe(written)
            // Once, not once more to look at its blocks.
            expect(stringify).toHaveBeenCalledTimes(1)
          } finally {
            stringify.mockRestore()
          }
        },
        {
          config: (ctx) =>
            ctx.update(remarkStringifyOptionsCtx, (options) => ({
              ...options,
              handlers: {
                ...options.handlers,
                root: (node, _, state, info) => state.containerFlow(node, info),
              },
            })),
        }
      )
    })

    // A node that writes text right into the root. The root then has
    // inline content, and its text cannot be split by block.
    const inlineAtTop = $node('inline_at_top', () => ({
      group: 'block',
      atom: true,
      toDOM: () => ['hr', { 'data-type': 'inline-at-top' }],
      parseMarkdown: {
        match: ({ type }) => type === 'inlineAtTop',
        runner: (state, _node, type) => {
          state.addNode(type)
        },
      },
      toMarkdown: {
        match: (node) => node.type.name === 'inline_at_top',
        runner: (state) => {
          state.addNode('text', undefined, 'inline')
        },
      },
    }))

    it('does not stop the next document from keeping its blocks', async () => {
      const source = `${title}\n\n${list}\n\ntext`

      await withEditor(
        source,
        (editor) => {
          const view = viewOf(editor)
          const odd = view.state.schema.nodes.inline_at_top!.create()
          view.dispatch(view.state.tr.insert(blockPos(editor, 3), odd))
          // This document is written the plain way.
          expect(markdownOf(editor)).toBe(
            editor.ctx.get(serializerCtx)(view.state.doc)
          )

          removeBlock(editor, 3)
          typeIn(editor, 2, '!')
          expect(markdownOf(editor)).toBe(`${source}!`)
        },
        { plugins: [inlineAtTop] }
      )
    })
  })

  describe('a document schema that does not use injectRoot', () => {
    const plainDoc = $node('doc', () => ({
      content: 'block+',
      parseMarkdown: {
        match: ({ type }) => type === 'root',
        runner: (state, node, type) => {
          state.injectRoot(node, type)
        },
      },
      toMarkdown: {
        match: (node) => node.type.name === 'doc',
        runner: (state, node) => {
          state.openNode('root')
          state.next(node.content)
        },
      },
    }))

    it('writes the whole document once it changes', async () => {
      await withEditor(
        '- a\n\n_b_',
        (editor) => {
          const { segments } = SerializerState.createSegmenter(
            editor.ctx.get(schemaCtx),
            editor.ctx.get(remarkCtx)
          )(viewOf(editor).state.doc)
          // The texts are there, but not the nodes they belong to.
          expect(segments?.texts).toHaveLength(2)
          expect(segments?.nodes).toBeNull()

          expect(markdownOf(editor)).toBe('- a\n\n_b_')
          typeIn(editor, 1, '!')
          expect(markdownOf(editor)).toBe(
            editor.ctx.get(serializerCtx)(viewOf(editor).state.doc)
          )
        },
        { plugins: [plainDoc] }
      )
    })
  })

  it('does not look at the blocks of a document that has no source', async () => {
    const segmenter = vi.fn(() => ({ full: '', segments: null }))
    const createSegmenter = vi
      .spyOn(SerializerState, 'createSegmenter')
      .mockReturnValue(segmenter)

    try {
      const json = await withEditor('- a', (editor) =>
        viewOf(editor).state.doc.toJSON()
      )
      segmenter.mockClear()

      const editor = Editor.make()
        .config((ctx) => {
          ctx.set(defaultValueCtx, { type: 'json', value: json })
          ctx.set(preserveSourceCtx, true)
        })
        .use(commonmark)
        .use(gfm)
      await editor.create()
      try {
        expect(markdownOf(editor)).toBe(
          editor.ctx.get(serializerCtx)(viewOf(editor).state.doc)
        )
        expect(segmenter).not.toHaveBeenCalled()
      } finally {
        await editor.destroy().catch(() => {})
      }
    } finally {
      createSegmenter.mockRestore()
    }
  })

  it('says once that it cannot tell the blocks apart, and writes the document', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const createSegmenter = vi
      .spyOn(SerializerState, 'createSegmenter')
      .mockReturnValue(() => {
        throw new Error('remark changed')
      })

    try {
      await withEditor('- a\n\n_b_', (editor) => {
        expect(markdownOf(editor)).toBe('- a\n\n_b_')

        typeIn(editor, 1, '!')
        const written = editor.ctx.get(serializerCtx)(viewOf(editor).state.doc)
        expect(markdownOf(editor)).toBe(written)
        expect(markdownOf(editor)).toBe(written)
        expect(warn).toHaveBeenCalledTimes(1)
      })
    } finally {
      createSegmenter.mockRestore()
      warn.mockRestore()
    }
  })

  // Several editors on one page are common. Nothing they keep is shared.
  it('keeps the blocks of each editor on a page apart', async () => {
    const rest = `${table}\n\n+ x`

    await withEditor(markdown, (first) =>
      withEditor(`Other\n-----\n\n${rest}`, (second) => {
        typeIn(first, 5, '!')
        typeIn(second, 0, '?')

        expect(markdownOf(first)).toBe(`${markdown}!`)
        expect(markdownOf(second)).toBe(`## Other?\n\n${rest}`)
        // The first editor is as it was.
        expect(markdownOf(first)).toBe(`${markdown}!`)
      })
    )
  })

  describe('SerializerState.createSegmenter', () => {
    const segmentsOf = (editor: Editor) =>
      SerializerState.createSegmenter(
        editor.ctx.get(schemaCtx),
        editor.ctx.get(remarkCtx)
      )(viewOf(editor).state.doc).segments

    it('gives the text and the node of each block', async () => {
      await withEditor('- a\n\ntext\n\n> quote\n\n<br />\n', (editor) => {
        const { doc } = viewOf(editor).state
        const { full, texts, separators, nodes } = segmentsOf(editor)!

        expect(full).toBe(editor.ctx.get(serializerCtx)(doc))
        expect(texts).toHaveLength(3)
        expect(texts.slice(1)).toEqual(['text', '> quote'])
        expect(separators).toEqual(['\n\n', '\n\n'])
        expect(
          texts.map((text, at) => text + (separators[at] ?? '\n')).join('')
        ).toBe(full)
        // The empty paragraph at the end wrote nothing, so it has no text.
        expect(doc.childCount).toBe(4)
        expect(nodes).toEqual([doc.child(0), doc.child(1), doc.child(2)])
      })
    })

    it('gives the text that a list has on its own after another list', async () => {
      await withEditor('- a\n\ntext\n\n- b', (editor) => {
        const alone = segmentsOf(editor)!.keys[2]

        removeBlock(editor, 1)
        const { texts, keys } = segmentsOf(editor)!

        // The second list is written with another marker here.
        expect(texts[1]).not.toBe(alone)
        expect(keys[1]).toBe(alone)
      })
    })

    it('writes the keys only when they are read', async () => {
      await withEditor('- a\n\ntext\n\n> quote', (editor) => {
        const remark = editor.ctx.get(remarkCtx)
        const stringify = vi.spyOn(remark, 'stringify')
        try {
          const segments = segmentsOf(editor)!
          // One call for the whole document.
          expect(stringify).toHaveBeenCalledTimes(1)

          expect(segments.keys).toEqual(segments.texts)
          // And one for each block on its own, once.
          expect(stringify).toHaveBeenCalledTimes(4)
          expect(segments.keys).toHaveLength(3)
          expect(stringify).toHaveBeenCalledTimes(4)
        } finally {
          stringify.mockRestore()
        }
      })
    })

    it('gives nothing when the remark instance has another root handler', async () => {
      await withEditor(
        '- a\n\ntext',
        (editor) => {
          expect(segmentsOf(editor)).toBeNull()
          // Without the texts of the blocks, the whole document is
          // written once it changes.
          expect(markdownOf(editor)).toBe('- a\n\ntext')
          typeIn(editor, 1, '!')
          expect(markdownOf(editor)).toBe(
            editor.ctx.get(serializerCtx)(viewOf(editor).state.doc)
          )
        },
        {
          config: (ctx) =>
            ctx.update(remarkStringifyOptionsCtx, (options) => ({
              ...options,
              handlers: {
                ...options.handlers,
                root: (node, _, state, info) => state.containerFlow(node, info),
              },
            })),
        }
      )
    })
  })

  describe('parseMarkdown', () => {
    it('tells where each block is in the text', async () => {
      const source = `\uFEFF${title}\n\n   - a\n   - b\n\n${linked}\n\n${definition}\n`

      await withEditor('', (editor) => {
        const { doc, ast, blocks, detached } = editor.action(
          parseMarkdown(source)
        )
        const text = (range: { from: number; to: number }) =>
          source.slice(range.from, range.to)

        expect(ast?.children).toHaveLength(3)
        expect(doc.childCount).toBe(3)
        expect(blocks?.map((block) => block && text(block))).toEqual([
          title,
          '   - a\n   - b',
          linked,
        ])
        expect(blocks?.map((block) => block?.requires)).toEqual([
          [],
          [],
          ['ref'],
        ])
        expect(detached.map(text)).toEqual([definition])
        expect(detached[0]?.id).toBe('ref')
      })
    })

    it('has no block for an empty text', async () => {
      await withEditor('', (editor) => {
        const { doc, blocks } = editor.action(parseMarkdown('\n'))
        expect(blocks).toEqual([])
        expect(doc.childCount).toBe(1)
      })
    })
  })

  // Whatever the edit, the markdown must load into the same document as
  // what the serializer writes. Both are compared after one more save,
  // because the serializer does not always write text that parses back to
  // itself, for example a paragraph that ends with a space.
  describe('random edits', () => {
    const sources = [
      markdown,
      '- a\n- b\n\n* c\n\n1. d\n2. e\n\n1) f\n\ntext\n===\n\n+ g\n',
      '> quote\n\n```\ncode\n```\n\n    indented\n\n<div>html</div>\n\n---\n\n***\n',
      '[a][x] and [b][y]\n\n[x]: /x\n[y]: /y\n\n![img][x]\n\ntext[^1]\n\n[^1]: note\n',
      'a  \nb\n\n# c #\n\nd\n-\n\n| t |\n|---|\n| 1 |\n\n- [ ] task\n- [x] done\n',
      'one\n\n\n\ntwo\n\n<br />\n\nthree\r\n\r\nfour',
    ]

    it.each(sources)('keeps the document for %j', async (source) => {
      // A small generator, so a failure can be repeated.
      let seed = 7
      const random = (max: number) => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff
        return seed % max
      }

      await withEditor(source, (editor) => {
        const parser = editor.ctx.get(parserCtx)
        const serializer = editor.ctx.get(serializerCtx)
        const normalize = (text: string) => serializer(parser(text))
        let preserved = 0

        for (let step = 0; step < 60; step++) {
          const view = viewOf(editor)
          const count = view.state.doc.childCount
          const at = random(count)
          const action = random(5)

          if (action === 0 && count > 1) removeBlock(editor, at)
          else if (action === 1) insertParagraph(editor, at, `new ${step}`)
          else if (action === 2 && count > 1)
            moveBlock(editor, at, random(count))
          else if (action === 3)
            view.dispatch(
              view.state.tr.insert(
                blockPos(editor, at),
                Fragment.from(view.state.doc.child(at))
              )
            )
          else typeIn(editor, at, 'x')

          const written = serializer(viewOf(editor).state.doc)
          const result = markdownOf(editor)
          expect(normalize(result), `step ${step}: ${result}`).toBe(
            normalize(written)
          )
          if (result !== written) preserved++
        }

        // The edits leave most documents with blocks of the source.
        expect(preserved).toBeGreaterThan(0)
      })
    })
  })
})
