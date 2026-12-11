import { blocksFromEditor, recordBlocks, sliceRuns, textFromBlocks } from './rich-text.mjs';

const editable = '[data-paper-field]';
const links = ['website', 'portfolio'];
const length = text => Array.from(text).length;
const singleLine = text => text.replace(/[\r\n]+/g, ' ').replace(/\u00a0/g, ' ');

export function replacePaperFragment(blocks, index, start, end, runs) {
  const original = blocks[index];
  const updated = [
    ...sliceRuns(original.runs, 0, start),
    ...runs,
    ...sliceRuns(original.runs, end),
  ];
  return blocks.map((block, position) => position === index ? { ...block, runs: updated } : block);
}

export class PreviewEditing {
  constructor(surface, { getResume, onTarget, onChange, onFinish }) {
    Object.assign(this, { surface, getResume, onTarget, onChange, onFinish, enabled: false });
    surface.addEventListener('focusin', event => this.begin(event.target.closest(editable)));
    surface.addEventListener('focusout', event => {
      if (this.session?.element !== event.target) return;
      this.finish(this.isTarget(event.relatedTarget));
    });
    surface.addEventListener('input', event => {
      if (!event.isComposing && event.target === this.session?.element) this.update();
    });
    surface.addEventListener('compositionend', event => {
      if (event.target === this.session?.element) this.update();
    });
    surface.addEventListener('keydown', event => {
      if (event.target !== this.session?.element || event.isComposing) return;
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();
        event.target.blur();
      }
    });
    surface.addEventListener('beforeinput', event => {
      if (event.target === this.session?.element && ['insertParagraph', 'insertLineBreak'].includes(event.inputType)) {
        event.preventDefault();
      }
    });
    surface.addEventListener('paste', event => {
      if (!this.isTarget(event.target)) return;
      event.preventDefault();
      const text = event.clipboardData?.getData('text/plain');
      if (text) document.execCommand('insertText', false, singleLine(text));
    });
    surface.addEventListener('drop', event => {
      if (this.isTarget(event.target)) event.preventDefault();
    });
    surface.addEventListener('click', event => {
      if (this.enabled && event.target.closest('a')?.closest(editable)) event.preventDefault();
    });
  }

  isTarget(element) {
    return this.enabled && element instanceof Element && this.surface.contains(element) && Boolean(element.closest(editable));
  }

  toggle() {
    if (this.session) this.session.element.blur();
    this.enabled = !this.enabled;
    this.decorate();
  }

  decorate() {
    this.surface.classList.toggle('paper-editable', this.enabled);
    for (const element of this.surface.querySelectorAll(editable)) {
      if (this.enabled) {
        const rich = element.dataset.paperField === 'body';
        element.contentEditable = rich ? 'true' : 'plaintext-only';
        element.setAttribute('role', 'textbox');
        element.setAttribute('aria-label', '预览中编辑' + element.dataset.paperLabel);
        element.setAttribute('title', element.dataset.paperLabel + ' · 直接编辑');
        for (const link of element.querySelectorAll('a')) link.tabIndex = -1;
      } else {
        element.removeAttribute('contenteditable');
        element.removeAttribute('role');
        element.removeAttribute('aria-label');
        element.removeAttribute('title');
        for (const link of element.querySelectorAll('a')) link.removeAttribute('tabindex');
      }
    }
  }

  begin(element) {
    if (!this.isTarget(element) || this.session?.element === element) return;
    const resume = this.getResume();
    const { paperField: field, paperSection: sectionId, paperRecord: recordId } = element.dataset;
    const section = resume.sections.find(item => item.id === sectionId);
    const record = section?.records.find(item => item.id === recordId);
    const target = sectionId === 'profile' ? resume.profile : record ?? section;
    if (!target) return;
    const session = { element, resumeId: resume.id, field, sectionId, record, target, originalMarkup: element.innerHTML };
    session.lastMarkup = session.originalMarkup;
    if (field === 'body') {
      Object.assign(session, {
        blocks: recordBlocks(record), index: Number(element.dataset.blockIndex),
        start: Number(element.dataset.blockStart), end: Number(element.dataset.blockEnd),
      });
    } else if (links.includes(field) || !target[field]) {
      element.textContent = target[field];
      session.lastMarkup = element.innerHTML;
    }
    this.session = session;
    this.onTarget(session);
  }

  update() {
    const session = this.session;
    if (!session || this.getResume().id !== session.resumeId) return;
    const { element, field, target } = session;
    if (element.innerHTML === session.lastMarkup) return;
    session.lastMarkup = element.innerHTML;
    if (field === 'body') {
      const { blocks, index, start, end } = session;
      const edited = blocksFromEditor(element);
      const runs = edited.flatMap((block, position) => [
        ...(position ? [{ text: ' ' }] : []),
        ...block.runs.map(run => ({ ...run, text: singleLine(run.text) })),
      ]);
      session.newLength = runs.reduce((total, run) => total + length(run.text), 0);
      target.bodyBlocks = replacePaperFragment(blocks, index, start, end, runs);
      target.body = textFromBlocks(target.bodyBlocks);
      // Keep the active paragraph inside its A4 sheet if a large insertion exceeds the remaining space.
      const paper = element.closest('.paper');
      const content = element.closest('.paper-content');
      const scale = paper.getBoundingClientRect().height / paper.offsetHeight;
      if (scale) {
        const bottom = paper.getBoundingClientRect().bottom - parseFloat(getComputedStyle(paper).paddingBottom) * scale;
        const available = (bottom - element.getBoundingClientRect().top) / scale;
        if (content.getBoundingClientRect().bottom > bottom) {
          element.style.maxHeight = Math.max(18, available) + 'px';
          element.classList.add('paper-edit-scroll');
        }
      }
    } else {
      target[field] = singleLine(element.textContent).trim();
    }
    session.changed = true;
    this.onChange(session);
  }

  finish(continuing = false) {
    const session = this.session;
    if (!session) return;
    this.update();
    this.session = null;
    const { element, field, start, end, newLength } = session;
    element.style.removeProperty('max-height');
    element.classList.remove('paper-edit-scroll');
    if (!session.changed) element.innerHTML = session.originalMarkup;
    if (field === 'body' && session.changed) {
      const delta = newLength - (end - start);
      element.dataset.blockEnd = start + newLength;
      for (const piece of this.surface.querySelectorAll('[data-block-index]')) {
        if (piece === element || piece.dataset.paperRecord !== element.dataset.paperRecord ||
          Number(piece.dataset.blockIndex) !== session.index || Number(piece.dataset.blockStart) < end) continue;
        piece.dataset.blockStart = Number(piece.dataset.blockStart) + delta;
        piece.dataset.blockEnd = Number(piece.dataset.blockEnd) + delta;
      }
    }
    // Rebuild when focus leaves the paper, so the DOM and caret stay stable while moving within it.
    if (!continuing) this.onFinish();
  }
}
