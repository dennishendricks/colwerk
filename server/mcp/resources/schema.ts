// Resource template colwerk://connections/{connectionId}/schemas/{schema}: tables, columns and foreign keys of a
// schema as Markdown, to put a whole schema into the context at once.
import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'

export default defineMcpResource({
  name: 'schema',
  title: 'Schema',
  description:
    "Tables, views, columns and foreign keys of a schema in the connection's own database, as Markdown. Masked columns are marked.",
  uri: new ResourceTemplate('colwerk://connections/{connectionId}/schemas/{schema}', { list: undefined }),
  handler: async (uri: URL, variables: Record<string, string | string[]>) => {
    const connectionId = String(variables.connectionId)
    const schema = decodeURIComponent(String(variables.schema))
    return audited('resource:schema', connectionId, async () => ({
      contents: [{ uri: uri.toString(), mimeType: 'text/markdown', text: await schemaMarkdown(connectionId, schema) }],
    }))
  },
})
