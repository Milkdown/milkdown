import { gemoji } from 'gemoji'

/// An emoji with the name of its shortcode.
export interface EmojiSuggestion {
  /// The emoji character.
  emoji: string
  /// The name of the shortcode, without the colons.
  name: string
}

/// Find the emoji for a keyword, such as the text after a `:`. It searches
/// the names and the tags of the emoji, which are in English. So `happy`
/// finds 😄, whose name is `smile`.
///
/// The name that is the keyword is first. Then come the names that start
/// with it, the names that have it in another place, and the emoji that
/// have it only in a tag. Each emoji is in the result once.
export function searchEmoji(keyword: string): EmojiSuggestion[] {
  const text = keyword.trim().toLowerCase()
  if (!text) return []

  const fits: Array<(name: string) => boolean> = [
    (name) => name === text,
    (name) => name.startsWith(text),
    (name) => name.includes(text),
  ]
  const names = fits.map((): EmojiSuggestion[] => [])
  const tags: EmojiSuggestion[] = []
  for (const item of gemoji) {
    const { emoji } = item
    const rank = fits.findIndex((fit) => item.names.some(fit))
    if (rank >= 0)
      names[rank]!.push({ emoji, name: item.names.find(fits[rank]!)! })
    else if (item.tags.some((tag) => tag.includes(text)))
      tags.push({ emoji, name: item.names[0]! })
  }
  return [...names.flat(), ...tags]
}
