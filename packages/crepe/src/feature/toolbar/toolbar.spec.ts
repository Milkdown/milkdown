import '@testing-library/jest-dom/vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { strongKeymap } from '@milkdown/kit/preset/commonmark'
import { browser } from '@milkdown/kit/prose'
import { TextSelection } from '@milkdown/kit/prose/state'
import { $useKeymap } from '@milkdown/kit/utils'
import { test, expect, describe, vi } from 'vitest'

import type { ToolbarItem } from './config'

import { createCrepe } from '../../__test__/create-crepe'
import { Crepe } from '../../core'
import { CrepeFeature } from '../../feature'
import { formatKeymapShortcut, keymapRef } from '../../utils/keyboard-shortcut'
import { getGroups } from './config'

/// The shortcut strings a built-in should carry, computed the same way the
/// resolver does so assertions hold on whatever platform the tests run on.
function expectedShortcut(raw: string) {
  return formatKeymapShortcut(raw, browser.mac)
}

type Config = Parameters<typeof getGroups>[0]
type Ctx = Parameters<typeof getGroups>[1]

function itemsOf(config: Config, ctx: Ctx) {
  return getGroups(config, ctx).flatMap((group) => group.items)
}

function itemByKey(key: string, config: Config, ctx: Ctx) {
  const item = itemsOf(config, ctx).find((candidate) => candidate.key === key)
  if (!item) throw new Error(`No toolbar item with key ${key}`)
  return item as ToolbarItem & { key: string }
}

/// LaTeX is on by default, so a plain instance is enough to reach that item.
async function ctxWithLatex() {
  const crepe = createCrepe()
  await crepe.create()
  return crepe.editor.ctx
}

/// The AI item only renders when the feature is on *and* a provider is set.
async function ctxWithAI() {
  const crepe = createCrepe({
    features: { [CrepeFeature.AI]: true },
    featureConfigs: {
      [CrepeFeature.AI]: {
        provider: async function* () {
          yield ''
        },
      },
    },
  })
  await crepe.create()
  return crepe.editor.ctx
}

describe('toolbar item labels', () => {
  test('every built-in item ships an accessible name', async () => {
    // Without a label the button exposes no name, because its only child
    // is an SVG. A missing label is an accessibility regression.
    const ctx = await ctxWithLatex()
    for (const item of itemsOf(undefined, ctx)) {
      expect(item.label, `item ${item.key} has no label`).toBeTruthy()
    }
  })

  test('labels default to English', async () => {
    const ctx = await ctxWithLatex()
    expect(itemByKey('bold', undefined, ctx).label).toBe('Bold')
    expect(itemByKey('italic', undefined, ctx).label).toBe('Italic')
    expect(itemByKey('strikethrough', undefined, ctx).label).toBe(
      'Strikethrough'
    )
    expect(itemByKey('code', undefined, ctx).label).toBe('Inline code')
    expect(itemByKey('link', undefined, ctx).label).toBe('Link')
  })

  test('config overrides a label for localization', async () => {
    const ctx = await ctxWithLatex()
    expect(itemByKey('bold', { boldLabel: 'Fett' }, ctx).label).toBe('Fett')
    expect(itemByKey('link', { linkLabel: 'Enlace' }, ctx).label).toBe('Enlace')
  })

  test('the locale words the labels, and an option of the feature wins', async () => {
    const crepe = createCrepe({
      locale: { 'format.bold': 'Strong', 'format.link': 'Hyperlink' },
    })
    await crepe.create()
    const { ctx } = crepe.editor

    expect(itemByKey('bold', undefined, ctx).label).toBe('Strong')
    expect(itemByKey('italic', undefined, ctx).label).toBe('Italic')
    expect(itemByKey('link', { linkLabel: 'URL' }, ctx).label).toBe('URL')
  })

  describe('conditionally rendered items', () => {
    test('the latex item is labelled, and overridable', async () => {
      const ctx = await ctxWithLatex()
      expect(itemByKey('latex', undefined, ctx).label).toBe('Inline math')
      expect(itemByKey('latex', { latexLabel: 'Formel' }, ctx).label).toBe(
        'Formel'
      )
    })

    test('the footnote item is labelled, and overridable', async () => {
      const ctx = await ctxWithLatex()
      expect(itemByKey('footnote', undefined, ctx).label).toBe('Footnote')
      expect(
        itemByKey('footnote', { footnoteLabel: 'Custom footnote' }, ctx).label
      ).toBe('Custom footnote')
    })

    test('the footnote item inserts a footnote after the selection', async () => {
      const crepe = createCrepe({ defaultValue: 'Hello world' })
      await crepe.create()
      const { ctx } = crepe.editor
      const view = ctx.get(editorViewCtx)
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 6))
      )
      itemsOf(undefined, ctx)
        .find((item) => item.key === 'footnote')
        ?.onRun?.(ctx)

      expect(crepe.getMarkdown()).toBe('Hello[^1] world\n\n[^1]: <br />\n')
    })

    test('the ai item is labelled, and overridable', async () => {
      const ctx = await ctxWithAI()
      expect(itemByKey('ai', undefined, ctx).label).toBe('Ask AI')
      expect(itemByKey('ai', { aiLabel: 'KI fragen' }, ctx).label).toBe(
        'KI fragen'
      )
    })

    test('the link item is omitted when LinkTooltip is disabled', async () => {
      const crepe = createCrepe({
        features: { [CrepeFeature.LinkTooltip]: false },
      })
      await crepe.create()
      const keys = itemsOf(undefined, crepe.editor.ctx).map((item) => item.key)
      expect(keys).not.toContain('link')
    })

    test('every item is labelled once latex and ai are present', async () => {
      const ctx = await ctxWithAI()
      const keys = itemsOf(undefined, ctx).map((item) => item.key)
      expect(keys).toContain('latex')
      expect(keys).toContain('ai')
      for (const item of itemsOf(undefined, ctx)) {
        expect(item.label, `item ${item.key} has no label`).toBeTruthy()
      }
    })
  })
})

