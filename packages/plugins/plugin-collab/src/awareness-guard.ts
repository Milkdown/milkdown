import type { Doc, RelativePosition } from 'yjs'

import {
  createAbsolutePositionFromRelativePosition,
  createRelativePositionFromJSON,
} from 'yjs'

type AwarenessFilter = (
  currentClientId: number,
  userClientId: number,
  state: any
) => boolean

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/// `y-prosemirror` and the DOM make a text of the name and the color. This
/// throws for an object such as `{ toString: null }`.
function isTextLike(value: unknown): boolean {
  try {
    String(value)
    return true
  } catch {
    return false
  }
}

/// Read a relative position that another client wrote, for example in the
/// awareness. Return `null` when Yjs cannot read it, or when it is not in
/// `doc`, for example because its content did not arrive yet.
///
/// Use it before Yjs resolves the position. Yjs adds a root type to the
/// document for each root name that it does not know, and keeps a clock
/// that is not an integer, which then gives a position that is not one.
export function readPeerPosition(
  value: unknown,
  doc: Doc
): RelativePosition | null {
  if (!isObject(value)) return null
  try {
    const position = createRelativePositionFromJSON(value)
    const { item, type, tname } = position
    if (tname != null && !doc.share.has(tname)) return null
    for (const id of [item, type])
      if (id && !Number.isInteger(id.clock)) return null
    // It throws for the other values that are not valid.
    return createAbsolutePositionFromRelativePosition(position, doc)
      ? position
      : null
  } catch {
    return null
  }
}

/// Make the awareness filter of the cursor plugin. It leaves out a peer
/// whose state is not valid, then asks `filter`.
///
/// Another client writes this state. `y-prosemirror` throws for a `user` or
/// a `cursor` that it cannot read, also while the editor applies a remote
/// change. The editor then does not get the change, and its next update
/// removes the change from the shared document.
export function guardAwareness(
  getDoc: () => Doc | null | undefined,
  filter: AwarenessFilter = (current, client) => current !== client
): AwarenessFilter {
  return (current, client, state) => {
    if (!isObject(state)) return false
    const { user, cursor } = state
    if (user != null) {
      if (!isObject(user)) return false
      if (!isTextLike(user.name) || !isTextLike(user.color)) return false
    }
    if (cursor != null) {
      const doc = getDoc()
      if (!doc || !isObject(cursor)) return false
      if (!readPeerPosition(cursor.anchor, doc)) return false
      if (!readPeerPosition(cursor.head, doc)) return false
    }
    return filter(current, client, state)
  }
}
