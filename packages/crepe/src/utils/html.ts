const entities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/// Write a plain text as HTML that shows the same text. A text of the
/// locale is plain: where a component takes HTML, it goes through this
/// first, so `<` and `&` in a translation stay on the screen.
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => entities[char]!)
}
