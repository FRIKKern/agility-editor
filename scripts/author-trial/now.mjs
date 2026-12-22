// The stories the next run plays. First look: what is on the screen, and does a double-click, a menu and a paste work.
export const stories = {
  arrive: {
    async play(me) {
      await me.open('/');
      await me.see('first look');
      await me.see('whole page', { full: true });
    },
  },
  'arrive-phone': {
    width: 390,
    async play(me) {
      await me.open('/');
      await me.see('first look');
      await me.see('whole page', { full: true });
    },
  },
};
