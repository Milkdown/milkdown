import type { MilkdownPlugin } from '@milkdown/ctx'

import { Editor } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { withoutGroups } from '@milkdown/utils'
import { afterEach, describe, expect, it } from 'vitest'

import { gfm } from '..'

describe('the description of an editor', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('has the types of the schema, the commands and the plugins', async () => {
    const editor = await Editor.make().use(commonmark).use(gfm).create()

    const description = editor.describe()
    expect(description.nodes).toEqual(
      expect.arrayContaining(['doc', 'paragraph', 'heading', 'table'])
    )
    expect(description.marks).toEqual(
      expect.arrayContaining(['strong', 'emphasis', 'strike_through'])
    )
    expect(description.commands).toEqual(
      expect.arrayContaining(['WrapInHeading', 'ToggleStrong', 'InsertTable'])
    )
    expect(description.plugins).toContainEqual({
      displayName: 'NodeSchema<heading>',
      package: '@milkdown/preset-commonmark',
      group: 'Heading',
      kind: 'NodeSchema',
      target: 'heading',
    })
    // The plugins of the editor itself are there too.
    expect(description.plugins).toContainEqual(
      expect.objectContaining({
        displayName: 'Schema',
        package: '@milkdown/core',
      })
    )

    await editor.destroy()
  })

  it('needs no inspector and can go through JSON', async () => {
    const editor = await Editor.make().use(commonmark).create()

    const description = editor.describe()
    expect(JSON.parse(JSON.stringify(description))).toEqual(description)

    await editor.destroy()
  })

  it('tells what an editor does not have', async () => {
    const editor = await Editor.make()
      .use(withoutGroups(commonmark, 'Image'))
      .create()

    const description = editor.describe()
    expect(description.nodes).not.toContain('image')
    expect(description.commands).not.toContain('InsertImage')
    expect(description.plugins.map((x) => x.group)).not.toContain('Image')

    await editor.destroy()
  })

  it('leaves out a plugin without metadata', async () => {
    const anonymous: MilkdownPlugin = () => () => {}
    const editor = await Editor.make().use(commonmark).create()
    const count = editor.describe().plugins.length
    await editor.destroy()

    const other = await Editor.make().use(commonmark).use(anonymous).create()
    expect(other.describe().plugins).toHaveLength(count)
    await other.destroy()
  })

  it('throws before the editor is created', () => {
    const editor = Editor.make().use(commonmark)

    expect(() => editor.describe()).toThrow('Context "schema" not found')
  })
})
