// The query history, cut to the limit of the settings: a lowered limit applies before the next query is recorded
export default defineEventHandler(async () => (await getHistory()).slice(0, (await getSettings()).history.limit))
