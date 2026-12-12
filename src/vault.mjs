import { spawn } from 'node:child_process'
import { join } from 'node:path'

// Only base64 crosses the pipe. No credential in command arguments or environment.
export function protect(value, decode = false) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') return reject(Error('仅 Windows 支持记住登录'))
    const script = `
      $ErrorActionPreference='Stop'
      Add-Type -AssemblyName System.Security
      $data=[Convert]::FromBase64String([Console]::In.ReadToEnd())
      [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${decode?'Unprotect':'Protect'}($data,$null,'CurrentUser'))
    `
    const proc = spawn(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',script], { windowsHide:true, timeout:10000, stdio:['pipe','pipe','ignore'] })
    let result=''
    proc.stdout.on('data', chunk => { result+=chunk })
    proc.once('error',reject)
    proc.stdin.on('error',reject)
    proc.once('close', code => {
      if (code || !result.trim()) return reject(Error('Windows 登录存储不可用'))
      resolve(decode ? Buffer.from(result.trim(),'base64').toString() : result.trim())
    })
    proc.stdin.end(decode ? value : Buffer.from(value).toString('base64'))
  })
}
