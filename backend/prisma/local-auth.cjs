// Explicit opt-in for the development mailbox. Never replace existing secrets.
require('./local.cjs')
const { appendFileSync, readFileSync } = require('node:fs')
const { randomBytes } = require('node:crypto')
const existing = readFileSync('.env', 'utf8')
if (process.env.NODE_ENV && process.env.NODE_ENV !== 'development')
  throw Error('Local authentication requires development mode')
if (process.env.OTP_PROVIDER && process.env.OTP_PROVIDER !== 'local')
  throw Error('An OTP provider is already configured')
if (process.env.AUTH_SECRET && !/^[0-9a-f]{64}$/i.test(process.env.AUTH_SECRET))
  throw Error('Existing auth secret is invalid')
const defaults = {
  NODE_ENV: 'development',
  OTP_PROVIDER: 'local',
  AUTH_SECRET: randomBytes(32).toString('hex'),
  STUDENT_CONTACT_KEY: randomBytes(32).toString('hex'),
}
const lines = Object.entries(defaults)
  .filter(([key]) => !new RegExp('^\\s*' + key + '\\s*=', 'm').test(existing))
  .map(([key, value]) => key + '=' + value)
if (lines.length) appendFileSync('.env', '\n' + lines.join('\n') + '\n')
console.log('Local authentication configured. Keep backend/.env private.')
