import { fireEvent, render } from '@testing-library/vue'
import { expect, test, vi } from 'vitest'
import { ref } from 'vue'

import { defaultConfig } from '../config'
import { LanguagePicker } from '../view/components/language-picker'

test.each([
  ['JavaScript', ['JavaScript']],
  ['JS', ['JavaScript']],
  ['py', ['Python']],
  ['p', ['JavaScript', 'Python']],
  ['xyz', ['No result']],
] as const)(
  'filters the selected language when searching for "%s"',
  async (query, expected) => {
    const picker = render(LanguagePicker, {
      props: {
        config: defaultConfig,
        language: ref('javascript'),
        getReadOnly: () => false,
        getAllLanguages: () => [
          { name: 'Python', alias: ['py'] },
          { name: 'JavaScript', alias: ['js'] },
        ],
        setLanguage: vi.fn(),
      },
    })

    await fireEvent.click(picker.getByRole('button'))
    await fireEvent.update(picker.getByRole('textbox'), query)
    expect(
      picker.queryAllByRole('listitem').map((item) => item.textContent)
    ).toEqual(expected)
  }
)
