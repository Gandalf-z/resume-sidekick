import { normalizeCjkCompatibility, visibleRecords } from './model.mjs';
import { profileHeaderRows } from './profile.mjs';
import { blockAlignment, blockText, esc, projectLabel, recordBlocks, safeUrl, sliceRuns } from './rich-text.mjs';

export function sidecarBackup(resume) {
  const safeResume = structuredClone(resume);
  safeResume.profile.photo = '';
  for (const key of ['age', 'ageDisplay', 'birthday', 'gender', 'ethnicity', 'showGender', 'showEthnicity', 'showSalary']) {
    delete safeResume.profile[key];
  }
  delete safeResume.profile.rows;
  safeResume.source = null;
  safeResume.jobDescription = '';
  return { version: 1, format: 'resume-sidekick-workshop', resume: safeResume };
}

export function exportFilename(title, extension) {
  const base = String(title || '').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_').trim().replace(/^[. ]+|[. ]+$/g, '');
  const safeBase = Array.from(base).slice(0, 150).join('').replace(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?=\.|$)/i, '_$1');
  return (safeBase || '简历') + '.' + extension;
}

export function visibleResume(resume) {
  const { profile, layout } = resume;
  const rows = profileHeaderRows(profile).map((entries, index) => ({
    role: index === 0 && entries.length === 1 && entries[0].field === 'role',
    fields: entries.map(({ value, prefix = '', suffix = '', link }) => {
      const href = link && safeUrl(value);
      return { text: prefix + (href ? value.replace(/^https?:\/\//i, '') : value) + suffix, href };
    }),
  })).filter(row => row.fields.length);
  const photo = layout.photo && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(profile.photo) ? profile.photo : '';
  const sections = [];
  for (const section of resume.sections.filter(item => item.visible)) {
    const records = visibleRecords(section).map(record => {
      const blocks = recordBlocks(record);
      const first = blocks.findIndex(block => blockText(block).trim());
      const last = blocks.findLastIndex(block => blockText(block).trim());
      return {
        title: record.title.trim(), subtitle: record.subtitle.trim(), period: record.period.trim(),
        centered: section.type === 'work' && (record.companyHeading || section.companyHeading) === 'center',
        companyGap: record.companyGap ?? section.companyGap,
        pageBreak: record.pageBreakBefore === true,
        blocks: first < 0 ? [] : blocks.slice(first, last + 1).map((block, index) => {
          const text = blockText(block);
          if (!text.trim()) return { runs: [], blank: true };
          const heading = projectLabel.test(text) && blocks[first + index + 1] &&
            !projectLabel.test(blockText(blocks[first + index + 1])) && blockText(blocks[first + index + 1]).trim();
          const list = heading ? '' : block.list === 'ordered' ? 'ordered'
            : block.list === 'bullet' || section.format === 'bullets' ? 'bullet' : '';
          const oldMarker = list ? text.match(/^(?:[•●▪◦‧·・]|-\s)\s*/)?.[0] : '';
          const runs = oldMarker && oldMarker !== text ? sliceRuns(block.runs, Array.from(oldMarker).length) : block.runs;
          return { runs, list, align: blockAlignment(block), heading: Boolean(heading) };
        }),
      };
    });
    if (records.length) sections.push({
      title: section.title || '未命名模块', type: section.type, divider: section.divider,
      gap: section.gap, blankLineHeight: section.blankLineHeight, records,
    });
  }
  return { name: profile.name.trim() || '姓名', rows, photo, sections, layout };
}

const markdownText = text => text.replace(/[\\`*_\[\]<>~&]/g, char => char === '&' ? '&amp;' : '\\' + char)
  .replace(/(^|\n)([ #>+-]|\d+[.)])(?=\s)/g, (_, start, marker) => start + marker.slice(0, -1) + '\\' + marker.at(-1));

function markdownRun({ text, bold, italic, href }) {
  let result = markdownText(text);
  if (result.trim() && (bold === true || italic === true)) {
    const marker = bold === true && italic === true ? '***' : bold === true ? '**' : '*';
    result = result.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, before, middle, after) => before + marker + middle + marker + after);
  }
  const link = safeUrl(href);
  return link ? `[${result}](<${link.replaceAll('>', '%3E')}>)` : result;
}

export function markdownResume(resume) {
  const { name, rows, sections } = visibleResume(resume);
  const result = ['# ' + markdownText(name)];
  for (const row of rows) result.push(row.fields.map(markdownRun).join(' · '));
  for (const section of sections) {
    result.push('## ' + markdownText(section.title));
    for (const record of section.records) {
      if (record.title) result.push('### ' + markdownText(record.title));
      if (record.subtitle || record.period) result.push([record.subtitle, record.period].filter(Boolean).map(markdownText).join(' · '));
      let list = [];
      let listType;
      let number = 0;
      const flush = () => {
        if (list.length) result.push(list.join('\n'));
        list = [];
      };
      for (const block of record.blocks) {
        if (block.blank) {
          flush();
          if (listType !== 'ordered') listType = undefined;
          continue;
        }
        const content = block.runs.map(markdownRun).join('');
        if (block.list !== listType) {
          flush();
          listType = block.list;
          number = 0;
        }
        if (block.list) list.push((block.list === 'ordered' ? ++number + '. ' : '- ') + content);
        else result.push(block.heading ? '#### ' + content : content);
      }
      flush();
    }
  }
  return result.join('\n\n') + '\n';
}

const assetPath = path => new URL(path, import.meta.url);
export async function readAsset(path) {
  const response = await fetch(assetPath(path));
  if (!response.ok) throw new Error('无法读取 HTML 所需的样式或字体。');
  return response;
}

export async function standaloneHtml(resume, pages) {
  const sheet = await (await readAsset('./paper.css')).text();
  const faces = Array.from(sheet.matchAll(/@font-face\s*\{[^}]+url\("\.\/(fonts\/resume-(?:sans|serif)-sc-\d+\.woff2)"\)[^}]+\}/g));
  if (faces.length !== 4) throw new Error('无法识别 HTML 所需的字体。');
  const fonts = faces.filter(([, file]) => file.includes('sans') || resume.layout.font === 'serif' ||
    (resume.layout.template === 'editorial' && file.includes('700')));
  async function load(font) {
    const blob = await (await readAsset(font[1])).blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(font[0].replace('./' + font[1], reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  const [embedded, notices] = await Promise.all([
    Promise.all(fonts.map(load)),
    Promise.all(['sans', ...(fonts.some(([, name]) => name.includes('serif')) ? ['serif'] : [])].map(async family =>
      (await readAsset('fonts/OFL-' + family + '.txt')).text())),
  ]);
  const css = embedded.join('\n') + '\n' + faces.reduce((body, face) => body.replace(face[0], ''), sheet);
  const paper = pages.map(page => {
    for (const el of page.querySelectorAll('[data-paper-field]')) {
      for (const attr of Array.from(el.attributes)) {
        if (/^data-(paper-|block-)/.test(attr.name)) el.removeAttribute(attr.name);
      }
    }
    return '<div class="paper-slot">' + normalizeCjkCompatibility(page.outerHTML) + '</div>';
  }).join('\n');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'">
<title>${esc(normalizeCjkCompatibility(resume.title || resume.profile.name || '简历'))}</title>
<!-- Embedded font license notices
${notices.join('\n\n').replaceAll('--', '—')}
-->
<style>
${css}
@media screen {
  body { margin: 0; background: #eaeeeb; }
  .pages { display: grid; width: max-content; min-width: 100%; box-sizing: border-box; gap: 18px; padding: 20px; justify-items: center; }
  .paper { box-shadow: 0 1px 8px #10261724; }
}
</style>
</head>
<body><main class="pages" aria-label="简历">${paper}</main></body>
</html>`;
}
