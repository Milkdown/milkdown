import '@testing-library/jest-dom/vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { describe, expect, test } from 'vitest'
import { nextTick } from 'vue'

import type { Crepe } from '../../core'

import { createCrepe } from '../../__test__/create-crepe'
import { CrepeFeature } from '../index'

function topBarItems(crepe: Crepe) {
  const view = crepe.editor.ctx.get(editorViewCtx)
  const root = view.dom.parentElement!
  return root.querySelectorAll('.milkdown-top-bar .top-bar-item')
}

function createWithTopBar() {
  return createCrepe({ features: { [CrepeFeature.TopBar]: true } })
}

describe('top bar and readonly mode', () => {
  test('show the items in an editable editor', async () => {
    const crepe = createWithTopBar()
    await crepe.create()
    await nextTick()

    expect(topBarItems(crepe).length).toBeGreaterThan(0)
  })

  // A render in readonly mode returned early and lost its subscription.
  test('show the items after a readonly round trip', async () => {
    const crepe = createWithTopBar()
    await crepe.create()
    crepe.setReadonly(true)
    await nextTick()
    expect(topBarItems(crepe)).toHaveLength(0)

    crepe.setReadonly(false)
    await nextTick()

    expect(topBarItems(crepe).length).toBeGreaterThan(0)
  })
})

describe('top bar and optional features', () => {
  function itemKeys(crepe: Crepe) {
    return Array.from(topBarItems(crepe)).map((item) =>
      item.getAttribute('data-top-bar-item')
    )
  }

  test('show the link item when LinkTooltip is enabled', async () => {
    const crepe = createWithTopBar()
    await crepe.create()
    await nextTick()

    expect(itemKeys(crepe)).toContain('link')
  })

  test('omit the link item when LinkTooltip is disabled', async () => {
    const crepe = createCrepe({
      features: {
        [CrepeFeature.TopBar]: true,
        [CrepeFeature.LinkTooltip]: false,
      },
    })
    await crepe.create()
    await nextTick()

    expect(itemKeys(crepe)).not.toContain('link')
  })
})

describe('top bar and the format at the selection', () => {
  // The buttons in the order of the default groups.
  const BOLD = 0
  const CODE = 3
  const BULLET_LIST = 4
  const ORDERED_LIST = 5
  const TASK_LIST = 6

  async function press(crepe: Crepe, index: number) {
    topBarItems(crepe)[index]!.dispatchEvent(
      new Event('pointerdown', { bubbles: true, cancelable: true })
    )
    await nextTick()
  }

  function activeItems(crepe: Crepe) {
    return Array.from(topBarItems(crepe), (item, index) =>
      item.classList.contains('active') ? index : -1
    ).filter((index) => index >= 0)
  }

  test('toggle a list and show which list is active', async () => {
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      defaultValue: 'text',
    })
    await crepe.create()
    await nextTick()
    expect(activeItems(crepe)).toEqual([])

    await press(crepe, BULLET_LIST)
    expect(crepe.getMarkdown()).toBe('* text\n')
    expect(activeItems(crepe)).toEqual([BULLET_LIST])

    // Another list turns the list. It does not nest a list in the list.
    await press(crepe, ORDERED_LIST)
    expect(crepe.getMarkdown()).toBe('1. text\n')
    expect(activeItems(crepe)).toEqual([ORDERED_LIST])

    await press(crepe, TASK_LIST)
    expect(crepe.getMarkdown()).toBe('1. [ ] text\n')
    expect(activeItems(crepe)).toEqual([TASK_LIST])

    await press(crepe, TASK_LIST)
    expect(crepe.getMarkdown()).toBe('text\n')
    expect(activeItems(crepe)).toEqual([])
  })

  test('show a mark that waits for the next character', async () => {
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      defaultValue: 'text',
    })
    await crepe.create()
    await nextTick()

    await press(crepe, BOLD)
    expect(activeItems(crepe)).toEqual([BOLD])

    await press(crepe, CODE)
    expect(activeItems(crepe)).toEqual([CODE])
  })

  test('keep the lines of a block that turns into a code block and back', async () => {
    const crepe = createCrepe({
      features: {
        [CrepeFeature.TopBar]: true,
        // jsdom has no IntersectionObserver, which the CodeMirror view needs.
        // Latex needs the CodeMirror feature.
        [CrepeFeature.CodeMirror]: false,
        [CrepeFeature.Latex]: false,
      },
      defaultValue: 'npm install\nnpm test\\\nnpm run build\n',
    })
    await crepe.create()
    await nextTick()

    const root = crepe.editor.ctx.get(editorViewCtx).dom.parentElement!
    const activate = async (selector: string) => {
      root
        .querySelector(`.milkdown-top-bar ${selector}`)!
        .dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true })
        )
      await nextTick()
    }

    await activate('[data-top-bar-item="code-block"]')
    expect(crepe.getMarkdown()).toBe(
      '```\nnpm install\nnpm test\nnpm run build\n```\n'
    )

    // The first option is the paragraph.
    await activate('.top-bar-heading-button')
    await activate('.top-bar-heading-option')
    expect(crepe.getMarkdown()).toBe(
      'npm install\\\nnpm test\\\nnpm run build\n'
    )
  })
})

