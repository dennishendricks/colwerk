// MCP prompt answer-question: answer from the data with read-only queries, final query opened in the editor
import { z } from 'zod'

export default defineMcpPrompt({
  name: 'answer-question',
  description: 'Answer a question from the data with read-only queries, and open the final query in the editor.',
  inputSchema: {
    connection: z.string().describe('Name of the connection in Colwerk'),
    question: z.string().describe('The question to answer'),
  },
  handler: async ({ connection, question }) =>
    `Answer this question from the data of the Colwerk connection "${connection}": ${question}
Find the connectionId and the SQL dialect with list-connections. Find the relevant tables with search-schema and
describe-table, check queries on large tables with check-query, and run them with run-query; filter and aggregate in
SQL. Answer with the result and the assumptions you made, then open the final query with open-query, with a short
explanation as its description.`,
})
