// Runs a command line tool without shell and captures its output: input on stdin, environment without the server's tokens
import { spawn } from 'node:child_process'
import { childEnv } from './child-env.ts'

export interface ProcessResult {
  code: number
  stdout: string
  stderr: string
}

/** The command gave no answer within its timeout and was killed. */
export class ProcessTimeout extends Error {}

/** Runs `cmd`; resolves undefined if it is not installed. */
export function run(
  cmd: string,
  args: string[],
  options: { timeout?: number; input?: string; env?: Record<string, string> } = {},
): Promise<ProcessResult | undefined> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, env: childEnv(options.env) })
    let stdout = ''
    let stderr = ''
    const timer =
      options.timeout &&
      setTimeout(() => {
        child.kill()
        reject(new ProcessTimeout(`${cmd} gave no answer within ${options.timeout! / 1000} s`))
      }, options.timeout)
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (e) => {
      clearTimeout(timer)
      if ((e as { code?: string }).code === 'ENOENT') resolve(undefined)
      else reject(e)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code: code ?? -1, stdout, stderr })
    })
    // A command that exits without reading stdin must not crash the server.
    child.stdin.on('error', () => {})
    child.stdin.end(options.input ?? '')
  })
}
