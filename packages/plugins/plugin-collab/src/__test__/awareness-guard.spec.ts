import { expect, it, onTestFinished } from 'vitest'
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
} from 'y-protocols/awareness'
import {
  applyUpdate,
  createRelativePositionFromTypeIndex,
  Doc,
  encodeStateAsUpdate,
  XmlText,
} from 'yjs'

import { readPeerPosition } from '../awareness-guard'
import {
  createAwareness,
  createEditor,
  serviceOf,
  textOf,
  viewOf,
} from './test-utils'

const ID = { client: 1, clock: 0 }
const ROOT = { tname: 'prosemirror' }
const ROOT_CURSOR = { anchor: ROOT, head: ROOT }

it.each([
  ['a user that is a text', { user: 'Eve', cursor: null }],
  [
    'a user that is a text, with a cursor',
    {
      user: 'Eve',
      cursor: ROOT_CURSOR,
    },
  ],
  ['a cursor with no positions', { cursor: { anchor: {}, head: {} } }],
  ['a cursor that is not an object', { cursor: true }],
  [
    'a position with a wrong id',
    { cursor: { anchor: { item: 'x' }, head: { item: ID } } },
  ],
  ...['color', 'name'].map((field): [string, object] => [
    `a ${field} that has no text`,
    { user: { [field]: { toString: null } }, cursor: ROOT_CURSOR },
  ]),
])('keeps the changes of the peers with %s', async (_, state) => {
  const [docA, docB] = [new Doc(), new Doc()]
  const a = await createEditor()
  const b = await createEditor()
  onTestFinished(async () => {
    await Promise.all([a.destroy(), b.destroy()])
  })
  const awareness = createAwareness(docB)
  serviceOf(a).bindDoc(docA).applyTemplate('Hello').connect()
  applyUpdate(docB, encodeStateAsUpdate(docA))
  // The filter of the host does not turn the guard off.
  serviceOf(b)
    .bindDoc(docB)
    .setAwareness(awareness)
    .setOptions({ yCursorOpts: { awarenessStateFilter: () => true } })
    .connect()

  const eve = new Awareness(new Doc())
  onTestFinished(() => eve.destroy())
  eve.setLocalState(state)
  applyAwarenessUpdate(awareness, encodeAwarenessUpdate(eve, [eve.clientID]), 0)

  const type = (editor: typeof a, text: string) =>
    viewOf(editor).dispatch(viewOf(editor).state.tr.insertText(text, 1))
  type(a, 'A')
  applyUpdate(docB, encodeStateAsUpdate(docA))
  expect(textOf(b)).toBe('AHello')
  type(b, 'B')
  applyUpdate(docA, encodeStateAsUpdate(docB))
  expect(textOf(a)).toBe('BAHello')
})

it('reads only a position that is in the document', () => {
  const doc = new Doc()
  onTestFinished(() => doc.destroy())
  const text = new XmlText('Hello')
  doc.getXmlFragment('prosemirror').insert(0, [text])
  const at = createRelativePositionFromTypeIndex(text, 2)
  const json = JSON.parse(JSON.stringify(at))
  expect(readPeerPosition(json, doc)).toEqual(at)
  expect(readPeerPosition(ROOT, doc)).not.toBeNull()

  const { client, clock } = json.item
  const half = { client, clock: clock + 0.5 }
  expect(readPeerPosition({ item: half }, doc)).toBeNull()
  expect(readPeerPosition({ type: half }, doc)).toBeNull()
  // The content did not arrive yet.
  expect(readPeerPosition({ item: { client, clock: 99 } }, doc)).toBeNull()
  expect(readPeerPosition({ tname: 'other' }, doc)).toBeNull()
  // Yjs adds a root type when it resolves a name that it does not know.
  expect([...doc.share.keys()]).toEqual(['prosemirror'])
})
