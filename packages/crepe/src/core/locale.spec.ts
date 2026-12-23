import '@testing-library/jest-dom/vitest'
import { codeBlockConfig } from '@milkdown/kit/component/code-block'
import { diffComponentConfig } from '@milkdown/kit/component/diff'
import { imageBlockConfig } from '@milkdown/kit/component/image-block'
import { inlineImageConfig } from '@milkdown/kit/component/image-inline'
import { linkTooltipConfig } from '@milkdown/kit/component/link-tooltip'
import { tableBlockConfig } from '@milkdown/kit/component/table-block'
import { commandsCtx, editorViewCtx } from '@milkdown/kit/core'
import { startDiffReviewCmd } from '@milkdown/kit/plugin/diff'
import { describe, expect, test, vi } from 'vitest'
import { nextTick } from 'vue'

import { createCrepe } from '../__test__/create-crepe'
import { CrepeFeature } from '../feature'
import {
  AISuggestionsBuilder,
  applyDefaultSuggestions,
} from '../feature/ai/instruction-tooltip/suggestions'
import { getGroups as getSlashGroups } from '../feature/block-edit/menu/config'
import { placeholderConfig } from '../feature/placeholder'
import { type CrepeLocale, defaultLocale, resolveLocale } from './locale'
import { onCrepeLocale, useCrepeLocale } from './slice'

/// A locale that words every key as the key in brackets, so a text
/// tells which key it came from.
const marked = Object.fromEntries(
  Object.keys(defaultLocale).map((key) => [key, `[${key}]`])
) as CrepeLocale

async function create(config: Parameters<typeof createCrepe>[0] = {}) {
  const crepe = createCrepe({
    ...config,
    features: { [CrepeFeature.TopBar]: true, ...config.features },
  })
  await crepe.create()
  await nextTick()
  return crepe
}

describe('resolveLocale', () => {
  test('keeps the English text of a key that is left out or undefined', () => {
    const locale = resolveLocale({
      'format.bold': 'Strong',
      'format.italic': undefined,
    })

    expect(locale['format.bold']).toBe('Strong')
    expect(locale['format.italic']).toBe('Italic')
    expect(locale['format.link']).toBe('Link')
  })

  test('does not change the default locale', () => {
    resolveLocale({ 'format.bold': 'Strong' })

    expect(defaultLocale['format.bold']).toBe('Bold')
  })

  test('the default locale cannot be changed', () => {
    expect(Object.isFrozen(defaultLocale)).toBe(true)
    expect(() => {
      ;(defaultLocale as CrepeLocale)['format.bold'] = 'Strong'
    }).toThrow(TypeError)
    expect(defaultLocale['format.bold']).toBe('Bold')
  })
})

