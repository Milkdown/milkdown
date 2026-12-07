/// A numbering style for the marker of an ordered list item.
export type OrderedListMarker =
  | 'decimal'
  | 'lower-alpha'
  | 'upper-alpha'
  | 'lower-roman'
  | 'upper-roman'

/// The styles that `formatOrderedLabel` cycles through by default:
/// `1.` at the top level, `a.` one level down, `i.` two levels down, then
/// `1.` again.
// Frozen because every editor that does not pass its own markers shares it.
export const defaultOrderedListMarkers: readonly OrderedListMarker[] =
  Object.freeze(['decimal', 'lower-alpha', 'lower-roman'])

function toAlpha(value: number) {
  let result = ''
  let n = value
  while (n > 0) {
    n--
    result = String.fromCharCode(97 + (n % 26)) + result
    n = Math.floor(n / 26)
  }
  return result
}

const romanNumerals: ReadonlyArray<readonly [number, string]> = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
]

function toRoman(value: number) {
  let result = ''
  let n = value
  for (const [amount, numeral] of romanNumerals) {
    while (n >= amount) {
      result += numeral
      n -= amount
    }
  }
  return result
}

function formatNumber(value: number, marker: OrderedListMarker) {
  // Letters and roman numerals have no zero, and roman numerals stop at 3999.
  // Such numbers keep the decimal form.
  switch (marker) {
    case 'lower-alpha':
      return value > 0 ? toAlpha(value) : null
    case 'upper-alpha':
      return value > 0 ? toAlpha(value).toUpperCase() : null
    case 'lower-roman':
      return value > 0 && value < 4000 ? toRoman(value) : null
    case 'upper-roman':
      return value > 0 && value < 4000 ? toRoman(value).toUpperCase() : null
    default:
      return null
  }
}

/// Formats the label of an ordered list item, such as `3.`, with the marker
/// style for its depth. The styles repeat when the depth is greater than the
/// number of styles. A label that does not start with a number is returned
/// unchanged.
///
/// This only changes how the label is displayed. The markdown output keeps
/// the decimal number.
export function formatOrderedLabel(
  label: string,
  depth: number,
  markers: readonly OrderedListMarker[] = defaultOrderedListMarkers
): string {
  if (markers.length === 0) return label
  const marker = markers[(Math.max(depth, 1) - 1) % markers.length]!
  // Decimal labels are shown as they are, so skip the parsing.
  if (marker === 'decimal') return label

  // Labels from imported HTML or JSON can be any string. Match only the
  // leading digits, which takes one pass, and keep the rest as the suffix.
  const digits = /^\d+/.exec(label)?.[0]
  if (!digits) return label
  const value = Number(digits)
  // Very long numbers become Infinity, which toAlpha would loop on forever,
  // and ones past the safe range lose precision. Keep such labels as they are.
  if (!Number.isSafeInteger(value)) return label

  const formatted = formatNumber(value, marker)
  return formatted == null ? label : `${formatted}${label.slice(digits.length)}`
}
