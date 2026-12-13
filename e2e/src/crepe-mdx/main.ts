import type { MdxComponentSpec } from '@milkdown/crepe/feature/mdx'

import { Crepe, CrepeFeature } from '@milkdown/crepe'
import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'

import { setup } from '../utils'

const Callout: MdxComponentSpec = {
  content: 'block',
  props: { type: { type: 'string', default: 'info' } },
}

const Chart: MdxComponentSpec = {
  content: 'none',
}

setup(async () => {
  const crepe = new Crepe({
    root: '#app',
    features: {
      [CrepeFeature.Mdx]: true,
    },
    featureConfigs: {
      [CrepeFeature.Mdx]: {
        components: { Callout, Chart },
      },
    },
  })
  globalThis.__crepe__ = crepe
  await crepe.create()
  return crepe.editor
}).catch(console.error)
