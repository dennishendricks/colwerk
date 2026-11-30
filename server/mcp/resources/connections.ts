// Resource colwerk://connections: the connections configured in Colwerk, without connecting to them.
export default defineMcpResource({
  name: 'connections',
  title: 'Connections',
  description: 'The database connections configured in Colwerk with id, name, folder, dialect and database.',
  uri: 'colwerk://connections',
  handler: async (uri: URL) =>
    audited('resource:connections', undefined, async () => ({
      contents: [
        {
          uri: uri.toString(),
          mimeType: 'application/json',
          text: JSON.stringify(
            (await store.list()).map((c) => ({
              connectionId: c.id,
              name: c.name,
              folder: c.folder ?? null,
              dialect: c.dialect,
              database: c.database ?? c.file ?? null,
              readOnly: c.readOnly === true,
            })),
          ),
        },
      ],
    })),
})
