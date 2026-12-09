/** Focus and select an exact source range, without replacing or moving any draft text. */
export function locateDraftText(field: HTMLTextAreaElement, start: number, end: number) {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || end > field.value.length) return;
  field.focus({ preventScroll: true });
  field.setSelectionRange(start, end);
  field.scrollIntoView({ block: 'center', inline: 'nearest' });
  if (!field.clientWidth || !field.clientHeight) return;
  // Some browsers move the caret but not the inside of a multiline field. Mirror its wraps to
  // bring the selected line into view even in a long paste. The mirror is never visible or stored.
  const mirror = document.createElement('div');
  const marker = document.createElement('span');
  const style = getComputedStyle(field);
  const properties = ['font-family', 'font-size', 'font-style', 'font-weight', 'font-stretch', 'font-variant',
    'line-height', 'letter-spacing', 'word-spacing', 'text-indent', 'text-transform', 'direction',
    'tab-size', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left'];
  for (const name of properties) mirror.style.setProperty(name, style.getPropertyValue(name));
  Object.assign(mirror.style, { position: 'fixed', visibility: 'hidden', pointerEvents: 'none',
    left: '-10000px', top: '0', width: field.clientWidth + 'px', boxSizing: 'border-box',
    border: '0', whiteSpace: field.wrap === 'off' ? 'pre' : 'pre-wrap', overflowWrap: 'break-word' });
  mirror.setAttribute('aria-hidden', 'true');
  marker.textContent = field.value.slice(start, start + 1);
  mirror.append(document.createTextNode(field.value.slice(0, start)), marker,
    document.createTextNode(field.value.slice(start + 1)));
  document.body.append(mirror);
  try {
    const position = marker.getBoundingClientRect().top - mirror.getBoundingClientRect().top;
    field.scrollTop = Math.max(0, position - field.clientHeight / 3);
  } finally {
    mirror.remove();
  }
}
