/// The user of one tab. A reload of the tab keeps the user.
export interface Session {
  id: string
  name: string
  color: string
}

const names = ['Ada', 'Brook', 'Cyrus', 'Dana', 'Eli', 'Fern', 'Gus', 'Hana']
const colors = [
  '#5e81ac',
  '#bf616a',
  '#a3be8c',
  '#b48ead',
  '#d08770',
  '#88c0d0',
  '#ebcb8b',
  '#8fbcbb',
]

const storageKey = 'milkdown-storybook-collab-session'

/// Get the user of this tab. The first call makes a user with a random
/// name and color, and keeps it in the session storage of the tab.
export function getSession(): Session {
  try {
    const stored = sessionStorage.getItem(storageKey)
    if (stored) return JSON.parse(stored) as Session
  } catch {
    // The storage is not available, or its value is not valid.
  }
  const index = Math.floor(Math.random() * names.length)
  const number = Math.floor(Math.random() * 90) + 10
  const session: Session = {
    id: `${Date.now().toString(36)}-${number}`,
    name: `${names[index]} ${number}`,
    color: colors[index]!,
  }
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(session))
  } catch {
    // The user lives only as long as the page.
  }
  return session
}
