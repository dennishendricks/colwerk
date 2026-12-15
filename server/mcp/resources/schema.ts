// Resource template colwerk://connections/{connectionId}/schemas/{schema}: tables, columns and foreign keys of a
// schema as Markdown, to put a whole schema into the context at once.
import { MCP_SCHEMA_TABLES } from '#core'

export default defineMcpResource({
  name: 'schema',
  title: 'Schema',
  description:
    "Tables, views, columns and foreign keys of a schema in the connection's own database, as Markdown. Masked " +
    `columns are marked. At most ${MCP_SCHEMA_TABLES} tables are described; a note says when there are more.`,
  uri: 'colwerk://connections/{connectionId}/schemas/{schema}',
  handler: async (uri: URL, variables: Record<string, string>) => {
    const connectionId = variables.connectionId!
    const schema = decodeURIComponent(variables.schema!)
    return audited('resource:schema', connectionId, async () => ({
      contents: [{ uri: uri.toString(), mimeType: 'text/markdown', text: await schemaMarkdown(connectionId, schema) }],
    }))
  },
})
