import type { InitializeConfig } from 'mermaid'

import { codeBlockConfig } from '@milkdown/kit/component/code-block'

import type { DefineFeature } from '../shared'

import { crepeFeatureConfig, useCrepeFeatures } from '../../core/slice'
import { CrepeFeature } from '../../feature'
import { createMermaidLanguage } from './language'
import { createMermaidRenderer } from './render'

export { createMermaidLanguage } from './language'

export interface MermaidConfig {
  /// The config of Mermaid for each diagram, such as `theme`,
  /// `themeVariables` or `securityLevel`. When it sets no `theme`, the
  /// diagram takes the colors of the Crepe theme.
  mermaidConfig: InitializeConfig
}

export type MermaidFeatureConfig = Partial<MermaidConfig>

/// The language of a code block that is drawn as a diagram.
const isMermaid = (language: string) => language.toLowerCase() === 'mermaid'

export const mermaid: DefineFeature<MermaidFeatureConfig> = (
  editor,
  config
) => {
  editor.config(crepeFeatureConfig(CrepeFeature.Mermaid)).config((ctx) => {
    const flags = useCrepeFeatures(ctx).get()
    if (!flags.includes(CrepeFeature.CodeMirror)) {
      throw new Error('You need to enable CodeMirror to use Mermaid feature')
    }

    const renderer = createMermaidRenderer()

    ctx.update(codeBlockConfig.key, (prev) => ({
      ...prev,
      // The picker lists Mermaid, unless the host gives its own.
      languages: prev.languages.some((language) =>
        language.alias.includes('mermaid')
      )
        ? prev.languages
        : [...prev.languages, createMermaidLanguage()],
      renderPreview: (language, content, applyPreview) => {
        if (isMermaid(language) && content.trim().length > 0) {
          void renderer
            .render(content, config?.mermaidConfig)
            .then(applyPreview)
          return
        }
        return prev.renderPreview(language, content, applyPreview)
      },
    }))
  })
}

// A diagram is a code block, and it is drawn by CodeMirror.
mermaid.requires = ['CodeBlock']
