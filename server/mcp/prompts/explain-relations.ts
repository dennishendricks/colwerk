// MCP prompt explain-relations: join paths of a schema
import { z } from 'zod'

export default defineMcpPrompt({
  name: 'explain-relations',
  description: 'Join paths between the tables of a schema, from its foreign keys.',
  inputSchema: {
    connection: z.string().describe('Name of the connection in Colwerk'),
    schema: z.string().describe('Schema to explain'),
    tables: z.string().optional().describe('Comma-separated tables to focus on; defaults to all'),
  },
  handler: async ({ connection, schema, tables }) =>
    `Explain how the tables of schema "${schema}" in the Colwerk connection "${connection}" are related${
      tables ? `, focusing on ${tables}` : ''
    }.
Find the connectionId with list-connections, then call list-relations for the schema and describe-table for tables
whose relations are not declared as foreign keys. Show the join paths as a list (table.column -> table.column) and
point out tables without primary key or without any relation.`,
})
