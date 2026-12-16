import { editRow, isPassage, rowWords } from '../model/passage.js';

function parts(run) {
  return [run.bold && 'strong', run.italic && 'em', run.href && 'a'].filter(Boolean);
}

export function buildPassage(doc, block) {
  if (block.type !== 'paragraph' || !isPassage(block.text)) return;
  const root = doc.createElement('div');
  root.dataset.passage = '';
  for (const row of block.text.blocks) {
    const p = doc.createElement('p');
    p.dir = 'auto';
    for (const run of row.runs) {
      let node = p;
      for (const tag of parts(run)) {
        node = node.appendChild(doc.createElement(tag));
        if (tag === 'a') node.setAttribute('href', run.href);
      }
      node.append(run.text);
    }
    root.append(p);
  }
  return root;
}

export function passageHtml(block, mark, escape) {
  if (block.type !== 'paragraph' || !isPassage(block.text)) return;
  const paragraphs = block.text.blocks.map(row => row.runs.map(run =>
    parts(run).reduceRight((body, tag) => {
      const attrs = tag === 'a' ? ' href="' + escape(run.href) + '"' : '';
      return '<' + tag + attrs + '>' + body + '</' + tag + '>';
    }, escape(run.text))).join(''));
  return '<div ' + mark + ' data-passage><p dir="auto">' + paragraphs.join('</p><p dir="auto">') + '</p></div>';
}

// Reuse the canvas text box on just the paragraph under the pointer. Keep the other paragraphs mounted.
export function passageField(block, node, at) {
  if (!isPassage(block.text) || block.type !== 'paragraph' || block.binding) return;
  const root = node.querySelector('[data-passage]');
  if (!root) return;
  const p = at.closest?.('p') ?? root.firstElementChild;
  const index = [...root.children].indexOf(p);
  if (index < 0) return;
  let row = block.text.blocks[index];
  return {
    index, words: rowWords(row),
    track(box) {
      box.addEventListener('input', () => { row = editRow(row, box.value, box.selectionStart); });
    },
    set(value) {
      const blocks = [...block.text.blocks];
      blocks[index] = editRow(row, value);
      return { text: { ...block.text, blocks } };
    },
  };
}
