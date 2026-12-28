/// The user of an editor, as the peers see it.
export interface CollabUser {
  /// The name in the label of the cursor.
  name: string
  /// The color of the cursor and the selection, as `#rrggbb`.
  color: string
}

const DEFAULT_COLOR = '#ffa500'
const MAX_NAME_LENGTH = 100

/// The name and the color of a peer. They come from the awareness, so
/// another client wrote them. Only a color in the form `#rrggbb` goes into
/// a style.
export function peerOf(user: unknown): CollabUser {
  const { name, color } = (user ?? {}) as Partial<Record<string, unknown>>
  return {
    name: typeof name === 'string' ? name.slice(0, MAX_NAME_LENGTH) : '',
    color:
      typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)
        ? color
        : DEFAULT_COLOR,
  }
}

/// The style that gives the color of a peer to the theme.
export const colorStyle = (color: string) => `--milkdown-collab-color: ${color}`
