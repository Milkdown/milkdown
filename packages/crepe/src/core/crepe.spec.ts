import type { Extension } from '@codemirror/state'

import { LanguageDescription } from '@codemirror/language'
import { languages as defaultLanguages } from '@codemirror/language-data'
import { EditorState } from '@codemirror/state'
import { oneDark } from '@codemirror/theme-one-dark'
import { keymap } from '@codemirror/view'
import { codeBlockConfig } from '@milkdown/kit/component/code-block'
import { listItemBlockConfig } from '@milkdown/kit/component/list-item-block'
import { editorViewCtx } from '@milkdown/kit/core'
import { browser } from '@milkdown/kit/prose'
import { TextSelection } from '@milkdown/kit/prose/state'
import { afterEach, describe, expect, test } from 'vitest'

import { codeMirror, setCodeMirrorTheme } from '../feature/code-mirror'
import { CrepeBuilder } from './builder'
import { Crepe } from './crepe'

const editors: CrepeBuilder[] = []

afterEach(async () => {
  await Promise.all(editors.splice(0).map((crepe) => crepe.destroy()))
})

const createCrepe = async (...args: ConstructorParameters<typeof Crepe>) => {
  const crepe = new Crepe(...args)
  editors.push(crepe)
  await crepe.create()
  return crepe
}

test('uses the arrays in featureConfigs instead of merging them with the defaults', async () => {
  const haskell = LanguageDescription.of({
    name: 'Haskell',
    load: () => Promise.reject(new Error('not loaded in this test')),
  })
  const languages = [haskell]
  const theme: Extension[] = []
  const crepe = await createCrepe({
    featureConfigs: {
      [Crepe.Feature.CodeMirror]: { languages, theme },
    },
  })

  const config = crepe.editor.ctx.get(codeBlockConfig.key)
  expect(config.languages).toEqual([haskell])
  expect(config.extensions).toContain(theme)
  expect(config.extensions).not.toContain(oneDark)
  // The arrays passed in are not changed.
  expect(languages).toEqual([haskell])
  expect(theme).toEqual([])
})

test('uses the default theme and languages when they are not given', async () => {
  const crepe = await createCrepe({
    featureConfigs: {
      [Crepe.Feature.CodeMirror]: { searchPlaceholder: 'Find a language' },
    },
  })

  const config = crepe.editor.ctx.get(codeBlockConfig.key)
  expect(config.languages).toEqual(defaultLanguages)
  expect(config.extensions).toContain(oneDark)
  expect(config.searchPlaceholder).toBe('Find a language')
})

test('passes the texts of the code block', async () => {
  const crepe = await createCrepe({
    featureConfigs: {
      [Crepe.Feature.CodeMirror]: {
        noLanguageText: 'Plain text',
        copyText: 'Copy code',
      },
    },
  })

  const config = crepe.editor.ctx.get(codeBlockConfig.key)
  expect(config.noLanguageText).toBe('Plain text')
  expect(config.copyText).toBe('Copy code')
  expect(config.noResultText).toBe('No result')
})

test('an empty text of a code block falls back to its default', async () => {
  // Each of these texts is the only name of its control.
  const crepe = await createCrepe({
    featureConfigs: {
      [Crepe.Feature.CodeMirror]: {
        noLanguageText: '',
        copyText: '',
        previewToggleText: () => '',
      },
    },
  })

  const config = crepe.editor.ctx.get(codeBlockConfig.key)
  expect(config.noLanguageText).toBe('Text')
  expect(config.copyText).toBe('Copy')
  expect(config.previewToggleButton(true)).toMatch(/Edit$/)
})

test('falls back to the default text of a code block with no language', async () => {
  const crepe = await createCrepe({})

  expect(crepe.editor.ctx.get(codeBlockConfig.key).noLanguageText).toBe('Text')
})

const renderOrderedLabel = (crepe: Crepe, depth: number) =>
  crepe.editor.ctx.get(listItemBlockConfig.key).renderLabel({
    label: '2.',
    listType: 'ordered',
    checked: null,
    depth,
  })

test('numbers nested ordered lists with 1. → a. → i. by default', async () => {
  const crepe = await createCrepe({})

  expect([1, 2, 3, 4].map((depth) => renderOrderedLabel(crepe, depth))).toEqual(
    ['2.', 'b.', 'ii.', '2.']
  )
})

test('uses the ordered list markers in the list item config', async () => {
  const crepe = await createCrepe({
    featureConfigs: {
      [Crepe.Feature.ListItem]: { orderedListMarkers: ['decimal'] },
    },
  })

  expect(renderOrderedLabel(crepe, 2)).toBe('2.')
})

test('reads the depth only for ordered items that need it', async () => {
  const readDepth = (
    crepe: Crepe,
    listType: string,
    checked: boolean | null
  ) => {
    let read = false
    crepe.editor.ctx.get(listItemBlockConfig.key).renderLabel({
      label: '2.',
      listType,
      checked,
      get depth() {
        read = true
        return 2
      },
    })
    return read
  }

  const crepe = await createCrepe({})
  expect(readDepth(crepe, 'bullet', null)).toBe(false)
  expect(readDepth(crepe, 'ordered', true)).toBe(false)
  expect(readDepth(crepe, 'ordered', null)).toBe(true)

  const numbersOnly = await createCrepe({
    featureConfigs: {
      [Crepe.Feature.ListItem]: { orderedListMarkers: ['decimal'] },
    },
  })
  expect(readDepth(numbersOnly, 'ordered', null)).toBe(false)
})

