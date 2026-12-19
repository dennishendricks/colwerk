// Saves snippets: new ones are added, those with the id (or the name and dialect) of a stored one replace it; answers
// with all snippets
import { sqlDialects } from '#core'
import { z } from 'zod'

const snippetsBody = z.object({
  snippets: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().trim().min(1, 'name is required'),
      description: z.string().optional(),
      sql: z.string(),
      dialect: z.enum(Object.keys(sqlDialects) as [keyof typeof sqlDialects]).optional(),
    }),
  ),
})

export default defineEventHandler(async (event) => {
  const { snippets } = await readBodyWith(event, snippetsBody)
  return saveSnippets(snippets)
})
