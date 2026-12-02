import { Container } from '@milkdown/ctx'
import { computeDocDiff } from '@milkdown/prose'
import { Schema } from '@milkdown/prose/model'
import { describe, expect, it } from 'vitest'

import { diffConfig } from '../diff-config'

describe('diffConfig', () => {
  const listSchema = new Schema({
    nodes: {
      doc: { content: 'block+' },
      paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
      bullet_list: {
        group: 'block',
        content: 'list_item+',
        attrs: { marker: { default: null } },
        toDOM: () => ['ul', 0],
      },
      ordered_list: {
        group: 'block',
        content: 'list_item+',
        attrs: { delimiter: { default: null } },
        toDOM: () => ['ol', 0],
      },
      list_item: { content: 'paragraph+', toDOM: () => ['li', 0] },
      text: { group: 'inline' },
    },
  })

  const item = (value: string) =>
    listSchema.node('list_item', null, [
      listSchema.node('paragraph', null, [listSchema.text(value)]),
    ])
  const lists = (marker: string | null, delimiter: string | null) =>
    listSchema.node('doc', null, [
      listSchema.node('bullet_list', { marker }, [item('a')]),
      listSchema.node('ordered_list', { delimiter }, [item('b')]),
    ])

  it('leaves the marker of a list out of the diff by default', () => {
    const { ignoreAttrs } = diffConfig.key
      .create(new Container().sliceMap)
      .get()

    for (const before of [lists(null, null), lists('*', '.')]) {
      const after = lists('-', ')')
      // The marker is an attribute like any other without the config.
      expect(computeDocDiff(before, after)).not.toHaveLength(0)
      expect(computeDocDiff(before, after, { ignoreAttrs })).toHaveLength(0)
    }
  })
})
