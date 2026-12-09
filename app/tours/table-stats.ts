// Tour: column statistics of a demo table from the schema tree, from the catalog or a small sample (docs: data/statistics)
export default defineTour({
  id: 'table-stats',
  category: 'data',
  priority: 42,
  steps: () => {
    const { connect } = useDemo()
    return [
      {
        key: 'menu',
        target: tourTarget('table-customers'),
        side: 'right',
        before: async () => {
          await connect()
          await expandTarget('schema-main')
          await waitForElement(tourTarget('table-customers'))
        },
      },
      {
        key: 'overview',
        target: tourDialog(),
        side: 'bottom',
        before: async () => {
          runMenuAction('table-stats')
          await waitForElement(tourTarget('stats-source'))
        },
      },
      { key: 'source', target: tourTarget('stats-source'), side: 'left', leave: () => runMenuAction('close-dialogs') },
    ]
  },
})
