import { Crepe, CrepeFeature } from '@milkdown/crepe'
import '@milkdown/crepe/theme/common/style.css'

import { setup } from '../utils'

// The query of the URL sets the options that the constructor of Crepe
// reads:
//
// - `codeMirror=off` turns off the CodeMirror feature. The source of the
//   frontmatter is then a plain `pre`. The LaTeX feature needs CodeMirror,
//   so it goes off too.
// - `theme=dark` loads the dark frame theme in place of the light one.
//
// A test can set the first document with `__defaultMarkdown__` in an init
// script, so that the history starts with it.
const params = new URLSearchParams(window.location.search)

async function loadTheme() {
  if (params.get('theme') === 'dark')
    await import('@milkdown/crepe/theme/frame-dark.css')
  else await import('@milkdown/crepe/theme/frame.css')
}

const codeMirror = params.get('codeMirror') !== 'off'

setup(async () => {
  await loadTheme()
  const crepe = new Crepe({
    root: '#app',
    defaultValue: globalThis.__defaultMarkdown__ ?? '',
    features: {
      [CrepeFeature.CodeMirror]: codeMirror,
      [CrepeFeature.Latex]: codeMirror,
      [CrepeFeature.TopBar]: true,
    },
  })
  globalThis.__crepe__ = crepe
  await crepe.create()
  return crepe.editor
}).catch(console.error)
