// Builds an element without innerHTML, so text from the server is never run as HTML.
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function message(node, text, isError = false) {
  node.textContent = text;
  node.className = isError ? 'msg error' : 'msg';
}