describe('toolbar item shortcuts', () => {
  test('built-in items derive their shortcut from the keymap', async () => {
    const ctx = await ctxWithLatex()
    const bold = itemByKey('bold', undefined, ctx)
    expect(bold.shortcut).toBe(expectedShortcut('Mod-b').display)
    expect(bold.ariaKeyshortcuts).toBe(expectedShortcut('Mod-b').aria)
    expect(itemByKey('italic', undefined, ctx).ariaKeyshortcuts).toBe(
      expectedShortcut('Mod-i').aria
    )
    expect(itemByKey('code', undefined, ctx).ariaKeyshortcuts).toBe(
      expectedShortcut('Mod-e').aria
    )
    expect(itemByKey('strikethrough', undefined, ctx).ariaKeyshortcuts).toBe(
      expectedShortcut('Mod-Alt-x').aria
    )
  })

  test('a host rebinding flows through — single source of truth', async () => {
    const ctx = await ctxWithLatex()
    ctx.set(strongKeymap.key, { ToggleBold: { shortcuts: ['Mod-Alt-b'] } })
    const bold = itemByKey('bold', undefined, ctx)
    expect(bold.shortcut).toBe(expectedShortcut('Mod-Alt-b').display)
    expect(bold.ariaKeyshortcuts).toBe(expectedShortcut('Mod-Alt-b').aria)
  })

  test('an explicit string overrides the derived one', async () => {
    const ctx = await ctxWithLatex()
    const items = itemsOf(
      {
        buildToolbar: (builder) => {
          builder.addGroup('custom', 'Custom').addItem('override', {
            icon: '<svg />',
            label: 'Override',
            keymap: keymapRef(strongKeymap.key, 'ToggleBold'),
            shortcut: '⌘B',
            ariaKeyshortcuts: 'Meta+B',
            active: () => false,
            onRun: () => {},
          })
        },
      },
      ctx
    )
    const override = items.find((item) => item.key === 'override')
    expect(override?.shortcut).toBe('⌘B')
    expect(override?.ariaKeyshortcuts).toBe('Meta+B')
  })

  test('a custom item can point at a keymap instead of re-spelling it', async () => {
    // The whole reason keymap refs exist: a second UI entry for the same
    // command reuses the one binding rather than hand-writing the string again.
    const ctx = await ctxWithLatex()
    const items = itemsOf(
      {
        buildToolbar: (builder) => {
          builder.addGroup('custom', 'Custom').addItem('bold-again', {
            icon: '<svg />',
            label: 'Bold again',
            keymap: keymapRef(strongKeymap.key, 'ToggleBold'),
            active: () => false,
            onRun: () => {},
          })
        },
      },
      ctx
    )
    const item = items.find((candidate) => candidate.key === 'bold-again')
    expect(item?.ariaKeyshortcuts).toBe(expectedShortcut('Mod-b').aria)
  })

  test('a keymap ref to an uninjected slice is ignored, not thrown', async () => {
    // A custom item may reference a keymap whose plugin this editor never
    // loaded; reading the missing slice must not crash toolbar construction.
    const orphanKeymap = $useKeymap('orphanKeymap', {
      Foo: { shortcuts: 'Mod-j', command: () => () => false },
    })
    const ctx = await ctxWithLatex()
    const items = itemsOf(
      {
        buildToolbar: (builder) => {
          builder.addGroup('custom', 'Custom').addItem('orphan', {
            icon: '<svg />',
            label: 'Orphan',
            keymap: keymapRef(orphanKeymap.key, 'Foo'),
            active: () => false,
            onRun: () => {},
          })
        },
      },
      ctx
    )
    const orphan = items.find((item) => item.key === 'orphan')
    expect(orphan?.shortcut).toBeUndefined()
    expect(orphan?.ariaKeyshortcuts).toBeUndefined()
  })

  test('items with no keymap advertise no shortcut', async () => {
    const ctx = await ctxWithAI()
    for (const key of ['link', 'latex', 'ai']) {
      const item = itemByKey(key, undefined, ctx)
      expect(item.shortcut, `${key} shortcut`).toBeUndefined()
      expect(item.ariaKeyshortcuts, `${key} ariaKeyshortcuts`).toBeUndefined()
    }
  })

  test('display glyphs and the ARIA value are carried separately', async () => {
    // A macOS user reads `⌘⇧H`, which is invalid in
    // `aria-keyshortcuts`. That gap is why the two fields exist.
    const ctx = await ctxWithLatex()
    const items = itemsOf(
      {
        buildToolbar: (builder) => {
          builder.addGroup('custom', 'Custom').addItem('highlight', {
            icon: '<svg />',
            label: 'Highlight',
            shortcut: '⌘⇧H',
            ariaKeyshortcuts: 'Meta+Shift+H',
            active: () => false,
            onRun: () => {},
          })
        },
      },
      ctx
    )

    const highlight = items.find((item) => item.key === 'highlight')
    expect(highlight?.label).toBe('Highlight')
    expect(highlight?.shortcut).toBe('⌘⇧H')
    expect(highlight?.ariaKeyshortcuts).toBe('Meta+Shift+H')
  })
})