describe('locale', () => {
  test('is English when no locale is given', async () => {
    const crepe = await create()

    expect(useCrepeLocale(crepe.editor.ctx)).toEqual(defaultLocale)
  })

  test('each editor has its own locale', async () => {
    const custom = await create({ locale: { 'format.bold': 'Strong' } })
    const english = await create()

    expect(useCrepeLocale(custom.editor.ctx)['format.bold']).toBe('Strong')
    expect(useCrepeLocale(english.editor.ctx)['format.bold']).toBe('Bold')
  })

  test('words the configs of the components', async () => {
    const { ctx } = (await create({ locale: marked })).editor

    const link = ctx.get(linkTooltipConfig.key)
    expect(link.inputPlaceholder).toBe('[link.placeholder]')
    expect(link.copyLabel).toBe('[link.copy]')
    expect(link.editLabel).toBe('[link.edit]')
    expect(link.removeLabel).toBe('[link.remove]')
    expect(link.confirmLabel).toBe('[common.confirm]')

    const inlineImage = ctx.get(inlineImageConfig.key)
    expect(inlineImage.uploadButton).toBe('[image.upload]')
    expect(inlineImage.uploadPlaceholderText).toBe('[image.pasteLink]')

    const image = ctx.get(imageBlockConfig.key)
    expect(image.uploadButton).toBe('[image.uploadFile]')
    expect(image.uploadPlaceholderText).toBe('[image.pasteLink]')
    expect(image.captionPlaceholderText).toBe('[image.caption]')
    expect(image.confirmButton).toBe('[common.confirm]')

    const code = ctx.get(codeBlockConfig.key)
    expect(code.searchPlaceholder).toBe('[code.searchLanguage]')
    expect(code.noResultText).toBe('[code.noResult]')
    expect(code.noLanguageText).toBe('[code.noLanguage]')
    expect(code.copyText).toBe('[code.copy]')
    expect(code.previewLabel).toBe('[code.preview]')
    expect(code.previewLoading).toBe('[code.previewLoading]')
    expect(code.previewToggleButton(true)).toContain('[code.edit]')
    expect(code.previewToggleButton(false)).toContain('[code.hide]')

    const { renderLabel } = ctx.get(tableBlockConfig.key)
    expect(renderLabel?.('add_row')).toBe('[table.addRow]')
    expect(renderLabel?.('add_col')).toBe('[table.addColumn]')
    expect(renderLabel?.('delete_row')).toBe('[table.deleteRow]')
    expect(renderLabel?.('delete_col')).toBe('[table.deleteColumn]')
    expect(renderLabel?.('align_col_left')).toBe('[table.alignLeft]')
    expect(renderLabel?.('align_col_center')).toBe('[table.alignCenter]')
    expect(renderLabel?.('align_col_right')).toBe('[table.alignRight]')

    expect(ctx.get(placeholderConfig.key).text).toBe('[placeholder.text]')
  })

  test('a text of the locale stays plain where a component takes HTML', async () => {
    const text = 'a <b> & "c"'
    const html = 'a &lt;b&gt; &amp; &quot;c&quot;'
    const { ctx } = (
      await create({
        locale: {
          'common.confirm': text,
          'image.upload': text,
          'image.uploadFile': text,
          'code.edit': text,
          'code.hide': text,
          'code.previewLoading': text,
          'code.copy': text,
        },
      })
    ).editor

    expect(ctx.get(inlineImageConfig.key).uploadButton).toBe(html)
    const image = ctx.get(imageBlockConfig.key)
    expect(image.uploadButton).toBe(html)
    expect(image.confirmButton).toBe(html)
    const code = ctx.get(codeBlockConfig.key)
    expect(code.previewToggleButton(true)).toContain(html)
    expect(code.previewToggleButton(false)).toContain(html)
    expect(code.previewLoading).toBe(html)
    // A text that a component renders as text is not escaped.
    expect(code.copyText).toBe(text)
    expect(ctx.get(linkTooltipConfig.key).confirmLabel).toBe(text)
  })

  test('an option of a feature that takes HTML is kept as HTML', async () => {
    const { ctx } = (
      await create({
        featureConfigs: {
          [CrepeFeature.ImageBlock]: { blockUploadButton: '<b>Upload</b>' },
        },
      })
    ).editor

    expect(ctx.get(imageBlockConfig.key).uploadButton).toBe('<b>Upload</b>')
  })

  test('words the slash menu', async () => {
    const { ctx } = (await create({ locale: marked })).editor
    const { groups } = getSlashGroups(undefined, undefined, ctx)

    expect(groups.map((group) => group.label)).toEqual([
      '[slashMenu.textGroup]',
      '[slashMenu.listGroup]',
      '[slashMenu.advancedGroup]',
    ])
    expect(groups.flatMap((group) => group.items.map((item) => item.label)))
      .toMatchInlineSnapshot(`
        [
          "[slashMenu.text]",
          "[block.heading1]",
          "[block.heading2]",
          "[block.heading3]",
          "[block.heading4]",
          "[block.heading5]",
          "[block.heading6]",
          "[block.quote]",
          "[block.divider]",
          "[slashMenu.bulletList]",
          "[slashMenu.orderedList]",
          "[slashMenu.taskList]",
          "[block.image]",
          "[slashMenu.codeBlock]",
          "[block.table]",
          "[slashMenu.math]",
          "[block.frontmatter]",
        ]
      `)
  })

  test('words the top bar, the heading selector included', async () => {
    const crepe = await create({ locale: marked })
    const topBar = document.querySelector('.milkdown-top-bar')!
    const names = Array.from(topBar.querySelectorAll('[aria-label]')).map(
      (button) => button.getAttribute('aria-label')
    )

    expect(names).toEqual(
      expect.arrayContaining([
        '[format.bold]',
        '[format.inlineCode]',
        '[block.bulletList]',
        '[format.link]',
        '[block.codeBlock]',
        '[block.mathBlock]',
        '[block.divider]',
      ])
    )
    expect(topBar.textContent).toContain('[block.paragraph]')
    await crepe.destroy()
  })

  test('words the diff of the AI feature', async () => {
    const crepe = await create({
      locale: marked,
      features: { [CrepeFeature.AI]: true },
    })
    const diff = crepe.editor.ctx.get(diffComponentConfig.key)

    expect(diff.acceptLabel).toBe('[ai.accept]')
    expect(diff.rejectLabel).toBe('[ai.reject]')
  })

  test('an option of a feature wins over the locale', async () => {
    const crepe = await create({
      locale: marked,
      featureConfigs: {
        [CrepeFeature.LinkTooltip]: { inputPlaceholder: 'URL' },
        [CrepeFeature.Placeholder]: { text: 'Write' },
        [CrepeFeature.BlockEdit]: { textGroup: { h1: { label: 'Title' } } },
      },
    })
    const { ctx } = crepe.editor

    expect(ctx.get(linkTooltipConfig.key).inputPlaceholder).toBe('URL')
    expect(ctx.get(linkTooltipConfig.key).copyLabel).toBe('[link.copy]')
    expect(ctx.get(placeholderConfig.key).text).toBe('Write')
    const { groups } = getSlashGroups(
      undefined,
      { textGroup: { h1: { label: 'Title' } } },
      ctx
    )
    expect(groups[0]?.items[1]?.label).toBe('Title')
  })
})

