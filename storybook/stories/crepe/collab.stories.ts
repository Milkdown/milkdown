import type { Meta, StoryObj } from '@storybook/html'

import { Crepe } from '@milkdown/crepe'
import { collab } from '@milkdown/crepe/feature/collab'
import classic from '@milkdown/crepe/theme/classic.css?inline'
import collabStyle from '@milkdown/crepe/theme/common/collab.css?inline'
import all from '@milkdown/crepe/theme/common/style.css?inline'
import { markdownToFragment } from '@milkdown/kit/plugin/collab'
import { createYjsCommentStore } from '@milkdown/kit/plugin/collab-comment'
import { Awareness } from 'y-protocols/awareness'
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs'

import { wrapInShadow } from '../utils/shadow'
import { createBroadcastProvider } from './collab/broadcast-provider'
import { getSession } from './collab/session'

interface Args {
  /// The tabs with the same room share one document.
  room: string
}

const meta: Meta<Args> = {
  title: 'Crepe/Collab',
  argTypes: {
    room: {
      control: { type: 'text' },
      description:
        'The tabs of this browser with the same room share one document.',
    },
  },
}

export default meta

const content = `# A shared document

Open this story in a second tab of the same browser. Each tab is one user, with a name and a color.

Type in one tab, and see the text and the cursor in the other tab.

Select some text and use the comment button of the toolbar. The other tab shows the comment on the same text. A click on the marked text opens the thread.
`

const panelStyle = `
.collab-panel {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  margin-bottom: 12px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  font: 13px/1.4 system-ui, sans-serif;
  color: #1f2937;
}
.collab-panel .user {
  padding: 2px 8px;
  border-radius: 10px;
  color: #fff;
}
.collab-panel .user.self {
  outline: 2px solid #1f2937;
}
`

/// The editor of the story that is on the page. Storybook renders the
/// story again when an arg changes, and the page has one story.
let dispose: (() => void) | undefined

function render({ room }: Args) {
  dispose?.()
  dispose = undefined

  const { wrapper, root, shadow } = wrapInShadow([
    all,
    classic,
    collabStyle,
    panelStyle,
  ])
  const panel = document.createElement('div')
  panel.className = 'collab-panel'
  shadow.insertBefore(panel, wrapper)

  const session = getSession()
  const doc = new Doc()
  const awareness = new Awareness(doc)
  const store = createYjsCommentStore(doc.getMap('comments'))
  const fragment = doc.getXmlFragment('prosemirror')

  const crepe = new Crepe({
    root: wrapper,
    features: { [Crepe.Feature.Comment]: true },
    featureConfigs: {
      [Crepe.Feature.Comment]: {
        store,
        author: { id: session.id, name: session.name },
      },
    },
  })
  crepe.addFeature(collab, {
    fragment,
    awareness,
    user: { name: session.name, color: session.color },
  })

  /// Show the room and the users that are in it.
  const showUsers = () => {
    const label = document.createElement('span')
    label.textContent = `Room "${room}":`
    const users = [...awareness.getStates()].map(([client, state]) => {
      const user = state.user as { name?: string; color?: string } | undefined
      const item = document.createElement('span')
      item.className = client === doc.clientID ? 'user self' : 'user'
      item.textContent = user?.name ?? 'Unknown'
      item.style.background = user?.color ?? '#6b7280'
      return item
    })
    panel.replaceChildren(label, ...users)
  }
  awareness.on('change', showUsers)

  let disposed = false
  let provider: ReturnType<typeof createBroadcastProvider> | undefined
  const leave = () => provider?.destroy()
  dispose = () => {
    disposed = true
    window.removeEventListener('pagehide', leave)
    leave()
    awareness.off('change', showUsers)
    store.destroy()
    void crepe.destroy()
  }

  void crepe
    .create()
    .then(() => {
      if (disposed) return
      // Each tab puts the same start content in its document, from a
      // document with a fixed client ID. Yjs gives the content the same
      // identities in each tab, so two tabs that start at the same time
      // do not get the content two times.
      const seed = new Doc()
      seed.clientID = 1
      crepe.editor.action(
        markdownToFragment(content, seed.getXmlFragment('prosemirror'))
      )
      applyUpdate(doc, encodeStateAsUpdate(seed))
      seed.destroy()

      provider = createBroadcastProvider(room, doc, awareness)
      window.addEventListener('pagehide', leave)
      showUsers()
      root.dataset.ready = 'true'
    })
    .catch(console.error)

  return root
}

type Story = StoryObj<Args>

/// Open the story in two tabs of one browser to see two users.
export const Default: Story = {
  render,
  args: { room: 'demo' },
}
