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
        d: 'M4 19V5m0 14h16M9 15v-4m5 4V7m5 8v-6',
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