describe('setLocale', () => {
  const topBarNames = () =>
    Array.from(document.querySelectorAll('.milkdown-top-bar [aria-label]')).map(
      (button) => button.getAttribute('aria-label')
    )

  test('before the creation, sets the texts that the editor starts with', async () => {
    const crepe = createCrepe({ locale: { 'format.bold': 'Strong' } })
    crepe.setLocale(marked)
    await crepe.create()

    expect(useCrepeLocale(crepe.editor.ctx)).toEqual(marked)
  })

  test('takes the place of the locale before it', async () => {
    const crepe = await create({
      locale: { 'format.bold': 'Strong', 'format.italic': 'Slanted' },
    })
    crepe.setLocale({ 'format.bold': 'Heavy' })
    const locale = useCrepeLocale(crepe.editor.ctx)

    expect(locale['format.bold']).toBe('Heavy')
    expect(locale['format.italic']).toBe('Italic')
  })

  test('words the configs of the components again', async () => {
    const crepe = await create()
    const { ctx } = crepe.editor
    crepe.setLocale(marked)

    expect(ctx.get(linkTooltipConfig.key).copyLabel).toBe('[link.copy]')
    expect(ctx.get(inlineImageConfig.key).uploadButton).toBe('[image.upload]')
    expect(ctx.get(imageBlockConfig.key).uploadButton).toBe(
      '[image.uploadFile]'
    )
    expect(ctx.get(codeBlockConfig.key).copyText).toBe('[code.copy]')
    expect(ctx.get(codeBlockConfig.key).previewToggleButton(true)).toContain(
      '[code.edit]'
    )
    expect(ctx.get(tableBlockConfig.key).renderLabel?.('add_row')).toBe(
      '[table.addRow]'
    )
    expect(ctx.get(placeholderConfig.key).text).toBe('[placeholder.text]')
  })

  test('keeps what is not a text in the configs', async () => {
    const onCopyLink = () => {}
    const crepe = await create()
    const { ctx } = crepe.editor
    // The host sets the config itself, after the feature.
    ctx.update(linkTooltipConfig.key, (prev) => ({ ...prev, onCopyLink }))
    const { extensions, languages } = ctx.get(codeBlockConfig.key)
    crepe.setLocale(marked)

    expect(ctx.get(linkTooltipConfig.key).onCopyLink).toBe(onCopyLink)
    expect(ctx.get(codeBlockConfig.key).extensions).toBe(extensions)
    expect(ctx.get(codeBlockConfig.key).languages).toBe(languages)
  })

  test('an option of a feature still wins', async () => {
    const crepe = await create({
      featureConfigs: {
        [CrepeFeature.LinkTooltip]: { inputPlaceholder: 'URL' },
        [CrepeFeature.TopBar]: { boldLabel: 'Strong' },
      },
    })
    crepe.setLocale(marked)
    await nextTick()

    expect(crepe.editor.ctx.get(linkTooltipConfig.key).inputPlaceholder).toBe(
      'URL'
    )
    expect(topBarNames()).toContain('Strong')
    expect(topBarNames()).not.toContain('[format.bold]')
  })

  test('words the top bar again, each time', async () => {
    const crepe = await create()
    expect(topBarNames()).toContain('Bold')

    crepe.setLocale(marked)
    await nextTick()
    expect(topBarNames()).toContain('[format.bold]')
    expect(topBarNames()).not.toContain('Bold')
    expect(document.querySelectorAll('.milkdown-top-bar')).toHaveLength(1)

    crepe.setLocale({ 'format.bold': 'Strong' })
    await nextTick()
    expect(topBarNames()).toContain('Strong')
    expect(topBarNames()).toContain('Italic')
  })

  test('draws the node views again, each time', async () => {
    const crepe = await create({ defaultValue: '![]()' })
    const view = crepe.editor.ctx.get(editorViewCtx)
    const image = () => view.dom.querySelector('.milkdown-image-block')
    const before = image()
    expect(before).toHaveTextContent('Upload file')

    crepe.setLocale(marked)
    await nextTick()
    expect(image()).not.toBe(before)
    expect(image()).toHaveTextContent('[image.uploadFile]')

    const second = image()
    crepe.setLocale({})
    await nextTick()
    expect(image()).not.toBe(second)
    expect(image()).toHaveTextContent('Upload file')
    // The document is the same.
    expect(crepe.getMarkdown()).toBe('![]()\n')
  })

  test('keeps a node view that the host sets between two calls', async () => {
    const crepe = await create({ defaultValue: '![]()' })
    const view = crepe.editor.ctx.get(editorViewCtx)
    crepe.setLocale(marked)
    await nextTick()

    const custom = () => {
      const dom = document.createElement('div')
      dom.className = 'custom-image'
      return { dom }
    }
    view.setProps({
      nodeViews: { ...view.props.nodeViews, 'image-block': custom },
    })
    expect(view.dom.querySelector('.custom-image')).not.toBeNull()

    crepe.setLocale({})
    await nextTick()
    expect(view.dom.querySelector('.custom-image')).not.toBeNull()
    expect(view.dom.querySelector('.milkdown-image-block')).toBeNull()
  })

  test('words the buttons of a diff that is shown', async () => {
    const crepe = await create({
      defaultValue: 'hello',
      features: { [CrepeFeature.AI]: true },
    })
    const view = crepe.editor.ctx.get(editorViewCtx)
    crepe.editor.action((ctx) => {
      ctx.get(commandsCtx).call(startDiffReviewCmd.key, 'goodbye')
    })
    const texts = (name: string) =>
      Array.from(
        view.dom.querySelectorAll(`.milkdown-diff-controls > .${name}`)
      ).map((button) => button.textContent)
    expect(texts('milkdown-diff-accept')).toEqual(['Accept'])
    expect(texts('milkdown-diff-reject')).toEqual(['Reject'])

    crepe.setLocale(marked)

    expect(texts('milkdown-diff-accept')).toEqual(['[ai.accept]'])
    expect(texts('milkdown-diff-reject')).toEqual(['[ai.reject]'])
  })

  test('closes an open slash menu whose filter matches no new text', async () => {
    const crepe = await create()
    const view = crepe.editor.ctx.get(editorViewCtx)
    // jsdom cannot focus the contenteditable element.
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)
    const menu = () => document.body.querySelector('.milkdown-slash-menu')
    view.dispatch(view.state.tr.insertText('/quo'))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(menu()).toHaveAttribute('data-show', 'true')

    crepe.setLocale({ 'block.quote': 'Cite' })
    await nextTick()

    expect(menu()).toHaveAttribute('data-show', 'false')
  })

  test('a feature that fails leaves the others to take the locale', async () => {
    const error = new Error('renderer of the host')
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const crepe = createCrepe({
      defaultValue: '![]()',
      features: { [CrepeFeature.TopBar]: true },
    })
    // One more listener of the locale, as a feature has.
    crepe.editor.config((ctx) => {
      onCrepeLocale(ctx, () => {
        throw error
      })
    })
    await crepe.create()
    await nextTick()
    const view = crepe.editor.ctx.get(editorViewCtx)

    expect(() => crepe.setLocale(marked)).not.toThrow()
    await nextTick()

    expect(logged).toHaveBeenCalledWith(error)
    expect(topBarNames()).toContain('[format.bold]')
    expect(view.dom.querySelector('.milkdown-image-block')).toHaveTextContent(
      '[image.uploadFile]'
    )
    logged.mockRestore()
  })

  test('is kept for the next creation', async () => {
    const crepe = await create()
    crepe.setLocale(marked)
    await crepe.destroy()
    await crepe.create()
    await nextTick()

    expect(useCrepeLocale(crepe.editor.ctx)).toEqual(marked)
    expect(topBarNames()).toContain('[format.bold]')
  })

  test('after the editor is destroyed, sets the texts of the next creation', async () => {
    const crepe = await create()
    await crepe.destroy()

    expect(() => crepe.setLocale(marked)).not.toThrow()
    await crepe.create()
    expect(useCrepeLocale(crepe.editor.ctx)).toEqual(marked)
  })
})

