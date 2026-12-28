import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { entryPoint, shutdown } from './helpers.js'

after(shutdown)

test('index.js exports nothing: the hosting platform only then uses app.listen()', () => {
  assert.deepEqual(Object.keys(entryPoint), [])
})
