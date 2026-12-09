// Tour: profile of a result column with the column's statistics in its table, on the demo table `customers` (docs: data/statistics)
export default defineTour({
  id: 'column-profile',
  category: 'data',
  priority: 41,
  steps: () => {
    const { openTab } = useDemo()
    return [
      {
        key: 'header',
        target: () => tourTarget('grid')()?.querySelector('thead'),
        side: 'bottom',
        before: () => openTab('select city, name, email, active from customers;\n', { run: true }),
      },
      {
        key: 'profile',
        target: tourDialog(),
        side: 'left',
        before: async () => {
          runMenuAction('column-profile')
          await waitForElement(tourTarget('profile-table-stats'))
        },
      },
      {
        key: 'table',
        target: tourTarget('profile-table-stats'),
        side: 'left',
        leave: () => runMenuAction('close-dialogs'),
      },
    ]
  },
})