describe('top bar and accessibility', () => {
  function itemByKey(crepe: Crepe, key: string) {
    const view = crepe.editor.ctx.get(editorViewCtx)
    const item = view.dom.parentElement!.querySelector<HTMLButtonElement>(
      `.milkdown-top-bar [data-top-bar-item="${key}"]`
    )
    if (!item) throw new Error(`No top bar item with key ${key}`)
    return item
  }

  test('every built-in button has an accessible name', async () => {
    const crepe = createWithTopBar()
    await crepe.create()
    await nextTick()

    const items = Array.from(topBarItems(crepe))
    expect(items.length).toBeGreaterThan(0)
    for (const item of items) {
      expect(item.getAttribute('aria-label')).toBeTruthy()
      expect(item.getAttribute('title')).toBe(item.getAttribute('aria-label'))
    }
    expect(itemByKey(crepe, 'bold')).toHaveAttribute('aria-label', 'Bold')
  })

  test('config overrides a label for localization', async () => {
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      featureConfigs: {
        [CrepeFeature.TopBar]: { boldLabel: 'Strong emphasis' },
      },
    })
    await crepe.create()
    await nextTick()

    expect(itemByKey(crepe, 'bold')).toHaveAttribute(
      'aria-label',
      'Strong emphasis'
    )
  })

  test('a keyboard activation runs the item once', async () => {
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      defaultValue: 'text',
    })
    await crepe.create()
    await nextTick()

    // Enter or Space on a focused button fires a click with detail 0.
    itemByKey(crepe, 'bullet-list').dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    await nextTick()
    expect(crepe.getMarkdown()).toBe('* text\n')
  })

  test('a pointer click runs the item on pointerdown only', async () => {
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      defaultValue: 'text',
    })
    await crepe.create()
    await nextTick()

    const item = itemByKey(crepe, 'bullet-list')
    item.dispatchEvent(
      new Event('pointerdown', { bubbles: true, cancelable: true })
    )
    item.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })
    )
    await nextTick()
    // A second run would toggle the list off again.
    expect(crepe.getMarkdown()).toBe('* text\n')
  })

  test('a disabled item renders as a disabled button and does not run', async () => {
    let runs = 0
    let disabled = true
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      featureConfigs: {
        [CrepeFeature.TopBar]: {
          buildTopBar: (builder) => {
            builder.getGroup('more').addItem('custom', {
              icon: '',
              label: 'Custom',
              active: () => false,
              disabled: () => disabled,
              onRun: () => {
                runs += 1
              },
            })
          },
        },
      },
    })
    await crepe.create()
    await nextTick()

    const item = () => itemByKey(crepe, 'custom')
    expect(item()).toBeDisabled()
    item().dispatchEvent(
      new Event('pointerdown', { bubbles: true, cancelable: true })
    )
    expect(runs).toBe(0)

    disabled = false
    // Any editor update checks the item again.
    const view = crepe.editor.ctx.get(editorViewCtx)
    view.dispatch(view.state.tr)
    await nextTick()
    expect(item()).not.toBeDisabled()
    item().dispatchEvent(
      new Event('pointerdown', { bubbles: true, cancelable: true })
    )
    expect(runs).toBe(1)
  })

  test('a disabled selector cannot open and closes when it is open', async () => {
    let disabled = false
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      featureConfigs: {
        [CrepeFeature.TopBar]: {
          buildTopBar: (builder) => {
            builder
              .getGroup('heading')
              .clear()
              .addItem('custom-selector', {
                icon: '',
                active: () => false,
                disabled: () => disabled,
                selector: {
                  activeLabel: () => 'One',
                  options: [{ label: 'One', onSelect: () => {} }],
                },
              })
          },
        },
      },
    })
    await crepe.create()
    await nextTick()

    const view = crepe.editor.ctx.get(editorViewCtx)
    const root = view.dom.parentElement!
    const toggle = () =>
      root.querySelector<HTMLButtonElement>('.top-bar-heading-button')!
    const dropdown = () => root.querySelector('.top-bar-heading-dropdown')

    toggle().dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    await nextTick()
    expect(dropdown()).not.toBeNull()

    disabled = true
    view.dispatch(view.state.tr)
    await nextTick()
    expect(toggle()).toBeDisabled()
    expect(dropdown()).toBeNull()

    toggle().dispatchEvent(
      new Event('pointerdown', { bubbles: true, cancelable: true })
    )
    await nextTick()
    expect(dropdown()).toBeNull()

    // Enabled again, it stays closed until it is activated.
    disabled = false
    view.dispatch(view.state.tr)
    await nextTick()
    expect(toggle()).not.toBeDisabled()
    expect(dropdown()).toBeNull()
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')

    toggle().dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    await nextTick()
    expect(dropdown()).not.toBeNull()
  })

  test('an option checks the disabled state when it runs', async () => {
    let disabled = false
    let selected = 0
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      featureConfigs: {
        [CrepeFeature.TopBar]: {
          buildTopBar: (builder) => {
            builder
              .getGroup('heading')
              .clear()
              .addItem('custom-selector', {
                icon: '',
                active: () => false,
                disabled: () => disabled,
                selector: {
                  activeLabel: () => 'One',
                  options: [
                    {
                      label: 'One',
                      onSelect: () => {
                        selected += 1
                      },
                    },
                  ],
                },
              })
          },
        },
      },
    })
    await crepe.create()
    await nextTick()

    const root = crepe.editor.ctx.get(editorViewCtx).dom.parentElement!
    root
      .querySelector('.top-bar-heading-button')!
      .dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
      )
    await nextTick()

    // Disabled with no editor update, so the open dropdown is stale.
    disabled = true
    root
      .querySelector('.top-bar-heading-option')!
      .dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
      )
    await nextTick()
    expect(selected).toBe(0)
    expect(root.querySelector('.top-bar-heading-dropdown')).toBeNull()
  })

  test('a button checks the state when it runs', async () => {
    let disabled = false
    let runs = 0
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      featureConfigs: {
        [CrepeFeature.TopBar]: {
          buildTopBar: (builder) => {
            builder
              .getGroup('heading')
              .clear()
              .addItem('custom-button', {
                icon: '',
                label: 'Custom',
                active: () => false,
                disabled: () => disabled,
                onRun: () => {
                  runs += 1
                },
              })
          },
        },
      },
    })
    await crepe.create()
    await nextTick()

    const view = crepe.editor.ctx.get(editorViewCtx)
    const button = view.dom.parentElement!.querySelector(
      '[data-top-bar-item="custom-button"]'
    )!
    const press = () =>
      button.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
      )

    // Disabled with no editor update, so the rendered button is stale.
    disabled = true
    press()
    expect(runs).toBe(0)

    // Readonly before the top bar renders again.
    disabled = false
    view.setProps({ editable: () => false })
    press()
    expect(runs).toBe(0)

    view.setProps({ editable: () => true })
    press()
    expect(runs).toBe(1)
  })

  test('the heading selector opens and selects from the keyboard', async () => {
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      defaultValue: 'text',
    })
    await crepe.create()
    await nextTick()

    const view = crepe.editor.ctx.get(editorViewCtx)
    const root = view.dom.parentElement!
    const toggle = root.querySelector<HTMLButtonElement>(
      '.top-bar-heading-button'
    )!
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    toggle.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    await nextTick()
    expect(toggle).toHaveAttribute('aria-expanded', 'true')

    const options = root.querySelectorAll<HTMLButtonElement>(
      '.top-bar-heading-option'
    )
    options[2]!.focus()
    options[2]!.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    await nextTick()
    expect(crepe.getMarkdown()).toBe('## text\n')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    // The focus does not fall to the page when the dropdown closes.
    expect(document.activeElement).toBe(toggle)
  })

  test('an option keeps the focus where its command moved it', async () => {
    const field = document.createElement('input')
    document.body.append(field)
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      featureConfigs: {
        [CrepeFeature.TopBar]: {
          buildTopBar: (builder) => {
            builder
              .getGroup('heading')
              .clear()
              .addItem('custom-selector', {
                icon: '',
                active: () => false,
                selector: {
                  activeLabel: () => 'One',
                  options: [{ label: 'One', onSelect: () => field.focus() }],
                },
              })
          },
        },
      },
    })
    await crepe.create()
    await nextTick()

    const root = crepe.editor.ctx.get(editorViewCtx).dom.parentElement!
    root
      .querySelector('.top-bar-heading-button')!
      .dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
      )
    await nextTick()
    const option = root.querySelector<HTMLButtonElement>(
      '.top-bar-heading-option'
    )!
    option.focus()
    option.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    await nextTick()
    expect(document.activeElement).toBe(field)
    field.remove()
  })

  test('a button checks its own state when another has its key', async () => {
    let secondDisabled = false
    const runs: string[] = []
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      featureConfigs: {
        [CrepeFeature.TopBar]: {
          buildTopBar: (builder) => {
            builder
              .getGroup('heading')
              .clear()
              .addItem('same', {
                icon: '',
                active: () => false,
                onRun: () => runs.push('first'),
              })
            builder
              .getGroup('formatting')
              .clear()
              .addItem('same', {
                icon: '',
                active: () => false,
                disabled: () => secondDisabled,
                onRun: () => runs.push('second'),
              })
          },
        },
      },
    })
    await crepe.create()
    await nextTick()

    const root = crepe.editor.ctx.get(editorViewCtx).dom.parentElement!
    const buttons = root.querySelectorAll('[data-top-bar-item="same"]')
    expect(buttons).toHaveLength(2)
    // Disabled with no editor update, so the rendered button is stale.
    secondDisabled = true
    buttons[1]!.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    buttons[0]!.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    expect(runs).toEqual(['first'])
  })

  test('a disabled selector closes when another item has its key', async () => {
    let disabled = false
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      featureConfigs: {
        [CrepeFeature.TopBar]: {
          buildTopBar: (builder) => {
            builder
              .getGroup('heading')
              .clear()
              .addItem('same', {
                icon: '',
                active: () => false,
                onRun: () => {},
              })
            builder
              .getGroup('formatting')
              .clear()
              .addItem('same', {
                icon: '',
                active: () => false,
                disabled: () => disabled,
                selector: {
                  activeLabel: () => 'One',
                  options: [{ label: 'One', onSelect: () => {} }],
                },
              })
          },
        },
      },
    })
    await crepe.create()
    await nextTick()

    const view = crepe.editor.ctx.get(editorViewCtx)
    const root = view.dom.parentElement!
    const toggle = root.querySelector<HTMLButtonElement>(
      '.top-bar-heading-button'
    )!
    toggle.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    await nextTick()
    expect(toggle).toHaveAttribute('aria-expanded', 'true')

    // Disabled, then enabled again: it stays closed.
    const update = () => view.dispatch(view.state.tr)
    disabled = true
    update()
    await nextTick()
    disabled = false
    update()
    await nextTick()
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
  })

  test('an option gives the focus back in a shadow root', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const shadow = host.attachShadow({ mode: 'open' })
    const mount = document.createElement('div')
    shadow.append(mount)
    const crepe = createCrepe({
      root: mount,
      features: { [CrepeFeature.TopBar]: true },
      defaultValue: 'text',
    })
    await crepe.create()
    await nextTick()

    const toggle = shadow.querySelector<HTMLButtonElement>(
      '.top-bar-heading-button'
    )!
    toggle.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    await nextTick()
    const option = shadow.querySelectorAll<HTMLButtonElement>(
      '.top-bar-heading-option'
    )[2]!
    option.focus()
    expect(shadow.activeElement).toBe(option)
    option.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    await nextTick()
    expect(crepe.getMarkdown()).toBe('## text\n')
    expect(shadow.activeElement).toBe(toggle)
    host.remove()
  })

  test('Escape closes the heading selector', async () => {
    const crepe = createWithTopBar()
    await crepe.create()
    await nextTick()

    const view = crepe.editor.ctx.get(editorViewCtx)
    const root = view.dom.parentElement!
    const toggle = root.querySelector<HTMLButtonElement>(
      '.top-bar-heading-button'
    )!
    toggle.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    await nextTick()
    const option = root.querySelector<HTMLButtonElement>(
      '.top-bar-heading-option'
    )!
    option.focus()
    option.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      })
    )
    await nextTick()
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(root.querySelector('.top-bar-heading-dropdown')).toBeNull()
    expect(document.activeElement).toBe(toggle)
  })
})
