// Removes one snippet; answers with the others
export default defineEventHandler((event) => removeSnippet(getRouterParam(event, 'id')!))
