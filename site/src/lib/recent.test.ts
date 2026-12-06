import { describe, expect, it } from 'vitest'

import { fromDataUri } from './recent'

describe('fromDataUri', () => {
  it('reads name, https image and description from a base64 JSON agent URI', () => {
    const file = { name: 'EthGlobal', image: 'https://x.test/a.png', description: 'hi' }
    const uri = `data:application/json;base64,${btoa(JSON.stringify(file))}`
    expect(fromDataUri(uri)).toEqual(file)
  })
  it('drops non-https images and ignores other URIs or bad JSON', () => {
    const uri = `data:application/json;base64,${btoa(JSON.stringify({ name: 'A', image: 'ipfs://x' }))}`
    expect(fromDataUri(uri).image).toBe('')
    expect(fromDataUri('https://x.test/agent.json').name).toBe('')
    expect(fromDataUri('data:application/json;base64,!!!').name).toBe('')
  })
})