describe('AI suggestions', () => {
  const provider = async function* () {
    yield ''
  }

  const options = () =>
    Array.from(
      document.querySelectorAll('.milkdown-ai-instruction [role="option"]')
    ).map((option) => option.textContent?.trim())

  test('are worded by the locale, and again after setLocale', async () => {
    const crepe = await create({
      locale: marked,
      features: { [CrepeFeature.AI]: true },
      featureConfigs: { [CrepeFeature.AI]: { provider } },
    })
    await nextTick()
    expect(options()).toEqual([
      '[ai.improve]',
      '[ai.fixGrammar]',
      '[ai.shorter]',
      '[ai.longer]',
      '[ai.tone]',
      '[ai.translate]',
    ])

    crepe.setLocale({ 'ai.improve': 'Polish the text' })
    await nextTick()
    expect(options()).toEqual([
      'Polish the text',
      'Fix grammar & spelling',
      'Make shorter',
      'Make longer',
      'Change tone…',
      'Translate…',
    ])
  })

  test('keeps the highlight on the same suggestion', async () => {
    const crepe = await create({
      features: { [CrepeFeature.AI]: true },
      featureConfigs: { [CrepeFeature.AI]: { provider } },
    })
    await nextTick()
    const selected = () =>
      document
        .querySelector('.milkdown-ai-instruction [aria-selected="true"]')
        ?.textContent?.trim()
    const input = document.querySelector<HTMLInputElement>(
      '.milkdown-ai-instruction input'
    )!
    const down = () =>
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
      )
    down()
    down()
    await nextTick()
    expect(selected()).toBe('Make shorter')

    crepe.setLocale({ 'ai.shorter': 'Cut it down' })
    await nextTick()

    expect(selected()).toBe('Cut it down')
  })

  test('goes back to the main list when the open submenu is built away', async () => {
    let withoutTone = false
    const crepe = await create({
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider,
          buildAISuggestions: (builder) => {
            if (withoutTone) builder.removeItem('tone')
          },
        },
      },
    })
    await nextTick()
    const option = (text: string) =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          '.milkdown-ai-instruction [role="option"]'
        )
      ).find((option) => option.textContent?.trim() === text)!
    option('Change tone…').click()
    await nextTick()
    expect(options()).toContain('Professional')

    // The labels change and the submenu is still there: it stays open.
    crepe.setLocale({ 'ai.tone.professional': 'Business' })
    await nextTick()
    expect(options()).toContain('Business')

    withoutTone = true
    crepe.setLocale({})
    await nextTick()
    expect(options()).toEqual([
      'Improve writing',
      'Fix grammar & spelling',
      'Make shorter',
      'Make longer',
      'Translate…',
    ])
  })

  test('keeps the text of the input when the open submenu is built away', async () => {
    let withoutTone = false
    const crepe = await create({
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider,
          buildAISuggestions: (builder) => {
            if (withoutTone) builder.removeItem('tone')
          },
        },
      },
    })
    await nextTick()
    Array.from(
      document.querySelectorAll<HTMLElement>(
        '.milkdown-ai-instruction [role="option"]'
      )
    )
      .find((option) => option.textContent?.trim() === 'Change tone…')!
      .click()
    await nextTick()
    const input = document.querySelector<HTMLInputElement>(
      '.milkdown-ai-instruction input'
    )!
    input.value = 'make it rhyme'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    withoutTone = true
    crepe.setLocale({})
    await nextTick()

    expect(input.value).toBe('make it rhyme')
    // The row that sends the text is the one that Enter runs.
    expect(
      document.querySelector('.milkdown-ai-instruction [aria-selected="true"]')
    ).toHaveTextContent('make it rhyme')
  })

  test('keeps the newer list when the callback of the host sets the locale again', async () => {
    let nested: (() => void) | null = null
    const crepe = await create({
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider,
          buildAISuggestions: () => {
            const run = nested
            nested = null
            run?.()
          },
        },
      },
    })
    await nextTick()

    nested = () =>
      crepe.setLocale({ 'ai.improve': 'Second', 'format.bold': 'Heavy' })
    crepe.setLocale({ 'ai.improve': 'First', 'format.bold': 'Light' })
    await nextTick()

    expect(useCrepeLocale(crepe.editor.ctx)['ai.improve']).toBe('Second')
    expect(options()[0]).toBe('Second')
    // The other features are not left with the older locale either.
    const names = Array.from(
      document.querySelectorAll('.milkdown-top-bar [aria-label]')
    ).map((button) => button.getAttribute('aria-label'))
    expect(names).toContain('Heavy')
    expect(names).not.toContain('Light')
  })
})

