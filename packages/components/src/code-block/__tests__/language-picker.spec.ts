import { fireEvent, render } from '@testing-library/vue'
import { expect, test, vi } from 'vitest'
import { ref } from 'vue'

import { defaultConfig } from '../config'
import { LanguagePicker } from '../view/components/language-picker'

function renderPicker(language: string) {
  return render(LanguagePicker, {
    props: {
      config: defaultConfig,
      language: ref(language),
      getReadOnly: () => false,
      getAllLanguages: () => [
        { name: 'Python', alias: ['py'] },
        { name: 'JavaScript', alias: ['js'] },
      ],
      setLanguage: vi.fn(),
    },
  })
}

test.each([
  ['JavaScript', ['JavaScript']],
  ['JS', ['JavaScript']],
  ['py', ['Python']],
  ['p', ['JavaScript', 'Python']],
  ['xyz', ['No result']],
] as const)(
  'filters the selected language when searching for "%s"',
  async (query, expected) => {
    const picker = renderPicker('javascript')
    await fireEvent.click(picker.getByRole('button'))
    await fireEvent.update(picker.getByRole('textbox'), query)
    expect(
      picker.queryAllByRole('listitem').map((item) => item.textContent)
    ).toEqual(expected)
  }
)

test('promotes and highlights a language selected by its alias', async () => {
  const picker = renderPicker('JS')
  await fireEvent.click(picker.getByRole('button'))
  const first = picker.getAllByRole('listitem')[0]!
  expect(first.textContent).toBe('JavaScript')
  expect(first.getAttribute('aria-selected')).toBe('true')
  await fireEvent.update(picker.getByRole('textbox'), 'py')
  expect(picker.getByRole('listitem').getAttribute('aria-selected')).toBe(
    'false'
  )
})
