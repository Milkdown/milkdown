import type { Meta, StoryObj } from '@storybook/html'

import { Crepe, type CrepeThemeName } from '@milkdown/crepe'
import classicDark from '@milkdown/crepe/theme/classic-dark.css?inline'
import classic from '@milkdown/crepe/theme/classic.css?inline'
import all from '@milkdown/crepe/theme/common/style.css?inline'
import frameDark from '@milkdown/crepe/theme/frame-dark.css?inline'
import frame from '@milkdown/crepe/theme/frame.css?inline'
import nordDark from '@milkdown/crepe/theme/nord-dark.css?inline'
import nord from '@milkdown/crepe/theme/nord.css?inline'
import { basicDark, basicLight } from '@uiw/codemirror-theme-basic'

import { wrapInShadow } from '../utils/shadow'

// The content has a code block, so that the switch of the CodeMirror
// theme shows too.
const content = `# Theme switch

Pick a theme above. Only the \`data-crepe-theme\` attribute of the editor changes.

\`\`\`ts
crepe.setTheme('nord-dark')
\`\`\`

> The code block follows the theme of the editor.

- [x] Load every theme file
- [ ] Set the theme with \`setTheme\`
`

const themes: CrepeThemeName[] = [
  'classic',
  'classic-dark',
  'nord',
  'nord-dark',
  'frame',
  'frame-dark',
]

const barStyle = `
.theme-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 16px;
}
.theme-bar button {
  padding: 6px 12px;
  border: 1px solid #d1d5db;
  border-radius: 4px;
  background: #ffffff;
  color: #1f2937;
  cursor: pointer;
  font-size: 13px;
}
.theme-bar button[aria-pressed='true'] {
  background: #2563eb;
  border-color: #1d4ed8;
  color: #ffffff;
}
`

interface Args {
  theme: CrepeThemeName
}

const meta: Meta<Args> = {
  title: 'Crepe/Theme Switch',
  argTypes: {
    theme: {
      options: themes,
      control: { type: 'select' },
      description: 'The theme that the editor is created with.',
    },
  },
}

export default meta

type Story = StoryObj<Args>

export const ThemeSwitch: Story = {
  render: (args) => {
    // All the themes are loaded. The attribute of the container selects
    // one of them, so the order of the sheets does not matter.
    const { wrapper, root, shadow } = wrapInShadow([
      all,
      classic,
      classicDark,
      nord,
      nordDark,
      frame,
      frameDark,
      barStyle,
    ])

    const crepe = new Crepe({
      root: wrapper,
      defaultValue: content,
      theme: args.theme,
      featureConfigs: {
        [Crepe.Feature.CodeMirror]: {
          // The code blocks follow the theme of the editor.
          theme: (name) => (name?.endsWith('-dark') ? basicDark : basicLight),
        },
      },
    })

    const bar = document.createElement('div')
    bar.className = 'theme-bar'
    bar.setAttribute('role', 'group')
    bar.setAttribute('aria-label', 'Theme')
    const buttons = themes.map((name) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = name
      button.addEventListener('click', () => {
        crepe.setTheme(name)
        update()
      })
      return button
    })
    const update = () => {
      buttons.forEach((button) => {
        button.setAttribute(
          'aria-pressed',
          String(button.textContent === crepe.theme)
        )
      })
    }
    update()
    bar.append(...buttons)
    shadow.insertBefore(bar, wrapper)

    void crepe.create().catch(console.error)
    return root
  },
  args: {
    theme: 'nord',
  },
}
