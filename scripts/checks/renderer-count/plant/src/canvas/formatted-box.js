export function formatted(doc) {
  const box = doc.createElement('div'), other = doc.createElement('div');
  box.setAttribute('contenteditable', 'true');
  other.setAttribute('contenteditable', 'true');
  return [box, other];
}
