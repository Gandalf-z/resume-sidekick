import { effectiveDivider, profileFields, sectionGap, visibleRecords } from './model.mjs';
import { blockAlignment, blockText, esc, projectLabel, recordBlocks, runMarkup, safeUrl, sliceRuns } from './rich-text.mjs';
import { extraProfileFields, profileHeaderRows } from './profile.mjs';

const paperWidth = (210 * 96) / 25.4;
const paperHeight = (297 * 96) / 25.4;

function websiteMarkup(value) {
  const name = value.trim();
  const href = safeUrl(name);
  return href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(name.replace(/^https?:\/\//i, ''))}</a>` : esc(name);
}

function paperTarget(field, label, section = 'profile', record = '') {
  return ` data-paper-field="${field}" data-paper-label="${esc(label)}" data-paper-section="${esc(section)}"
    ${record ? `data-paper-record="${esc(record)}"` : ''}`;
}

function profileTarget(field) {
  return paperTarget(field, profileFields[field] || extraProfileFields[field]);
}

function headerMarkup(resume) {
  const { profile } = resume;
  const { name, photo } = profile;
  const rowMarkup = profileHeaderRows(profile).map((entries, index) => {
    if (!entries.length) return '';
    if (index === 0 && entries.length === 1 && entries[0].field === 'role') {
      return `<p class="paper-role"${profileTarget('role')}>${esc(entries[0].value)}</p>`;
    }
    const fields = entries.map(({ field, value, prefix, suffix, link }) => {
      const text = link ? websiteMarkup(value) : esc(value);
      const markup = field ? `<span${profileTarget(field)}>${text}</span>` : text;
      return esc(prefix) + markup + esc(suffix);
    });
    if (index === 1) return `<div class="paper-contact">${fields.map(field => `<span>${field}</span>`).join('')}</div>`;
    return `<p class="paper-details">${fields.join(' · ')}</p>`;
  }).join('');
  const picture = resume.layout.photo && /^data:image\/(?:jpeg|png|webp);base64,/.test(photo)
    ? `<img class="paper-photo" src="${esc(photo)}" alt="证件照">` : '';
  return `<header class="paper-header" data-divider="${effectiveDivider(resume.layout.profileDivider, resume.layout)}">
    <div class="paper-heading"><h1${profileTarget('name')}>${esc(name || '姓名')}</h1>${rowMarkup}</div>${picture}
  </header>`;
}

function sectionHeading(section, layout) {
  const divider = effectiveDivider(section.divider, layout);
  const gap = sectionGap(section.gap);
  const spacing = gap === null ? '' : ` data-gap style="--section-space:${gap}pt"`;
  return `<h2 class="paper-section" data-divider="${divider}"${spacing}${paperTarget('title', '模块名称', section.id)}>${esc(section.title || '未命名模块')}</h2>`;
}

function paragraphTarget(piece) {
  const end = piece.start + Array.from(piece.text).length;
  return `${paperTarget('body', '正文段落', piece.sectionId, piece.recordId)} data-block-index="${piece.index}" data-block-start="${piece.start}" data-block-end="${end}"`;
}

function recordHeading(section, record) {
  const { title, period, subtitle } = record;
  if (!title.trim() && !period.trim() && !subtitle.trim()) return '';
  const field = (name, label) => paperTarget(name, label, section.id, record.id);
  const name = `<h3${title.trim() ? field('title', '条目标题') : ''}>${esc(title)}</h3>`;
  const dates = period.trim() ? `<span class="paper-period"${field('period', '时间')}>${esc(period)}</span>` : '';
  const role = subtitle.trim() ? `<p class="paper-subtitle"${field('subtitle', '职位／副标题')}>${esc(subtitle)}</p>` : '';
  if (section.type !== 'work') {
    return `<div class="paper-record">${title.trim() || dates ? `<div class="paper-record-top">${name}${dates}</div>` : ''}${role}</div>`;
  }
  const centered = title.trim() && (record.companyHeading || section.companyHeading) === 'center';
  const gap = sectionGap(record.companyGap) ?? sectionGap(section.companyGap);
  const spacing = gap === null ? '' : ` style="--company-gap:${gap}pt"`;
  if (centered) {
    return `<div class="paper-record paper-work-record" data-heading="center"${spacing}>
      <div class="paper-record-top">${name}</div>
      ${role || dates ? `<div class="paper-work-meta">${role}${dates}</div>` : ''}
    </div>`;
  }
  return `<div class="paper-record paper-work-record"${spacing}>${title.trim() || dates
    ? `<div class="paper-record-top">${name}${dates}</div>` : ''}${role}</div>`;
}

function resumePieces(resume) {
  const pieces = [];
  for (const section of resume.sections.filter(section => section.visible)) {
    const records = visibleRecords(section);
    if (!records.length) continue;
    let sectionHead = sectionHeading(section, resume.layout);
    const blankHeight = section.type === 'work' ? sectionGap(section.blankLineHeight) : null;
    for (const record of records) {
      const firstPiece = pieces.length;
      const recordHead = recordHeading(section, record);
      const blocks = recordBlocks(record);
      const first = blocks.findIndex(block => blockText(block).trim());
      const last = blocks.findLastIndex(block => blockText(block).trim());
      const paragraphs = first < 0 ? [] : blocks.slice(first, last + 1);
      let prefix = sectionHead + recordHead;
      let listIndex = 0;
      if (!paragraphs.length) pieces.push({ prefix, text: '', runs: [] });
      for (const [index, paragraph] of paragraphs.entries()) {
        let runs = paragraph.runs;
        let text = blockText(paragraph);
        const align = blockAlignment(paragraph);
        const location = { sectionId: section.id, recordId: record.id, index: first + index, start: 0 };
        const isProject = projectLabel.test(text) && paragraphs[index + 1]?.runs.some(run => run.text.trim());
        if (isProject && !projectLabel.test(blockText(paragraphs[index + 1]))) {
          prefix += `<p class="paper-subproject ${record.bodyBlocks ? '' : 'legacy-subproject'}"${align ? ` style="text-align:${align}"` : ''}${paragraphTarget({ ...location, text })}>${runMarkup(runs)}</p>`;
          continue;
        }
        const blank = !text.trim();
        if (paragraph.list !== 'ordered') listIndex = 0;
        else if (!blank) listIndex++;
        const marker = blank ? '' : listIndex ? listIndex + '.' : paragraph.list === 'bullet' || section.format === 'bullets' ? '•' : '';
        const oldMarker = marker && text.match(/^(?:[•●▪◦‧·・]|-\s)\s*/)?.[0];
        if (oldMarker && oldMarker !== text) {
          text = text.slice(oldMarker.length);
          location.start = Array.from(oldMarker).length;
          runs = sliceRuns(runs, location.start);
        }
        pieces.push({ ...location, prefix, runs, text, align, marker, numbered: Boolean(marker && listIndex), blank, blankHeight });
        prefix = '';
      }
      if (record.pageBreakBefore === true && pieces[firstPiece]) pieces[firstPiece].pageBreakBefore = true;
      sectionHead = '';
    }
  }
  return pieces;
}

function makePage(layout) {
  const page = document.createElement('article');
  page.className = 'paper';
  page.dataset.template = ['editorial', 'modern', 'minimal'].includes(layout.template) ? layout.template : 'editorial';
  page.dataset.font = layout.font === 'serif' ? 'serif' : 'system';
  const variables = {
    '--paper-font-size': Math.max(9, Math.min(13, Number(layout.size) || 10.5)) + 'pt',
    '--paper-leading': Math.max(1.25, Math.min(1.8, Number(layout.leading) || 1.5)),
    '--paper-margin': Math.max(10, Math.min(24, Number(layout.margin) || 16)) + 'mm',
    '--paper-accent': /^#[0-9a-f]{6}$/i.test(layout.accent) ? layout.accent : '#245c4c',
  };
  for (const [key, value] of Object.entries(variables)) page.style.setProperty(key, value);
  const content = document.createElement('div');
  content.className = 'paper-content';
  page.append(content);
  return page;
}

function addPiece(content, piece) {
  const block = document.createElement('div');
  block.className = 'paper-piece';
  block.innerHTML = piece.prefix;
  if (piece.text || piece.blank) {
    // Metadata travels with each rendered fragment so editing a continuation replaces only that range.
    const classes = 'paper-paragraph' + (piece.marker || piece.continuation ? ' paper-bullet' : '') + (piece.numbered ? ' numbered' : '') + (piece.blank ? ' paper-blank' : '');
    const marker = piece.marker ? ` data-marker="${esc(piece.marker)}"` : '';
    const compactBlank = piece.blank && piece.blankHeight !== null;
    const style = compactBlank ? ` data-blank-height style="--blank-height:${piece.blankHeight}pt"` : piece.align ? ` style="text-align:${piece.align}"` : '';
    block.insertAdjacentHTML('beforeend', `<p class="${classes}"${marker}${style}${paragraphTarget(piece)}>${piece.blank ? '<br>' : runMarkup(piece.runs)}</p>`);
  }
  content.append(block);
  return block;
}

export function paginate(resume) {
  const measure = document.getElementById('paper-measure');
  const page = makePage(resume.layout);
  const content = page.firstElementChild;
  measure.replaceChildren(page);
  const pages = [];
  const limit = page.clientHeight - 2 - content.offsetTop - parseFloat(getComputedStyle(page).paddingBottom);
  const finishPage = () => {
    const result = page.cloneNode(true);
    result.dataset.page = String(pages.length + 1);
    if (resume.layout.numbers) {
      const footer = document.createElement('footer');
      footer.className = 'paper-folio';
      footer.textContent = String(pages.length + 1);
      result.append(footer);
    }
    pages.push(result);
    content.replaceChildren();
  };
  const fits = () => content.getBoundingClientRect().height <= limit;
  content.innerHTML = headerMarkup(resume);
  let pendingBlanks = [];
  for (const original of resumePieces(resume)) {
    if (original.blank && !original.prefix) {
      pendingBlanks.push(original);
      continue;
    }
    if (original.pageBreakBefore && content.childElementCount) finishPage();
    // A blank line travels with the next paragraph only when both remain on the same page.
    const blanks = content.childElementCount ? pendingBlanks.map(blank => addPiece(content, blank)) : [];
    pendingBlanks = [];
    let piece = original;
    const block = addPiece(content, piece);
    if (fits()) continue;
    block.remove();
    blanks.forEach(blank => blank.remove());
    if (content.childElementCount) finishPage();
    const next = addPiece(content, piece);
    if (fits() || !piece.text) continue;
    next.remove();
    // A single long paragraph can span several pages without being clipped.
    while (piece.text) {
      const characters = Array.from(piece.text);
      const trial = addPiece(content, piece);
      if (fits()) break;
      const paragraph = trial.lastElementChild;
      let lo = 1;
      let hi = characters.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        paragraph.innerHTML = runMarkup(sliceRuns(piece.runs, 0, mid));
        if (fits()) lo = mid;
        else hi = mid - 1;
      }
      // Prefer a sentence/word boundary near the end of the available space.
      const segment = characters.slice(0, lo).join('');
      const boundary = Math.max(segment.lastIndexOf(' '), segment.lastIndexOf('。'), segment.lastIndexOf('；'));
      const length = boundary >= segment.length * .9 ? Array.from(segment.slice(0, boundary + 1)).length : lo;
      paragraph.innerHTML = runMarkup(sliceRuns(piece.runs, 0, length));
      paragraph.dataset.blockEnd = piece.start + length;
      finishPage();
      piece = { ...piece, prefix: '', marker: '', continuation: Boolean(piece.marker || piece.continuation),
        text: characters.slice(length).join(''), runs: sliceRuns(piece.runs, length), start: piece.start + length };
    }
  }
  if (content.childElementCount) finishPage();
  measure.replaceChildren();
  return pages;
}

export class Preview {
  constructor() {
    this.scroll = document.getElementById('preview-scroll');
    this.pages = document.getElementById('pages');
    this.zoom = null;
    this.page = 0;
    this.count = 1;
    new ResizeObserver(() => this.resize()).observe(this.scroll);
    this.scroll.addEventListener('scroll', () => this.syncPage(), { passive: true });
  }

  render(resume) {
    const pages = paginate(resume);
    const oldOffset = this.scroll.scrollTop;
    this.count = pages.length;
    this.pages.replaceChildren(...pages.map(page => {
      const wrapper = document.createElement('div');
      wrapper.className = 'paper-slot';
      wrapper.append(page);
      return wrapper;
    }));
    this.resize();
    this.scroll.scrollTop = oldOffset;
    this.syncPage();
  }

  resize() {
    const width = this.scroll.clientWidth;
    if (!width) return;
    this.scale = this.zoom ?? Math.max(.25, Math.min(1, (width - 58) / paperWidth));
    this.pages.style.setProperty('--preview-scale', this.scale);
    this.pages.style.setProperty('--slot-width', `${paperWidth * this.scale}px`);
    this.pages.style.setProperty('--slot-height', `${paperHeight * this.scale}px`);
    document.getElementById('zoom-level').textContent = this.zoom ? Math.round(this.scale * 100) + '%' : '适应';
  }

  setZoom(step) {
    this.zoom = step ? Math.min(1.45, Math.max(.25, (this.scale ?? .75) + step)) : null;
    this.resize();
  }

  changePage(step) {
    const index = Math.max(0, Math.min(this.count - 1, this.page + step));
    const target = this.pages.children[index];
    if (target) this.scroll.scrollTo({ top: target.offsetTop - this.pages.offsetTop, behavior: 'smooth' });
  }

  syncPage() {
    const top = this.scroll.scrollTop + this.pages.offsetTop + 24;
    const slots = Array.from(this.pages.children);
    const index = slots.findLastIndex(slot => slot.offsetTop <= top);
    this.page = Math.max(0, index);
    document.getElementById('page-position').textContent = `${this.page + 1} / ${this.count}`;
    document.querySelector('[data-action="prev-page"]').disabled = this.page === 0;
    document.querySelector('[data-action="next-page"]').disabled = this.page === this.count - 1;
  }
}
