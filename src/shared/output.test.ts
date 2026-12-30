import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { CLI_TOKEN } from './meta.js'

describe('cli output token replacement', () => {
  let dir: string
  let origJcName: string | undefined
  let origJcConfig: string | undefined

  beforeEach(() => {
    origJcName = process.env.JC_CLI_NAME
    origJcConfig = process.env.JC_CONFIG_PATH
    dir = mkdtempSync(join(tmpdir(), 'jc-output-'))
    delete process.env.JC_CLI_NAME
    process.env.JC_CONFIG_PATH = join(dir, 'config.json')
  })

  afterEach(() => {
    if (origJcName === undefined) delete process.env.JC_CLI_NAME
    else process.env.JC_CLI_NAME = origJcName
    if (origJcConfig === undefined) delete process.env.JC_CONFIG_PATH
    else process.env.JC_CONFIG_PATH = origJcConfig
    rmSync(dir, { recursive: true, force: true })
  })

  it('cliText leaves a string without {cli} untouched', async () => {
    const { cliText } = await import('./output.js')
    expect(cliText('hello world')).toBe('hello world')
  })

  it('cliText replaces {cli} with default name jc', async () => {
    const { cliText } = await import('./output.js')
    expect(cliText('{cli} mgr list')).toBe('jc mgr list')
  })

  it('cliText replaces {cli} with configured alias bb', async () => {
    const store = await import('./config-store.js')
    store.setConfiguredCliName('bb')
    const { cliText } = await import('./output.js')
    expect(cliText('{cli} mgr list')).toBe('bb mgr list')
    expect(cliText('cat r.json | {cli} mgr import')).toBe('cat r.json | bb mgr import')
    expect(cliText('{cli}; {cli} mgr list')).toBe('bb; bb mgr list')
  })

  it('cliText does NOT touch /jc/ paths, env names, or identifiers (no {cli} there)', async () => {
    const store = await import('./config-store.js')
    store.setConfiguredCliName('bb')
    const { cliText } = await import('./output.js')
    // {cli} 不会出现在这些位置——字面替换零误伤，无需正则避让。
    expect(cliText('store in /jc/registry.json')).toBe('store in /jc/registry.json')
    expect(cliText('export JC_REGISTRY_PATH=...')).toBe('export JC_REGISTRY_PATH=...')
    expect(cliText('field jcVersion=0.1')).toBe('field jcVersion=0.1')
  })

  it('cliText handles JC_CLI_NAME env with higher priority than config', async () => {
    const store = await import('./config-store.js')
    store.setConfiguredCliName('bb')
    process.env.JC_CLI_NAME = 'cc'
    const { cliText } = await import('./output.js')
    expect(cliText('{cli} mgr list')).toBe('cc mgr list')
  })

  it('CLI_TOKEN is {cli} (guard: metadata must use this placeholder)', () => {
    expect(CLI_TOKEN).toBe('{cli}')
  })
})

describe('output helpers export shape', () => {
  it('exports getStyledCliName and cliText', async () => {
    const mod = await import('./output.js')
    expect(typeof mod.getStyledCliName).toBe('function')
    expect(typeof mod.cliText).toBe('function')
  })
})
