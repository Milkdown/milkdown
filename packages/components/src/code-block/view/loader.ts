import type { LanguageDescription, LanguageSupport } from '@codemirror/language'

export interface LanguageInfo {
  name: string
  alias: readonly string[]
}

export class LanguageLoader {
  private readonly map: Map<string, LanguageDescription>

  constructor(private languages: LanguageDescription[]) {
    this.map = new Map()

    languages.forEach((language) => {
      language.alias.forEach((alias) => {
        this.map.set(alias, language)
      })
    })
  }

  getAll(): LanguageInfo[] {
    return this.languages.map((language): LanguageInfo => {
      return {
        name: language.name,
        alias: language.alias,
      }
    })
  }

  load(languageName: string): Promise<LanguageSupport | undefined> {
    const language = this.map.get(languageName.toLowerCase())

    if (!language) return Promise.resolve(undefined)

    if (language.support) return Promise.resolve(language.support)

    return language.load()
  }
}
