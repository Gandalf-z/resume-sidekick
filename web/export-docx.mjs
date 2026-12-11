import { effectiveDivider, sectionGap } from './model.mjs';
import { esc, safeUrl } from './rich-text.mjs';
import { readAsset, visibleResume } from './export.mjs';

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006';
const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
const xml = value => esc(String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, ''));
const part = root => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + root;

function relationships(items) {
  return part(`<Relationships xmlns="${pkg}/relationships">${items.map(({ id, type, target, external }) =>
    `<Relationship Id="${id}" Type="${rel}/${type}" Target="${xml(target)}"${external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`);
}

function run({ text, bold, italic, href }, linkId) {
  const link = safeUrl(href);
  const props = (bold === true ? '<w:b/>' : '') + (italic === true ? '<w:i/>' : '') +
    (link ? '<w:color w:val="265A76"/><w:u w:val="single"/>' : '');
  const content = `<w:r>${props ? '<w:rPr>' + props + '</w:rPr>' : ''}
    ${String(text).split(/([\t\r\n])/).map(segment => segment === '\t' ? '<w:tab/>' : segment === '\n' ? '<w:br/>' :
      segment !== '\r' && segment ? `<w:t xml:space="preserve">${xml(segment)}</w:t>` : '').join('')}</w:r>`;
  return link ? `<w:hyperlink r:id="${linkId(link)}">${content}</w:hyperlink>` : content;
}

function paragraph(content, { style, align, before, after, exactLine, divider, tab, pageBreak, keepNext, number } = {}) {
  const format = (style ? `<w:pStyle w:val="${style}"/>` : '') + (keepNext ? '<w:keepNext/>' : '') +
    (pageBreak ? '<w:pageBreakBefore/>' : '') + (number ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${number}"/></w:numPr>` : '') +
    (divider ? `<w:pBdr><w:bottom w:val="${divider.kind}" w:sz="5" w:space="3" w:color="${divider.color}"/></w:pBdr>` : '') +
    (tab ? `<w:tabs><w:tab w:val="right" w:pos="${tab}"/></w:tabs>` : '') +
    ([before, after, exactLine].some(value => value != null)
      ? `<w:spacing${before != null ? ` w:before="${before}"` : ''}${after != null ? ` w:after="${after}"` : ''}${exactLine != null ? ` w:line="${exactLine}" w:lineRule="exact"` : ''}/>` : '') +
    (align ? `<w:jc w:val="${align === 'justify' ? 'both' : align}"/>` : '');
  return `<w:p>${format ? '<w:pPr>' + format + '</w:pPr>' : ''}${content}</w:p>`;
}

function styles(layout, color, size, eastAsiaFont) {
  const latin = layout.font === 'serif' ? 'Georgia' : 'Arial';
  const fonts = `<w:rFonts w:ascii="${latin}" w:hAnsi="${latin}" w:eastAsia="${eastAsiaFont}" w:cs="${latin}"/>`;
  const leading = Math.max(1.25, Math.min(1.8, Number(layout.leading) || 1.5));
  const style = (id, name, pt, options = {}) => {
    const { bold, ink = '202625', before = 0, after = 0, line = 240, heading, next = false } = options;
    return `<w:style w:type="paragraph"${id === 'Normal' ? ' w:default="1"' : ''} w:styleId="${id}">
    <w:name w:val="${name}"/>${id !== 'Normal' ? '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>' : ''}
    <w:pPr>${next ? '<w:keepNext/><w:keepLines/>' : ''}<w:spacing w:before="${before}" w:after="${after}" w:line="${Math.round(pt * 20 * Math.max(1.25, line / 240))}" w:lineRule="atLeast"/>
    ${heading == null ? '' : `<w:outlineLvl w:val="${heading}"/>`}</w:pPr>
    <w:rPr>${fonts}${bold ? '<w:b/>' : ''}<w:color w:val="${ink}"/><w:sz w:val="${Math.round(pt * 2)}"/><w:szCs w:val="${Math.round(pt * 2)}"/>
    <w:lang w:val="zh-CN" w:eastAsia="zh-CN"/></w:rPr></w:style>`;
  };
  return part(`<w:styles xmlns:w="${word}">
    ${style('Normal', 'Normal', size, { line: Math.round(leading * 240), after: 45 })}
    ${style('Title', 'Title', size * 2.2, { bold: true, after: 75, next: true })}
    ${style('ResumeRole', 'Resume role', size * 1.12, { bold: true, ink: color, after: 55, next: true })}
    ${style('ResumeContact', 'Resume contact', size * .92, { ink: '4D5655', after: 55, next: true })}
    ${style('Heading1', 'heading 1', size * 1.3, { bold: true, ink: color, before: 160, after: 103, heading: 0, next: true })}
    ${style('Heading2', 'heading 2', size * 1.08, { bold: true, before: 100, after: 35, heading: 1, next: true })}
    ${style('Heading3', 'heading 3', size, { bold: true, before: 75, after: 35, heading: 2, next: true })}
    ${style('ResumeJob', 'Resume position', size * .94, { ink: '4D5655', after: 60, next: true })}
    ${style('Footer', 'footer', size * .84, { ink: '59655D' })}
  </w:styles>`);
}

function numbering(instances) {
  const abstract = (id, decimal) => `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="singleLevel"/>
  <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${decimal ? 'decimal' : 'bullet'}"/>
  <w:lvlText w:val="${decimal ? '%1.' : '•'}"/><w:lvlJc w:val="left"/>
  <w:pPr><w:tabs><w:tab w:val="num" w:pos="${decimal ? 410 : 285}"/></w:tabs><w:ind w:left="${decimal ? 410 : 285}" w:hanging="${decimal ? 410 : 285}"/></w:pPr>
  <w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr></w:lvl></w:abstractNum>`;
  return part(`<w:numbering xmlns:w="${word}">${abstract(0, false)}${abstract(1, true)}
  ${instances.map((kind, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${kind === 'ordered' ? 1 : 0}"/></w:num>`).join('')}</w:numbering>`);
}

async function embeddedFonts(serif, read) {
  const family = serif ? 'Resume Serif SC' : 'Resume Sans SC';
  const kind = serif ? 'serif' : 'sans';
  const loads = [400, 700].map(async weight => {
    const gzip = await read(`fonts/resume-${kind}-sc-${weight}.ttf.gz`);
    const stream = gzip.body.pipeThrough(new DecompressionStream('gzip'));
    const font = new Uint8Array(await new Response(stream).arrayBuffer());
    const uuid = crypto.randomUUID().toUpperCase();
    // OOXML font parts XOR their first 32 bytes with the reversed font key.
    const key = uuid.replaceAll('-', '').match(/../g).reverse().map(hex => Number.parseInt(hex, 16));
    for (let i = 0; i < 32; i++) font[i] ^= key[i % 16];
    return { id: 'rFont' + weight, path: 'fonts/resume-' + weight + '.odttf', uuid, font,
      name: weight === 700 ? 'embedBold' : 'embedRegular' };
  });
  const [entries, license] = await Promise.all([
    Promise.all(loads), read('fonts/OFL-' + kind + '.txt').then(response => response.text()),
  ]);
  const fontTable = part(`<w:fonts xmlns:w="${word}" xmlns:r="${rel}"><w:font w:name="${family}">
    <w:altName w:val="${serif ? 'Songti SC' : 'Heiti SC'}"/>
    <w:charset w:val="86"/><w:family w:val="${serif ? 'roman' : 'swiss'}"/>
    ${entries.map(item => `<w:${item.name} r:id="${item.id}" w:fontKey="{${item.uuid}}" w:subsetted="1"/>`).join('')}
    </w:font></w:fonts>`);
  return { family, parts: [
    ['word/fontTable.xml', fontTable],
    ['word/_rels/fontTable.xml.rels', relationships(entries.map(item => ({ id: item.id, type: 'font', target: item.path })))],
    ...entries.map(item => ['word/' + item.path, item.font]),
    ['word/fonts/OFL.txt', license],
  ] };
}

async function photoBytes(data) {
  if (!data) return null;
  const [prefix, bytes] = data.split(',');
  if (!prefix.includes('webp')) return {
    format: prefix.includes('png') ? 'png' : 'jpg',
    bytes: Uint8Array.from(atob(bytes), char => char.charCodeAt(0)),
  };
  const image = new Image();
  image.src = data;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext('2d').drawImage(image, 0, 0);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('无法转换简历照片。');
  return { format: 'png', bytes: new Uint8Array(await blob.arrayBuffer()) };
}

function photoDrawing() {
  return `<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">
  <wp:extent cx="595000" cy="725000"/><wp:docPr id="1" name="证件照" descr="证件照"/>
  <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <pic:nvPicPr><pic:cNvPr id="0" name="证件照"/><pic:cNvPicPr/></pic:nvPicPr>
  <pic:blipFill><a:blip r:embed="rPhoto"/><a:srcRect/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
  <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="595000" cy="725000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
  </pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

export async function docxResume(resume, read = readAsset) {
  const { name, rows, photo, layout, sections } = visibleResume(resume);
  const color = /^#[a-f0-9]{6}$/i.test(layout.accent) ? layout.accent.slice(1).toUpperCase() : '245C4C';
  const size = Math.max(9, Math.min(13, Number(layout.size) || 10.5));
  const margin = Math.round(Math.max(10, Math.min(24, Number(layout.margin) || 16)) * 1440 / 25.4);
  const width = 11906 - 2 * margin;
  const rels = [
    { id: 'rStyles', type: 'styles', target: 'styles.xml' },
    { id: 'rNumbers', type: 'numbering', target: 'numbering.xml' },
    { id: 'rFontTable', type: 'fontTable', target: 'fontTable.xml' },
    { id: 'rSettings', type: 'settings', target: 'settings.xml' },
  ];
  const links = new Map();
  const linkId = target => {
    if (links.has(target)) return links.get(target);
    const id = 'rLink' + (links.size + 1);
    links.set(target, id);
    rels.push({ id, type: 'hyperlink', target, external: true });
    return id;
  };
  const runs = items => items.map(item => run(item, linkId)).join('');
  const text = value => runs([{ text: value }]);
  const divider = (override, header = false) => {
    const value = effectiveDivider(override, layout);
    if (value === 'none' || value === 'default' && (layout.template === 'modern' || header && layout.template !== 'minimal')) return undefined;
    return { kind: value === 'dashed' ? 'dashed' : 'single', color: value === 'default' ? '9EAFA9' : color };
  };
  const align = layout.template === 'minimal' ? 'center' : undefined;
  const banner = [{ style: 'Title', content: text(name) }, ...rows.map(row => ({
    style: row.role ? 'ResumeRole' : 'ResumeContact',
    content: row.fields.map(field => runs([field])).join(text('，')),
  }))];
  const [photoData, fonts] = await Promise.all([photoBytes(photo), embeddedFonts(layout.font === 'serif', read)]);
  const header = banner.map((row, i) => paragraph(row.content, {
    style: row.style, align, divider: !photoData && i === banner.length - 1 ? divider(layout.profileDivider, true) : undefined,
  })).join('');
  const parts = [...fonts.parts];
  const body = [];
  if (photoData) {
    rels.push({ id: 'rPhoto', type: 'image', target: 'media/photo.' + photoData.format });
    parts.push(['word/media/photo.' + photoData.format, photoData.bytes]);
    const photoCol = 1130;
    const line = divider(layout.profileDivider, true);
    body.push(`<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/>
    ${line ? `<w:tblBorders><w:bottom w:val="${line.kind}" w:sz="5" w:color="${line.color}"/></w:tblBorders>` : ''}
    <w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr>
    <w:tblGrid><w:gridCol w:w="${width - photoCol}"/><w:gridCol w:w="${photoCol}"/></w:tblGrid>
    <w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="${width - photoCol}" w:type="dxa"/></w:tcPr>${header}</w:tc>
    <w:tc><w:tcPr><w:tcW w:w="${photoCol}" w:type="dxa"/></w:tcPr>${paragraph(photoDrawing(), { align: 'right' })}</w:tc></w:tr></w:tbl>`);
  } else body.push(header);
  const instances = [];
  for (const section of sections) {
    const gap = sectionGap(section.gap);
    body.push(paragraph(text(section.title), { style: 'Heading1', divider: divider(section.divider),
      before: gap == null ? undefined : Math.round(gap * 20), pageBreak: section.records[0].pageBreak }));
    for (const [index, record] of section.records.entries()) {
      let pageBreak = index > 0 && record.pageBreak;
      const advance = options => {
        const result = { ...options, pageBreak };
        pageBreak = false;
        return result;
      };
      const companyGap = sectionGap(record.companyGap);
      const hasSubtitle = record.subtitle || record.centered && record.period;
      if (record.title || record.period && !hasSubtitle) {
        const inlineDate = record.period && !record.centered && record.title;
        const content = inlineDate ? text(record.title + '\t' + record.period) : text(record.title || record.period);
        body.push(paragraph(content, advance({ style: 'Heading2', align: record.centered ? 'center' : undefined,
          tab: inlineDate ? width : undefined, before: index > 0 && companyGap != null ? Math.round(companyGap * 20) : undefined })));
      }
      if (hasSubtitle) {
        const period = record.centered || !record.title ? record.period : '';
        const content = record.subtitle && period ? text(record.subtitle + '\t' + period) : text(record.subtitle || period);
        body.push(paragraph(content, advance({ style: 'ResumeJob', align: !record.subtitle && period ? 'right' : undefined,
          tab: record.subtitle && period ? width : undefined })));
      }
      let currentList;
      let number;
      for (const block of record.blocks) {
        if (block.blank) {
          const height = section.type === 'work' ? sectionGap(section.blankLineHeight) : null;
          if (height !== 0) body.push(paragraph('', { after: 0, exactLine: height == null ? undefined : Math.round(height * 20) }));
          if (currentList !== 'ordered') currentList = undefined;
          continue;
        }
        if (block.list !== currentList) {
          currentList = block.list;
          number = currentList ? instances.push(currentList) : undefined;
        }
        body.push(paragraph(runs(block.runs), advance({ style: block.heading ? 'Heading3' : undefined, align: block.align, number })));
      }
    }
  }
  if (layout.numbers) {
    rels.push({ id: 'rFooter', type: 'footer', target: 'footer1.xml' });
    parts.push(['word/footer1.xml', part(`<w:ftr xmlns:w="${word}">${paragraph('<w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple>', { style: 'Footer', align: 'center' })}</w:ftr>`)]);
  }
  body.push(`<w:sectPr>${layout.numbers ? '<w:footerReference w:type="default" r:id="rFooter"/>' : ''}
  <w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}" w:header="240" w:footer="240" w:gutter="0"/></w:sectPr>`);
  const overrides = [['document', 'document.main'], ['styles', 'styles'], ['numbering', 'numbering'],
    ['fontTable', 'fontTable'], ['settings', 'settings'], ...(layout.numbers ? [['footer1', 'footer']] : [])];
  parts.push(
    ['[Content_Types].xml', part(`<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Default Extension="txt" ContentType="text/plain"/>
    <Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>
    ${photoData ? `<Default Extension="${photoData.format}" ContentType="image/${photoData.format === 'jpg' ? 'jpeg' : 'png'}"/>` : ''}
    ${overrides.map(([file, type]) => `<Override PartName="/word/${file}.xml" ContentType="${docx}.${type}+xml"/>`).join('')}</Types>`)],
    ['_rels/.rels', relationships([{ id: 'rDocument', type: 'officeDocument', target: 'word/document.xml' }])],
    ['word/document.xml', part(`<w:document xmlns:w="${word}" xmlns:r="${rel}"><w:body>${body.join('')}</w:body></w:document>`)],
    ['word/_rels/document.xml.rels', relationships(rels)],
    ['word/styles.xml', styles(layout, color, size, fonts.family)],
    ['word/settings.xml', part(`<w:settings xmlns:w="${word}"><w:embedTrueTypeFonts/><w:saveSubsetFonts/></w:settings>`)],
    ['word/numbering.xml', numbering(instances)],
  );
  return zip(parts);
}

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let n = 0; n < 8; n++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc;
});

