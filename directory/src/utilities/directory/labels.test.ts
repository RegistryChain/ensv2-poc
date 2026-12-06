import { describe, expect, it } from 'vitest'

import { tidyLabel } from './labels'

describe('tidyLabel acronyms', () => {
  it('keeps company-type acronyms upper case', () => {
    expect(tidyLabel('Llc')).toBe('LLC')
    expect(tidyLabel('DAO LLC')).toBe('DAO LLC')
    expect(tidyLabel('LIMITED LIABILITY COMPANY')).toBe('Limited liability company')
  })
})