describe('accessibility of the editable area', () => {
  test('is a multi-line textbox without a name by default', async () => {
    const crepe = await createCrepe()
    const dom = crepe.editor.ctx.get(editorViewCtx).dom
    expect(dom.getAttribute('role')).toBe('textbox')
    expect(dom.getAttribute('aria-multiline')).toBe('true')
    expect(dom.hasAttribute('aria-label')).toBe(false)
    expect(dom.hasAttribute('aria-labelledby')).toBe(false)
  })

  test('keeps aria-multiline as a default that an override replaces', async () => {
    const crepe = await createCrepe()
    const view = crepe.editor.ctx.get(editorViewCtx)
    view.setProps({ attributes: { 'aria-multiline': 'false' } })
    expect(view.dom.getAttribute('aria-multiline')).toBe('false')
    view.setProps({ attributes: {} })
    expect(view.dom.getAttribute('aria-multiline')).toBe('true')
  })

  test('takes its name from ariaLabel and ariaLabelledBy', async () => {
    const crepe = await createCrepe({
      ariaLabel: 'Bio',
      ariaLabelledBy: 'bio-label',
    })
    const dom = crepe.editor.ctx.get(editorViewCtx).dom
    expect(dom.getAttribute('aria-label')).toBe('Bio')
    expect(dom.getAttribute('aria-labelledby')).toBe('bio-label')
  })
})

describe('tabIndent', () => {
  const codeMirrorBindsTab = (crepe: Crepe) => {
    const state = EditorState.create({
      extensions: crepe.editor.ctx.get(codeBlockConfig.key).extensions,
    })
    return state
      .facet(keymap)
      .flat()
      .some((binding) => binding.key === 'Tab')
  }

  test('code blocks indent with Tab by default', async () => {
    const crepe = await createCrepe()
    expect(codeMirrorBindsTab(crepe)).toBe(true)
  })

  test('code blocks leave Tab to the browser when it is off', async () => {
    const crepe = await createCrepe({ tabIndent: false })
    expect(codeMirrorBindsTab(crepe)).toBe(false)
  })

  function pressKey(crepe: Crepe, key: string, shiftKey = false) {
    const view = crepe.editor.ctx.get(editorViewCtx)
    const event = new KeyboardEvent('keydown', {
      key,
      shiftKey,
      cancelable: true,
    })
    return view.someProp('handleKeyDown', (f) => f(view, event)) ?? false
  }

  function selectEndOf(crepe: Crepe, text: string) {
    const view = crepe.editor.ctx.get(editorViewCtx)
    let pos = -1
    view.state.doc.descendants((node, nodePos) => {
      if (node.isText && node.text === text) pos = nodePos + node.nodeSize
    })
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
    )
  }

  test('Tab indents and nests list items by default', async () => {
    const crepe = await createCrepe({ defaultValue: '* one\n* two\n' })
    selectEndOf(crepe, 'two')
    expect(pressKey(crepe, 'Tab')).toBe(true)
    expect(crepe.getMarkdown()).toBe('* one\n  * two\n')
  })

  test('Tab and Shift-Tab are left to the browser when it is off', async () => {
    const crepe = await createCrepe({
      defaultValue: 'text\n\n* one\n* two\n',
      tabIndent: false,
    })
    selectEndOf(crepe, 'text')
    expect(pressKey(crepe, 'Tab')).toBe(false)
    selectEndOf(crepe, 'two')
    expect(pressKey(crepe, 'Tab')).toBe(false)
    expect(pressKey(crepe, 'Tab', true)).toBe(false)
    expect(crepe.getMarkdown()).toBe('text\n\n* one\n* two\n')

    // The list items still nest with Mod-].
    const view = crepe.editor.ctx.get(editorViewCtx)
    const modKey = { metaKey: browser.mac, ctrlKey: !browser.mac }
    const event = new KeyboardEvent('keydown', {
      key: ']',
      ...modKey,
      cancelable: true,
    })
    expect(view.someProp('handleKeyDown', (f) => f(view, event))).toBe(true)
    expect(crepe.getMarkdown()).toBe('text\n\n* one\n  * two\n')
  })
})

