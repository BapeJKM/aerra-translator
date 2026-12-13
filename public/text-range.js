export function textOffset(root, node, offset) {
  const prefix = root.ownerDocument.createRange();
  prefix.selectNodeContents(root);
  prefix.setEnd(node, offset);
  return prefix.toString().length;
}

export function rangeForOffsets(root, start, end) {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  let length = 0;
  let started = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const next = length + node.length;
    if (!started && start < next) {
      range.setStart(node, start - length);
      started = true;
    }
    if (started && end <= next) {
      range.setEnd(node, end - length);
      return range;
    }
    length = next;
  }
  return null;
}
