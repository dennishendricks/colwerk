// Contract of the MCP tools, prompts and resources in server/mcp, checked without build or database (runs in CI):
// names, descriptions, schemas and references between them.
import { test } from 'bun:test'
import { readdir } from 'node:fs/promises'
import { z } from 'zod'
import { assert, assertEquals } from './assert.ts'

// The definitions are Nuxt modules: the `define*` functions are auto-imports (see scripts/docs-data.ts).
const identity = (definition: unknown) => definition
Object.assign(globalThis, { defineMcpTool: identity, defineMcpPrompt: identity, defineMcpResource: identity })

interface Definition {
  name: string
  title?: string
  description: string
  inputSchema?: z.ZodRawShape
  outputSchema?: z.ZodRawShape
  annotations?: { readOnlyHint?: boolean }
  uri?: unknown
  handler: (args: Record<string, string>) => Promise<unknown>
}

async function load(dir: string): Promise<[string, Definition][]> {
  const files = (await readdir(`server/mcp/${dir}`)).filter((f) => f.endsWith('.ts')).sort()
  return Promise.all(
    files.map(
      async (f) => [f.slice(0, -3), (await import(`../server/mcp/${dir}/${f}`)).default] as [string, Definition],
    ),
  )
}

const tools = await load('tools')
const prompts = await load('prompts')
const resources = await load('resources')
const toolNames = new Set(tools.map(([, t]) => t.name))
const inputs = (d: Definition) =>
  (z.toJSONSchema(z.object(d.inputSchema ?? {})) as { properties?: Record<string, { description?: string }> })
    .properties ?? {}

/** Tool names mentioned in a text, e.g. `call list-schemas`: they must exist. */
const mentioned = (text: string) =>
  [...text.matchAll(/\b(?:list|describe|run|open|sample|search|get|explain|check|compare)-[a-z]+\b/g)].map((m) => m[0])

test('mcp contract: tools are named after their file, described and annotated', () => {
  for (const [file, tool] of tools) {
    assertEquals(tool.name, file)
    assert(tool.title, `${file}: title`)
    assert(tool.description.includes('WHEN TO USE'), `${file}: WHEN TO USE`)
    assert(tool.annotations?.readOnlyHint !== undefined, `${file}: readOnlyHint`)
    for (const [name, p] of Object.entries(inputs(tool))) assert(p.description, `${file}: description of ${name}`)
  }
})

test('mcp contract: only open-query is not read-only, and every read-only tool has an output schema', () => {
  assertEquals(
    tools.filter(([, t]) => !t.annotations?.readOnlyHint).map(([f]) => f),
    ['open-query'],
  )
  for (const [file, tool] of tools.filter(([, t]) => t.annotations?.readOnlyHint)) {
    assert(tool.outputSchema, `${file}: outputSchema`)
    z.toJSONSchema(z.object(tool.outputSchema!))
  }
})

test('mcp contract: tools of a connection take a database', () => {
  for (const [file, tool] of tools) {
    const names = Object.keys(inputs(tool))
    if (names.includes('connectionId')) assert(names.includes('database'), `${file}: database`)
  }
})

test('mcp contract: prompts take string arguments and name existing tools', async () => {
  for (const [file, prompt] of prompts) {
    assertEquals(prompt.name, file)
    assert(prompt.description, `${file}: description`)
    const args = Object.fromEntries(Object.keys(prompt.inputSchema ?? {}).map((k) => [k, 'x']))
    for (const [name, p] of Object.entries(inputs(prompt))) {
      assertEquals((p as { type?: string }).type, 'string', `${file}: ${name}`)
    }
    for (const name of mentioned(String(await prompt.handler(args)))) assert(toolNames.has(name), `${file}: ${name}`)
  }
})

test('mcp contract: the server lists every definition', async () => {
  // Through a variable, so that type checking (tsconfig.bun.json) does not follow it into the Nitro sources.
  const index = '../server/mcp/index.ts'
  const { mcpServer } = (await import(index)) as { mcpServer: Record<'tools' | 'prompts' | 'resources', Definition[]> }
  for (const [list, files] of [
    [mcpServer.tools, tools],
    [mcpServer.prompts, prompts],
    [mcpServer.resources, resources],
  ] as const) {
    assertEquals(list.map((d) => d.name).sort(), files.map(([, d]) => d.name).sort())
  }
})

test('mcp contract: descriptions and resources name existing tools', () => {
  for (const [file, d] of [...tools, ...resources]) {
    assert(d.description, `${file}: description`)
    for (const name of mentioned(d.description)) assert(toolNames.has(name), `${file}: ${name}`)
  }
  for (const [file, resource] of resources) assert(resource.uri, `${file}: uri`)
})
