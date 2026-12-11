export const esc = (value = '') => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

export const projectLabel = /^项目\s*([一二三四五六七八九十\d]+)\s*[:：]/;
const bodyLabel = /^(?:项目\s*[一二三四五六七八九十\d]+|描述|职责|成果|技术栈|技术|背景|结果)\s*[:：]/;

export function safeUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  const input = value.trim();
  try {
    const url = new URL(/^www\./i.test(input) ? 'https://' + input : input);
    return ['https:', 'http:', 'mailto:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

export const blockText = block => block.runs.map(run => run.text).join('');
export const textFromBlocks = blocks => blocks.map(blockText).join('\n');

export function plainBlocks(text, emphasizeLabels = true) {
  return text.split(/\r?\n/).map(line => {
    const label = emphasizeLabels && line.match(bodyLabel)?.[0];
    const runs = label ? [{ text: label, bold: true }, { text: line.slice(label.length) }] : [{ text: line }];
    return { runs };
  });
}

export function recordBlocks(record) {
  const blocks = record.bodyBlocks;
  if (Array.isArray(blocks) && blocks.every(block =>
    block && Array.isArray(block.runs) && block.runs.every(run => run && typeof run.text === 'string'))
      && textFromBlocks(blocks) === record.body) return blocks;
  return plainBlocks(record.body);
}

export function runMarkup(runs) {
  return runs.map(run => {
    let content = esc(run.text);
    if (run.bold === true) content = '<strong>' + content + '</strong>';
    if (run.italic === true) content = '<em>' + content + '</em>';
    const href = safeUrl(run.href);
    return href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${content}</a>` : content;
  }).join('');
}

export function blockAlignment(block) {
  return ['center', 'right', 'justify'].includes(block.align) ? block.align : '';
}

export function editorMarkup(blocks) {
  const groups = [];
  for (const block of blocks) {
    const align = blockAlignment(block);
    const style = align ? ` style="text-align:${align}"` : '';
    const content = runMarkup(block.runs) || '<br>';
    const tag = block.list === 'bullet' ? 'ul' : block.list === 'ordered' ? 'ol' : '';
    if (!tag) {
      groups.push({ tag: '', html: `<div${style}>${content}</div>` });
      continue;
    }
    const prev = groups.at(-1);
    const html = `<li${style}>${content}</li>`;
    if (prev?.tag === tag) prev.html += html;
    else groups.push({ tag, html });
  }
  const markup = groups.map(({ tag, html }) => tag ? `<${tag}>${html}</${tag}>` : html).join('');
  return markup === '<div><br></div>' ? '' : markup;
}

export function blocksFromEditor(element) {
  const blocks = [];
  let runs = [];
  const flush = (block, empty = false) => {
    if (runs.length || empty) blocks.push({ ...block, runs });
    runs = [];
  };

  function visit(node, marks = {}, block = {}) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent.replace(/\u00a0/g, ' ');
      if (text) runs.push({ ...marks, text });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || /^(SCRIPT|STYLE|IMG|IFRAME|SVG)$/.test(node.tagName)) return;
    const { tagName, style } = node;
    if (tagName === 'BR') {
      if (node.nextSibling) flush(block, true);
      return;
    }
    const fontWeight = style.fontWeight;
    if (/^(B|STRONG)$/.test(tagName) || fontWeight === 'bold' || Number(fontWeight) >= 600) marks = { ...marks, bold: true };
    if (fontWeight === 'normal' || fontWeight === '400') marks = { ...marks, bold: false };
    if (/^(I|EM)$/.test(tagName) || style.fontStyle === 'italic') marks = { ...marks, italic: true };
    if (style.fontStyle === 'normal') marks = { ...marks, italic: false };
    if (tagName === 'A') marks = { ...marks, href: safeUrl(node.getAttribute('href')) };
    const align = style.textAlign || node.getAttribute('align');
    const inside = align ? { ...block, align: blockAlignment({ align }) } : block;
    const list = tagName === 'UL' ? 'bullet' : tagName === 'OL' ? 'ordered' : inside.list;
    const container = /^(DIV|P|LI|UL|OL|BLOCKQUOTE|H[1-6])$/.test(tagName);
    const start = blocks.length;
    if (container) flush(block);
    for (const child of node.childNodes) visit(child, marks, list ? { ...inside, list } : inside);
    if (container) flush(list ? { ...inside, list } : inside, /^(DIV|P|LI)$/.test(tagName) && blocks.length === start);
  }

  for (const node of element.childNodes) visit(node);
  flush({});
  return blocks;
}

export function sliceRuns(runs, start, end = Infinity) {
  // Offsets count Unicode code points so a page break never splits a surrogate pair.
  const sliced = [];
  let offset = 0;
  for (const run of runs) {
    const characters = Array.from(run.text);
    const from = Math.max(0, start - offset);
    const to = Math.min(characters.length, end - offset);
    if (to > from) sliced.push({ ...run, text: characters.slice(from, to).join('') });
    offset += characters.length;
    if (offset >= end) break;
  }
  return sliced;
}

export function replaceBodyText(record, text, reorder = false) {
  if (record.bodyBlocks) {
    const remaining = [...recordBlocks(record)];
    record.bodyBlocks = text.split('\n').map(line => {
      // Reordering pops exact matches. Wording changes retain marks on fragments that still occur.
      const exact = remaining.findIndex(block => blockText(block) === line);
      if (exact >= 0) return remaining.splice(exact, 1)[0];
      if (reorder) return plainBlocks(line, false)[0];
      const similar = remaining.findIndex(block => blockText(block).trim() && (
        blockText(block).trim().includes(line) || line.includes(blockText(block).trim()) ||
        block.runs.some(run => (run.bold || run.italic || run.href) && run.text.trim() && line.includes(run.text.trim()))
      ));
      if (similar < 0) return plainBlocks(line, false)[0];
      const [block] = remaining.splice(similar, 1);
      const runs = [];
      let cursor = 0;
      for (const run of block.runs) {
        if (!run.bold && !run.italic && !run.href) continue;
        const value = run.text.trim();
        const index = value ? line.indexOf(value, cursor) : -1;
        if (index < 0) continue;
        if (index > cursor) runs.push({ text: line.slice(cursor, index) });
        runs.push({ ...run, text: value });
        cursor = index + value.length;
      }
      if (cursor < line.length) runs.push({ text: line.slice(cursor) });
      return { ...block, runs };
    });
  }
  record.body = text;
}

export function replaceBodyLines(record, text) {
  const blocks = recordBlocks(record);
  record.bodyBlocks = text.split('\n').map((line, index) => {
    const block = blocks[index];
    const original = blockText(block);
    if (line === original) return block;
    const draft = { body: original, bodyBlocks: [block] };
    replaceBodyText(draft, line);
    const wholeLineBold = block.runs.every(run => !run.text.trim() || run.bold);
    const wholeLineItalic = block.runs.every(run => !run.text.trim() || run.italic);
    const runs = draft.bodyBlocks[0].runs.map(run => ({
      ...run,
      ...(wholeLineBold ? { bold: true } : {}),
      ...(wholeLineItalic ? { italic: true } : {}),
    }));
    return { ...block, runs };
  });
  record.body = text;
}
