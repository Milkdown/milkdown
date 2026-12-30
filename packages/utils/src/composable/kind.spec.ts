import type { MilkdownPlugin } from '@milkdown/ctx'

import { InputRule } from '@milkdown/prose/inputrules'
import { Plugin } from '@milkdown/prose/state'
import { describe, expect, it } from 'vitest'

import {
  $command,
  $commandAsync,
  $ctx,
  $inputRule,
  $mark,
  $markAttr,
  $markSchema,
  $node,
  $nodeAttr,
  $nodeSchema,
  $pasteRule,
  $prose,
  $proseAsync,
  $remark,
  $shortcut,
  $useKeymap,
  $view,
  PluginKind,
  withMeta,
} from '.'

describe('the metadata that a composable gives', () => {
  it('has the kind and the key of a plugin with a key', () => {
    expect($ctx(0, 'count').meta).toEqual({
      displayName: 'Ctx<count>',
      kind: PluginKind.Ctx,
      target: 'count',
    })
    expect($command('Bold', () => () => () => true).meta).toEqual({
      displayName: 'Command<Bold>',
      kind: PluginKind.Command,
      target: 'Bold',
    })
    expect(
      $commandAsync('Load', async () => () => () => true).meta
    ).toMatchObject({ kind: PluginKind.Command, target: 'Load' })
  })

  it('has only the kind of a plugin without a key', () => {
    const inputRule = $inputRule(() => new InputRule(/x$/, 'y'))
    expect(inputRule.meta).toEqual({
      displayName: 'InputRule',
      kind: PluginKind.InputRule,
    })
    expect($prose(() => new Plugin({})).meta?.kind).toBe(PluginKind.Prose)
    expect($proseAsync(async () => new Plugin({})).meta?.kind).toBe(
      PluginKind.Prose
    )
    expect($pasteRule(() => ({ run: (slice) => slice })).meta?.kind).toBe(
      PluginKind.PasteRule
    )
    expect($shortcut(() => ({})).meta?.kind).toBe(PluginKind.Shortcut)
  })

  it('has the name of the type in the schema as the target of a node', () => {
    const [ctx, node] = $nodeSchema('code_block', () => ({}) as never)
    expect(node.meta).toEqual({
      displayName: 'NodeSchema<code_block>',
      kind: PluginKind.NodeSchema,
      target: 'code_block',
    })
    expect(ctx.meta).toMatchObject({
      kind: PluginKind.NodeSchemaCtx,
      target: 'code_block',
    })

    const [markCtx, mark] = $markSchema('strong', () => ({}) as never)
    expect(mark.meta).toMatchObject({
      kind: PluginKind.MarkSchema,
      target: 'strong',
    })
    expect(markCtx.meta).toMatchObject({
      kind: PluginKind.MarkSchemaCtx,
      target: 'strong',
    })
  })

  it('tells the view of a node from the view of a mark', () => {
    const node = $node('image', () => ({}) as never)
    const mark = $mark('link', () => ({}) as never)

    expect($view(node, () => () => ({}) as never).meta).toMatchObject({
      kind: PluginKind.NodeView,
      target: 'image',
    })
    expect($view(mark, () => () => ({}) as never).meta).toMatchObject({
      kind: PluginKind.MarkView,
      target: 'link',
    })
  })

  it('has a kind for each plugin of a composed composable', () => {
    expect($nodeAttr('heading').meta).toMatchObject({
      kind: PluginKind.Attr,
      target: 'heading',
    })
    expect($markAttr('link').meta).toMatchObject({
      kind: PluginKind.Attr,
      target: 'link',
    })

    const [options, remark] = $remark('remarkEmoji', () => () => () => {})
    expect(options.meta).toMatchObject({
      kind: PluginKind.RemarkConfig,
      target: 'remarkEmoji',
    })
    expect(remark.meta).toMatchObject({
      kind: PluginKind.Remark,
      target: 'remarkEmoji',
    })

    const [keys, keymap] = $useKeymap('heading', {})
    expect(keys.meta).toMatchObject({
      kind: PluginKind.KeymapCtx,
      target: 'heading',
    })
    expect(keymap.meta).toMatchObject({
      kind: PluginKind.Keymap,
      target: 'heading',
    })
  })
})

describe('withMeta', () => {
  it('keeps the kind and makes the name from the target and the label', () => {
    const plugin = $prose(() => new Plugin({}))
    withMeta(plugin, { package: 'pkg', target: 'slash', label: 'MENU' })

    expect(plugin.meta).toEqual({
      displayName: 'Prose<slash>|MENU',
      kind: PluginKind.Prose,
      package: 'pkg',
      target: 'slash',
      label: 'MENU',
    })
  })

  it('keeps a name that is given', () => {
    const plugin = $command('Bold', () => () => () => true)
    withMeta(plugin, { displayName: 'Command<toggleBold>' })

    expect(plugin.meta).toMatchObject({
      displayName: 'Command<toggleBold>',
      target: 'Bold',
    })
  })

  it('keeps the name of a plugin that has no kind', () => {
    const plugin: MilkdownPlugin = () => () => {}
    withMeta(plugin, { displayName: 'Custom' })
    withMeta(plugin, { group: 'Group' })

    expect(plugin.meta).toEqual({ displayName: 'Custom', group: 'Group' })
  })

  it('throws for a plugin that has no kind and no name', () => {
    expect(() => withMeta(() => () => {}, { package: 'pkg' })).toThrow(
      'needs a displayName'
    )
  })
})