describe('applyDefaultSuggestions', () => {
  const build = (locale: CrepeLocale) => {
    const builder = new AISuggestionsBuilder()
    applyDefaultSuggestions(builder, locale)
    return builder.build()
  }
  const prompts = (locale: CrepeLocale) => {
    const { main, submenus } = build(locale)
    return [
      ...main.flatMap((entry) =>
        entry.kind === 'item' ? [entry.item.prompt] : []
      ),
      ...Object.values(submenus).flatMap((submenu) =>
        submenu.items.map(({ item }) => item.prompt)
      ),
    ]
  }

  test('a submenu is found by its own id only', () => {
    // An id that every object with a prototype has a property for.
    const id: string = 'constructor'
    const builder = new AISuggestionsBuilder()
    builder.addSubmenu(id, {
      icon: '',
      label: 'Custom',
      title: 'Custom',
      searchPlaceholder: '',
    })
    expect(builder.build().submenus[id]?.def.label).toBe('Custom')

    builder.removeItem(id)
    expect(builder.build().submenus[id]).toBeUndefined()
  })

  test('the prompts do not depend on the locale', () => {
    expect(prompts(marked)).toEqual(prompts(defaultLocale))
    expect(prompts(marked)).toContain('Rewrite this in a professional tone.')
    expect(prompts(marked)).toContain('Translate this to Chinese (Simplified).')
  })

  test('the label of a translation names the language of the locale', () => {
    const locale = resolveLocale({
      'ai.translatingTo': '{language}: translating',
      'ai.language.french': 'Gallic',
    })
    const french = build(locale).submenus.translate?.items.find(
      ({ id }) => id === 'french'
    )

    expect(french?.item.label).toBe('Gallic')
    expect(french?.item.streamingLabel).toBe('Gallic: translating')
  })
})
