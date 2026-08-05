import { Command } from '../../cli/Command.js'
import { execSync } from 'child_process'


async function executeStop(_args: string[]): Promise<void> {

  if (process.platform === 'win32') {
    execSync('powershell -NoProfile "Get-CimInstance Win32_Process -Filter \\"Name=\'node.exe\'\\" | Where-Object { $_.CommandLine -match \'happy\' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"')
  } else {
    execSync('pkill -f "happy"', { stdio: 'ignore' })
  }
  console.log('Happy 进程已停止')

}
import type { Capability } from '../../core/capabilities.js'

export const happyStopCap: Capability = {
  parse: () => null,
  run: (_cfg, args) => executeStop(args),
}