describe('toolbar mount', () => {
  function getToolbar() {
    return document.body.querySelector<HTMLElement>('.milkdown-toolbar')
  }

  function wait(ms: number) {
    return new Promise<void>((resolve) => setTimeout(resolve, ms))
  }

  test('is mounted when it is first shown', async () => {
    const crepe = new Crepe({ defaultValue: 'hello world' })
    await crepe.create()
    const view = crepe.editor.ctx.get(editorViewCtx)
    // jsdom cannot focus the contenteditable element.
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)

    view.dispatch(view.state.tr.insertText('!'))
    await wait(50)
    expect(getToolbar()).toHaveAttribute('data-show', 'false')
    expect(getToolbar()).toBeEmptyDOMElement()

    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 6))
    )
    await wait(50)
    expect(getToolbar()).toHaveAttribute('data-show', 'true')
    expect(
      getToolbar()?.querySelector('[data-toolbar-item="bold"]')
    ).not.toBeNull()

    await crepe.destroy()
    expect(getToolbar()).toBeNull()
  })

  test('runs an item from the keyboard, and a pointer press once', async () => {
    const crepe = createCrepe({ defaultValue: 'hello world' })
    await crepe.create()
    const view = crepe.editor.ctx.get(editorViewCtx)
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 6))
    )
    await wait(50)
    const bold = () =>
      getToolbar()!.querySelector<HTMLElement>('[data-toolbar-item="bold"]')!

    // Enter or Space on a focused button fires a click with detail 0.
    bold().dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    expect(crepe.getMarkdown()).toBe('**hello** world\n')

    // A pointer press runs on pointerdown. Its click must not run again.
    bold().dispatchEvent(
      new Event('pointerdown', { bubbles: true, cancelable: true })
    )
    bold().dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })
    )
    expect(crepe.getMarkdown()).toBe('hello world\n')
  })

  test('does not edit from a focused button after the editor turns readonly', async () => {
    const crepe = createCrepe({ defaultValue: 'hello world' })
    await crepe.create()
    const view = crepe.editor.ctx.get(editorViewCtx)
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 6))
    )
    await wait(50)
    const bold = () =>
      getToolbar()!.querySelector<HTMLElement>('[data-toolbar-item="bold"]')!
    expect(bold()).not.toBeNull()

    // Readonly hides the toolbar only after its debounce, so the button
    // is still there.
    crepe.setReadonly(true)
    expect(bold()).not.toBeNull()
    // Each press on its own: a second run would undo the first.
    bold().dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    expect(crepe.getMarkdown()).toBe('hello world\n')
    bold().dispatchEvent(
      new Event('pointerdown', { bubbles: true, cancelable: true })
    )
    expect(crepe.getMarkdown()).toBe('hello world\n')
  })

  test('can be destroyed before it is ever shown', async () => {
    const crepe = new Crepe({ defaultValue: 'hello world' })
    await crepe.create()
    await wait(50)
    expect(getToolbar()).toBeEmptyDOMElement()

    await crepe.destroy()
    expect(getToolbar()).toBeNull()
  })
})