async function zip(files) {
  const encode = new TextEncoder();
  const prepared = await Promise.all(files.map(async ([file, payload]) => {
    const data = typeof payload === 'string' ? encode.encode(payload) : payload;
    if (typeof CompressionStream === 'function' && !/\.(?:jpg|png)$/.test(file)) {
      try {
        const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'));
        const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
        if (compressed.length < data.length) return { file, data, packed: compressed, method: 8 };
      } catch { /* Store without compression if the runtime lacks raw deflate. */ }
    }
    return { file, data, packed: data, method: 0 };
  }));
  const entries = [];
  const central = [];
  let offset = 0;
  let centralSize = 0;
  for (const { file, data, packed, method } of prepared) {
    const name = encode.encode(file);
    let crc = 0xffffffff;
    for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    crc ^= 0xffffffff;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(8, method, true);
    local.setUint16(12, 33, true); // 1980-01-01
    local.setUint32(14, crc, true);
    local.setUint32(18, packed.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    new Uint8Array(entry.buffer, 6, 24).set(new Uint8Array(local.buffer, 4, 24));
    entry.setUint32(42, offset, true);
    entries.push(local.buffer, name, packed);
    central.push(entry.buffer, name);
    offset += 30 + name.length + packed.length;
    centralSize += 46 + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...entries, ...central, end.buffer], { type: docx + '.document' });
}
