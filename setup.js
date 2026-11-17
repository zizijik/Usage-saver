#!/usr/bin/env node
// usage-saver one-shot setup: node setup.js [install|test|pro|normal|status|uninstall]
const fs = require('fs')
const os = require('os')
const path = require('path')

const MOD = __dirname
const SETTINGS = path.join(os.homedir(), '.claude', 'settings.json')
const DIRS = 'CLAUDE_CODE_PLUGIN_DIRS'
const TUNING = {
  USAGE_SAVER_COMPACT_AT: '100000',
  USAGE_SAVER_CLEAR_AT: '150000',
  USAGE_SAVER_IMAGE_KB: '20',
  USAGE_SAVER_TEXT_KB: '20',
}

const PRO = {
  USAGE_SAVER_COMPACT_AT: '100000',
  USAGE_SAVER_CLEAR_AT: '200000',
  USAGE_SAVER_IMAGE_KB: '100',
  USAGE_SAVER_TEXT_KB: '100',
  USAGE_SAVER_BASH_CHARS: '15000',
  USAGE_SAVER_FETCH_CHARS: '20000',
}
const cmd = process.argv[2] || 'install'
if (!['install', 'test', 'pro', 'normal', 'status', 'uninstall'].includes(cmd)) {
  console.error('usage: node setup.js [install|test|normal|status|uninstall]')
  process.exit(2)
}

let settings = {}
if (fs.existsSync(SETTINGS)) {
  try {
    settings = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'))
  } catch (err) {
    console.error(`settings.json is not valid JSON (${err.message}). Fix it first; nothing was changed.`)
    process.exit(1)
  }
}
settings.env = settings.env || {}
const env = settings.env

const list = () => (env[DIRS] ? String(env[DIRS]).split(path.delimiter).filter(Boolean) : [])
const norm = p => path.resolve(p).toLowerCase()
const isOurs = p => norm(p) === norm(MOD)

if (cmd === 'status') {
  console.log('mod folder      :', MOD)
  console.log('registered      :', list().some(isOurs) ? 'yes' : 'no')
  console.log('settings.json   :', SETTINGS)
  for (const key of Object.keys({ ...TUNING, ...PRO })) console.log(key.padEnd(24), env[key] ?? '(default)')
  console.log('loaded this run :', fs.existsSync(path.join(MOD, '.claude-plugin', 'types')) ? 'yes (types folder exists)' : 'not yet (start a new session)')
  process.exit(0)
}

if (fs.existsSync(SETTINGS)) {
  const backup = `${SETTINGS}.bak`
  if (!fs.existsSync(backup)) fs.copyFileSync(SETTINGS, backup)
}

if (cmd === 'install' || cmd === 'test' || cmd === 'pro') {
  if (!list().some(isOurs)) env[DIRS] = [...list(), MOD].join(path.delimiter)
}
if (cmd === 'test') Object.assign(env, TUNING)
if (cmd === 'pro') Object.assign(env, PRO)
if (cmd === 'normal' || cmd === 'install') for (const key of Object.keys({ ...TUNING, ...PRO })) delete env[key]
if (cmd === 'uninstall') {
  const rest = list().filter(p => !isOurs(p))
  if (rest.length) env[DIRS] = rest.join(path.delimiter)
  else delete env[DIRS]
  for (const key of Object.keys({ ...TUNING, ...PRO })) delete env[key]
}
if (Object.keys(env).length === 0) delete settings.env

fs.writeFileSync(SETTINGS, JSON.stringify(settings, null, 2) + '\n')
JSON.parse(fs.readFileSync(SETTINGS, 'utf8'))

const msg = {
  install: 'installed with normal thresholds (compact 150k, clear 300k, image 150KB, text 200KB)',
  test: 'installed in TEST mode (compact 100k, clear 150k, image 20KB, text 20KB)',
  pro: 'installed with PRO-plan thresholds (compact 100k, clear 200k, image 100KB, text 100KB, bash 15k chars, fetch 20k chars)',
  normal: 'thresholds back to normal',
  uninstall: 'removed from settings.json',
}[cmd]
console.log(`OK: ${msg}`)
console.log('Start a NEW session for it to take effect. Backup: settings.json.bak (first run only).')