describe('a CodeMirror theme that is a function', () => {
  const light: Extension = []
  const dark: Extension = []
  const themeOf = (name: string | undefined) =>
    name?.endsWith('-dark') ? dark : light

  test('gets the theme of the editor when the editor is created', async () => {
    const names: Array<string | undefined> = []
    const crepe = await createCrepe({
      theme: 'nord-dark',
      featureConfigs: {
        [Crepe.Feature.CodeMirror]: {
          theme: (name) => {
            names.push(name)
            return themeOf(name)
          },
        },
      },
    })

    expect(names).toEqual(['nord-dark'])
    const { extensions } = crepe.editor.ctx.get(codeBlockConfig.key)
    expect(extensions).toContain(dark)
    expect(extensions).not.toContain(light)
  })

  test('gets undefined when the editor has no theme', async () => {
    const names: Array<string | undefined> = []
    await createCrepe({
      featureConfigs: {
        [Crepe.Feature.CodeMirror]: {
          theme: (name) => {
            names.push(name)
            return light
          },
        },
      },
    })

    expect(names).toEqual([undefined])
  })

  test('is called again when the theme is set', async () => {
    const crepe = await createCrepe({
      theme: 'nord',
      featureConfigs: { [Crepe.Feature.CodeMirror]: { theme: themeOf } },
    })
    const { ctx } = crepe.editor
    expect(ctx.get(codeBlockConfig.key).extensions).toContain(light)

    crepe.setTheme('nord-dark')
    expect(ctx.get(codeBlockConfig.key).extensions).toContain(dark)
    expect(ctx.get(codeBlockConfig.key).extensions).not.toContain(light)

    crepe.setTheme(undefined)
    expect(ctx.get(codeBlockConfig.key).extensions).toContain(light)
  })

  test('replaces the theme of setCodeMirrorTheme when the theme is set', async () => {
    const other: Extension = []
    const crepe = await createCrepe({
      theme: 'nord',
      featureConfigs: { [Crepe.Feature.CodeMirror]: { theme: themeOf } },
    })
    const { ctx } = crepe.editor
    crepe.editor.action(setCodeMirrorTheme(other))
    expect(ctx.get(codeBlockConfig.key).extensions).toContain(other)

    crepe.setTheme('nord-dark')
    expect(ctx.get(codeBlockConfig.key).extensions).toContain(dark)
    expect(ctx.get(codeBlockConfig.key).extensions).not.toContain(other)
  })

  test('works with a builder', async () => {
    const crepe = new CrepeBuilder({ theme: 'frame-dark' })
    editors.push(crepe)
    crepe.addFeature(codeMirror, { theme: themeOf })
    await crepe.create()
    const { ctx } = crepe.editor
    expect(ctx.get(codeBlockConfig.key).extensions).toContain(dark)

    crepe.setTheme('frame')
    expect(ctx.get(codeBlockConfig.key).extensions).toContain(light)
  })
})

describe('a CodeMirror theme function that sets the theme again', () => {
  const frame: Extension = []
  const other: Extension = []
  // A function that moves `nord-dark` on to `frame`.
  const movingTheme =
    (crepe: () => CrepeBuilder) => (name: string | undefined) => {
      if (name === 'nord-dark') crepe().setTheme('frame')
      return name === 'frame' ? frame : other
    }

  test('keeps the theme of the newer name at the creation', async () => {
    const crepe: Crepe = new Crepe({
      theme: 'nord-dark',
      featureConfigs: {
        [Crepe.Feature.CodeMirror]: { theme: movingTheme(() => crepe) },
      },
    })
    editors.push(crepe)
    await crepe.create()

    expect(crepe.theme).toBe('frame')
    const { extensions } = crepe.editor.ctx.get(codeBlockConfig.key)
    expect(extensions).toContain(frame)
    expect(extensions).not.toContain(other)
  })

  test('keeps the theme of the newer name after the creation', async () => {
    const crepe: Crepe = await createCrepe({
      theme: 'nord',
      featureConfigs: {
        [Crepe.Feature.CodeMirror]: { theme: movingTheme(() => crepe) },
      },
    })
    crepe.setTheme('nord-dark')

    expect(crepe.theme).toBe('frame')
    const { extensions } = crepe.editor.ctx.get(codeBlockConfig.key)
    expect(extensions).toContain(frame)
    expect(extensions).not.toContain(other)
  })
})

test('a CodeMirror theme function keeps the result of its last call', async () => {
  // The result of the call that started last.
  let latest: Extension | undefined
  let moved = false
  const crepe: Crepe = await createCrepe({
    theme: 'nord',
    featureConfigs: {
      [Crepe.Feature.CodeMirror]: {
        theme: (name) => {
          const result: Extension = []
          latest = result
          // The first call for `nord-dark` moves away and back, so a
          // later call for the same name ends before it.
          if (name === 'nord-dark' && !moved) {
            moved = true
            crepe.setTheme('frame')
            crepe.setTheme('nord-dark')
          }
          return result
        },
      },
    },
  })
  crepe.setTheme('nord-dark')

  expect(crepe.theme).toBe('nord-dark')
  const { extensions } = crepe.editor.ctx.get(codeBlockConfig.key)
  expect(extensions).toContain(latest)
})

test('a CodeMirror theme that is an extension does not follow the theme', async () => {
  const theme: Extension = []
  const crepe = await createCrepe({
    theme: 'nord',
    featureConfigs: { [Crepe.Feature.CodeMirror]: { theme } },
  })
  const { ctx } = crepe.editor
  const { extensions } = ctx.get(codeBlockConfig.key)
  crepe.setTheme('nord-dark')

  expect(ctx.get(codeBlockConfig.key).extensions).toBe(extensions)
  expect(extensions).toContain(theme)
})
