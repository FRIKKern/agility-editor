// Round three, first run: look around as someone who has never laid out a page here.
const look = async (me) => { await me.open('/'); await me.wait(800); };
export const stories = {
  'what-is-there': { play: async (me) => {
    await look(me);
    await me.see('the page I get', { full: true });
    await me.click('+ Block');
    await me.wait(400);
    await me.see('what I can add');
    await me.key('Escape');
    await me.click('Start with a shape', { any: true, dx: -200 });
    await me.wait(400);
    await me.see('a text chosen', { full: true });
    await me.click('Layout');
    await me.wait(400);
    await me.see('layout opened', { full: true });
    await me.click('Return to the top', { any: true, dx: -90 });
    await me.wait(400);
    await me.see('the button chosen');
    await me.click('Grid guides');
    await me.wait(400);
    await me.see('grid guides', { full: true });
    await me.click('More');
    await me.wait(300);
    await me.see('more');
  } },
  'every-ready-part': { play: async (me) => {
    for (const name of ['Add Hero', 'Add Split feature', 'Add Callout card', 'Add Metric strip', 'Add Form group',
      'Image']) {
      await look(me);
      await me.click('A study in simple shapes.', { any: true });
      await me.click('+ Block');
      await me.click(name);
      await me.wait(900);
      await me.notes(name);
      await me.layout(name);
      await me.see(name, { full: true });
      await me.click('More');
      await me.click('Reset');
      await me.wait(900);
      await me.see(`after ${name} and Reset`);
      if (await me.where('Reset page')) await me.click('Reset page');
      await me.wait(900);
    }
  } },
  'side-by-side-by-hand': { play: async (me) => {
    await look(me);
    await me.click('+ Block');
    await me.click('Paragraph');
    await me.wait(900);
    await me.key('Escape');
    await me.layout('a new paragraph');
    // Make the first text narrower with its right edge, as in a tool I know.
    let box = await me.box('Start with a shape');
    await me.clickAt(box.left + 260, box.y);
    box = await me.box('Start with a shape');
    await me.drag([box.right - 6, box.y], [box.left + 400, box.y], { held: 'pulling the right edge' });
    await me.notes('pulled the right edge');
    await me.layout('pulled the right edge');
    await me.see('narrower');
    // Then drag the next one up beside it.
    const two = await me.box('Write a paragraph');
    if (two) {
      await me.clickAt(two.left + 260, two.y);
      const one = await me.box('Start with a shape');
      await me.drag([two.left + 260, two.y], [one.right + 200, one.y], { held: 'dragging it beside' });
      await me.wait(600);
      await me.notes('dropped beside');
      await me.layout('dropped beside');
      await me.see('dropped beside', { full: true });
    }
  } },
  'picture-larger': { play: async (me) => {
    await look(me);
    await me.clickAt(720, 600);
    await me.wait(500);
    await me.layout('before');
    const box = await me.box('A study in simple shapes.');
    await me.drag([box.right - 6, box.y], [box.right + 200, box.y], { held: 'pulling the picture' });
    await me.notes('pulled out');
    await me.layout('pulled out');
    await me.see('picture pulled out');
    await me.click('Layout');
    await me.wait(400);
    await me.see('layout of the picture', { full: true });
  } },
};
