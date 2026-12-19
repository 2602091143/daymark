window.__ModuleLoader__.load({
  id: 'dsh-skill-dashboard',
  factory(require) {
    const { createElement } = require('react')
    const id = 'dsh-skill-dashboard'

    function Dashboard() {
      return createElement('iframe', {
        title: 'Daymark · 拾光日报',
        src: '/skill-dashboard',
        style: { border: 0, display: 'block', width: '100%', height: '100%', minHeight: '75vh' },
      })
    }

    function Icon({ size = 16 }) {
      return createElement('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true,
      }, createElement('path', {
        d: 'M3 8Q8 8 12 12Q16 8 21 8V19Q16 19 12 22Q8 19 3 19ZM12 12V22M7 7a5 5 0 0 1 10 0',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round',
      }))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: id }, Dashboard))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id, order: 40, label: () => 'Daymark · 拾光日报',
        }, Icon))
      },
    }
  },
})
