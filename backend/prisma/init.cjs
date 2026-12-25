const { existsSync, writeFileSync } = require('node:fs')
const { randomBytes } = require('node:crypto')

const root = '.env'
const backend = 'backend/.env'
if (existsSync(root) && existsSync(backend)) {
  console.log('Keeping existing local configuration.')
} else if (existsSync(root) || existsSync(backend)) {
  throw new Error('Partial configuration. Follow docs/DATABASE.md to complete the missing file.')
} else {
  const password = randomBytes(32).toString('hex')
  const options = { flag: 'wx', mode: 0o600 }
  writeFileSync(root, `POSTGRES_PASSWORD=${password}\nPOSTGRES_PORT=5433\n`, options)
  writeFileSync(backend, `HOST=127.0.0.1\nPORT=4000\nDATABASE_URL=postgresql://ambition:${password}@127.0.0.1:5433/ambition_dev\n`, options)
  console.log('Created local configuration. Keep both .env files private.')
}
