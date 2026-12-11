import { createRecord, createResume, createSection, demoResume, id, moveItem, sectionGap, sectionTypes, templates, upgradeResume, validResume } from './model.mjs';
import { icon } from './icons.mjs';
import { contentMarkup, deliveryCheckMarkup, esc, iconButton, layoutMarkup, optimizationResults, optimizeMarkup, outlineMarkup, profileOrderMarkup } from './ui.mjs';
import { parsePastedText } from './parse.mjs';
import { analyzeResume } from './optimize.mjs';
import { paginate, Preview } from './preview.mjs';
import { PreviewEditing } from './preview-edit.mjs';
import { ageFromBirthday, profileRows } from './profile.mjs';
import { blocksFromEditor, editorMarkup, recordBlocks, replaceBodyLines, replaceBodyText, safeUrl, textFromBlocks } from './rich-text.mjs';
import { exportFilename, markdownResume, sidecarBackup, standaloneHtml } from './export.mjs';

const storageKey = 'resume-sidekick.web.v1';
const byId = name => document.getElementById(name);
const dialog = byId('dialog');
const editor = byId('editor');
const preview = new Preview();
const paperEditing = new PreviewEditing(preview.pages, {
  getResume: () => current(),
  onTarget: locatePaperField,
  onChange: syncPaperField,
  onFinish: queuePreview,
});
const openRecords = new Map();
const richSelections = new WeakMap();
let activeRichEditor;
let store = readStore();
let tab = 'content';
let selectedSection = 'profile';
let pendingImport = null;
let importRun = 0;
let confirmation = null;
let undo = null;
let previewFrame = 0;
let toastTimer;
let optimizeTimer;
let dialogOpener;
let saved = true;
let recordReview;

function readStore() {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey));
    if (raw?.version === 1 && Array.isArray(raw.resumes) && raw.resumes.length && raw.resumes.every(validResume)) {
      raw.resumes.forEach(upgradeResume);
      return raw;
    }
  } catch { /* A fresh workspace remains available when browser storage is unavailable. */ }
  const resume = demoResume();
  return { version: 1, active: resume.id, resumes: [resume] };
}

const current = () => store.resumes.find(resume => resume.id === store.active) ?? store.resumes[0];
const activeSection = () => current().sections.find(section => section.id === selectedSection);

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(store));
    saved = true;
  } catch {
    saved = false;
  }
  paintSaveState();
}

function paintSaveState() {
  byId('save-state').innerHTML = saved
    ? icon('saved', 15) + '<span>已保存</span>'
    : icon('info', 15) + '<span>保存失败</span>';
  byId('save-state').title = saved ? '更改已保存到当前浏览器' : '浏览器存储不可用，可从简历列表导出 JSON 备份';
  byId('save-state').classList.toggle('save-error', !saved);
}

function toast(message, allowUndo = false) {
  const element = byId('toast');
  element.innerHTML = `<span>${esc(message)}</span>` + (allowUndo ? '<button type="button" data-action="undo">撤销</button>' : '');
  element.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.hidden = true; }, allowUndo ? 7500 : 3700);
}

function renderOutline() {
  const resume = current();
  byId('outline').innerHTML = outlineMarkup(resume, tab === 'content' ? selectedSection : '');
  byId('section-count').textContent = String(resume.sections.length + 1);
  const options = [['profile', '基本信息'], ...resume.sections.map(section => [section.id, section.title || '未命名模块'])];
  byId('mobile-section').innerHTML = options.map(([key, title]) =>
    `<option value="${esc(key)}" ${key === selectedSection ? 'selected' : ''}>${esc(title)}</option>`).join('');
}

function renderEditor(resetScroll = false) {
  const resume = current();
  editor.innerHTML = tab === 'layout' ? layoutMarkup(resume.layout)
    : tab === 'optimize' ? optimizeMarkup(resume)
    : contentMarkup(resume, selectedSection, openRecords);
  document.querySelectorAll('[data-tab]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.tab === tab));
  });
  if (resetScroll) editor.parentElement.scrollTop = 0;
}

function queuePreview() {
  cancelAnimationFrame(previewFrame);
  previewFrame = requestAnimationFrame(() => {
    if (!paperEditing.session) renderPaper();
  });
}

function renderPaper() {
  preview.render(current());
  paperEditing.decorate();
}

function paperEditorField({ sectionId, field, record }) {
  if (record && field === 'body') return editor.querySelector(`[data-rich-record="${CSS.escape(record.id)}"]`);
  const key = record ? `record.${record.id}.${field}` : `${sectionId === 'profile' ? 'profile' : 'section'}.${field}`;
  return editor.querySelector(`[data-field="${CSS.escape(key)}"]`);
}

function locatePaperField(target) {
  const { sectionId, record } = target;
  const shouldRender = tab !== 'content' || selectedSection !== sectionId ||
    record && !editor.querySelector(`details[open][data-record="${CSS.escape(record.id)}"]`);
  if (record) openRecords.set(record.id, true);
  if (shouldRender) {
    tab = 'content';
    selectedSection = sectionId;
    renderOutline();
    renderEditor(true);
  }
  const field = paperEditorField(target);
  const detail = field?.closest('details');
  if (detail) detail.open = true;
  const panel = editor.parentElement;
  if (!field || !panel.clientHeight) return;
  const viewport = panel.getBoundingClientRect();
  const bounds = field.getBoundingClientRect();
  if (bounds.top < viewport.top + 10 || bounds.bottom > viewport.bottom - 10) {
    panel.scrollTop += bounds.top - viewport.top - 75;
  }
}

function syncPaperField(change) {
  const { sectionId, field, record, target } = change;
  const control = paperEditorField(change);
  if (control) {
    if (field === 'body') control.innerHTML = editorMarkup(recordBlocks(record));
    else control.value = target[field];
  }
  if (record) updateRecordSummary(control, record, field);
  if (sectionId !== 'profile' && !record && field === 'title') {
    editor.querySelector('h1').textContent = target.title || '未命名模块';
    renderOutline();
  }
  undo = null;
  save();
}

function updateRecordSummary(control, record, field) {
  if (!control || !['title', 'period'].includes(field)) return;
  const summary = control.closest('details').querySelector('.record-summary');
  if (field === 'title') {
    summary.querySelector('strong').textContent = record.title || '未命名条目';
  } else {
    let period = summary.querySelector('small');
    if (!period) {
      period = document.createElement('small');
      summary.append(period);
    }
    period.textContent = record.period;
    period.hidden = !record.period;
  }
}

function render(resetScroll = false) {
  byId('document-name').textContent = current().title || '未命名简历';
  paintSaveState();
  renderOutline();
  renderEditor(resetScroll);
  queuePreview();
}

function rememberChange() {
  undo = structuredClone(current());
}

function mutate(message, change, resetScroll = false) {
  rememberChange();
  change();
  save();
  render(resetScroll);
  if (message) toast(message, true);
}

function selectSection(sectionId) {
  selectedSection = sectionId;
  tab = 'content';
  renderOutline();
  renderEditor(true);
  byId('workspace').dataset.mobile = 'editor';
  byId('workspace').classList.remove('preview-focus');
}

function switchResume(resumeId) {
  store.active = resumeId;
  undo = null;
  openRecords.clear();
  tab = 'content';
  selectedSection = 'profile';
  preview.scroll.scrollTop = 0;
  save();
  dialog.close();
  render(true);
}

function addResume(resume) {
  store.resumes.unshift(resume);
  switchResume(resume.id);
}

function openDialog(title, body, footer = '', wide = false) {
  dialog.classList.toggle('wide-dialog', wide);
  dialog.innerHTML = `<header class="dialog-header"><h2 id="dialog-title">${esc(title)}</h2>${iconButton('close-dialog', 'close', '关闭')}</header>
    <div class="dialog-body">${body}</div>${footer ? '<footer class="dialog-footer">' + footer + '</footer>' : ''}`;
  if (!dialog.open) {
    dialogOpener = document.activeElement;
    dialog.showModal();
  }
}

function libraryDialog() {
  const resume = current();
  openDialog('我的简历', `
    <label class="field library-search"><span>查找简历</span><input type="search" id="library-search" placeholder="按版本名称或求职岗位搜索"></label>
    <div class="library-list">${store.resumes.map(item => `<div class="library-row ${item.id === resume.id ? 'active' : ''}">
      <button class="library-document" type="button" data-action="switch-resume" data-value="${esc(item.id)}">
        <span class="library-icon">${icon('file', 19)}</span><span><strong>${esc(item.title || '未命名简历')}</strong>
        <small>${item.sections.length + 1} 个模块${item.id === resume.id ? ' · 当前编辑' : ''}</small></span></button>
      ${iconButton('delete-resume', 'trash', '删除简历', false, `data-value="${esc(item.id)}"`)}
    </div>`).join('')}<p id="library-empty" class="empty-message" hidden>没有匹配的简历。</p></div>
    <div class="library-fields"><label class="field"><span>当前简历名称</span><input id="resume-title" value="${esc(resume.title)}"></label>
    <button class="button button-outline" type="button" data-action="rename">保存名称</button></div>
    <div class="library-actions">
      <button class="button button-outline" type="button" data-action="duplicate">${icon('copy', 17)}复制当前简历</button>
      <button class="button button-outline" type="button" data-action="backup">${icon('download', 17)}备份当前简历</button>
      <button class="button button-outline" type="button" data-action="restore">${icon('upload', 17)}恢复备份</button>
      ${resume.source?.raw ? `<button class="button button-outline" type="button" data-action="source">${icon('file', 17)}查看识别原文</button>` : ''}
    </div>`,
  `<button class="button button-outline" type="button" data-action="import">${icon('upload', 17)}导入简历</button>
   <button class="button button-outline" type="button" data-action="new-resume">${icon('plus', 17)}新建空白简历</button>
   <button class="button button-primary" type="button" data-action="job-copy">${icon('copy', 17)}创建岗位副本</button>`, true);
}

function jobCopyDialog() {
  const resume = current();
  openDialog('创建岗位副本', `<p class="dialog-copy">从「${esc(resume.title)}」复制内容与排版。</p>
    <label class="field"><span>副本名称</span><input id="job-copy-title" required placeholder="例如：公司名称 · Java 后端"></label>
    <label class="field"><span>求职岗位</span><input id="job-copy-role" value="${esc(resume.profile.role)}"></label>
    <label class="field"><span>岗位描述（可选）</span><textarea id="job-copy-description" rows="5" placeholder="粘贴招聘要求，可在优化建议中核对关键词。"></textarea></label>`,
    '<button class="button button-outline" type="button" data-action="library">返回</button><button class="button button-primary" type="button" data-action="create-job-copy">创建副本</button>');
  byId('job-copy-title').focus();
}

function createJobCopy() {
  const title = byId('job-copy-title');
  if (!title.value.trim()) {
    title.setCustomValidity('请填写便于辨认的副本名称。');
    title.reportValidity();
    return;
  }
  const copy = restoreCopy(current());
  copy.title = title.value.trim();
  copy.profile.role = byId('job-copy-role').value.trim();
  copy.jobDescription = byId('job-copy-description').value.trim();
  addResume(copy);
  if (copy.jobDescription) {
    tab = 'optimize';
    renderOutline();
    renderEditor(true);
  }
  toast('已创建岗位副本。');
}

function editIssue(sectionId, recordId, field) {
  if (recordId) openRecords.set(recordId, true);
  if (dialog.open) {
    dialogOpener = null;
    dialog.close();
  }
  selectSection(sectionId);
  if (!field) return;
  const selector = field === 'body' ? `[data-rich-record="${CSS.escape(recordId)}"]`
    : `[data-field="${CSS.escape(recordId ? 'record.' + recordId + '.' + field : 'profile.' + field)}"]`;
  const control = editor.querySelector(selector);
  control?.focus();
  control?.scrollIntoView({ block: 'nearest' });
}

async function aiSettingsDialog() {
  openDialog('DeepSeek 设置', `<p class="dialog-copy">点击「AI 润色」时，工坊会将当前条目的正文发送给 DeepSeek，费用由你的 API 账户承担。智能检查在本机运行。</p>
    <p class="dialog-copy" id="ai-settings-status" role="status">正在读取连接设置…</p>
    <div id="ai-settings-fields" hidden>
      <label class="field"><span>API 密钥</span><input type="password" id="ai-key" autocomplete="off" spellcheck="false" placeholder="sk-…"></label>
      <label class="field"><span>润色模型</span><select id="ai-model">
        <option value="deepseek-flash">DeepSeek Flash（默认）</option><option value="deepseek-v4-pro">DeepSeek V4 Pro</option>
      </select></label>
      <label class="ai-remember"><input type="checkbox" id="ai-remember">在此电脑上记住密钥</label>
      <p class="field-help">勾选后保存到本机服务的私有配置文件。密钥不会写入浏览器存储或简历备份。</p>
    </div>`, `
    <button type="button" class="button button-outline" data-action="close-dialog">关闭</button>
    <button type="button" class="button button-outline" data-action="ai-clear" hidden>清除密钥</button>
    <button type="button" class="button button-primary" data-action="ai-save" disabled>保存设置</button>`);
  await updateAiSettings('status');
}

async function updateAiSettings(action) {
  const status = byId('ai-settings-status');
  if (!status) return;
  const fields = byId('ai-settings-fields');
  const keyInput = byId('ai-key');
  const saveButton = dialog.querySelector('[data-action="ai-save"]');
  const clearButton = dialog.querySelector('[data-action="ai-clear"]');
  const payload = { action };
  if (action === 'save') {
    payload.key = keyInput.value.trim();
    payload.model = byId('ai-model').value;
    payload.remember = byId('ai-remember').checked;
  }
  saveButton.disabled = clearButton.disabled = true;
  try {
    const response = await fetch('./api/ai-settings', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    const result = await response.json();
    if (!status.isConnected || !dialog.open) return;
    if (!response.ok) throw new Error(result.error || '无法读取设置。');
    fields.hidden = false;
    saveButton.disabled = clearButton.disabled = false;
    clearButton.hidden = !['session', 'disk'].includes(result.storage);
    keyInput.value = '';
    keyInput.placeholder = result.configured ? '留空保留当前密钥' : 'sk-…';
    byId('ai-model').value = result.model;
    byId('ai-remember').checked = result.storage === 'disk';
    status.textContent = result.configured
      ? `已配置密钥${result.storage === 'environment' ? '（环境变量）' : result.storage === 'disk' ? '（保存在本机）' : '（本次运行有效）'}。首次润色时验证连接。`
      : '尚未配置密钥。你可以在 DeepSeek 开放平台创建密钥。';
  } catch (error) {
    if (!status.isConnected || !dialog.open) return;
    status.textContent = action === 'status' ? '无法读取 AI 设置，请刷新工坊后重试。' : error.message;
    saveButton.disabled = clearButton.disabled = false;
  }
}

function recordTextReview(recordId, mode) {
  const resume = current();
  const section = activeSection();
  const record = section?.records.find(item => item.id === recordId);
  if (!record?.body.trim()) return toast('请先填写当前条目的正文。');
  const review = { resumeId: resume.id, sectionId: section.id, recordId, before: record.body, mode };
  recordReview?.controller?.abort();
  recordReview = review;
  const heading = mode === 'check' ? '智能检查' : 'AI 润色';
  const close = '<button type="button" class="button button-outline" data-action="close-dialog">关闭</button>';
  if (mode === 'check') {
    const { edits, guidance } = analyzeResume({
      ...resume, jobDescription: '', sections: [{ ...section, visible: true, records: [record] }],
    });
    const reports = guidance.map(item => `<li><strong>${esc(item.title)}</strong><p>${esc(item.body)}</p></li>`).join('');
    const changes = edits.map(edit => `<details class="paste-panel"><summary>${esc(edit.label)}</summary>
      <p class="diff-text improved record-review-text">${esc(edit.after)}</p></details>`).join('');
    openDialog(heading, `<p class="dialog-copy">本地规则检查当前条目的表达与成果。</p>
      ${reports ? `<ul class="delivery-issues">${reports}</ul>` : ''}
      ${changes || (!reports ? '<p class="check-clear">当前条目未发现规则可识别的表达问题。</p>' : '')}`, close, true);
    return;
  }
  review.controller = new AbortController();
  openDialog(heading, '<p class="dialog-copy" id="polish-status" role="status">正在请求 DeepSeek 润色当前条目…</p>', close +
    '<button type="button" class="button button-outline" data-action="ai-settings" hidden>打开 AI 设置</button>', true);
  void fetchPolish(review, record.title || section.title, close);
}

async function fetchPolish(review, title, close) {
  const { signal } = review.controller;
  try {
    const response = await fetch('./api/polish', {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: review.before }),
    });
    const payload = await response.json();
    if (signal.aborted || recordReview !== review || !dialog.open) return;
    if (!response.ok || typeof payload.revised !== 'string') {
      byId('polish-status').textContent = payload.error || '润色失败，请重试。';
      dialog.querySelector('[data-action="ai-settings"]').hidden = ![401, 428].includes(response.status);
      return;
    }
    if (payload.revised === review.before) {
      byId('polish-status').textContent = '当前正文没有生成可采纳的改动。';
      return;
    }
    review.after = payload.revised;
    openDialog('核对 AI 润色', `<p class="dialog-copy">${esc(title)} · ${esc(payload.model)}</p>
      <p class="field-help">请核对改写后的项目事实和技术表述。采纳后才会修改正文。</p>
      <span class="diff-label">原文</span><p class="diff-text record-review-text">${esc(review.before)}</p>
      <span class="diff-label">建议稿</span><p class="diff-text improved record-review-text">${esc(review.after)}</p>`,
    close + '<button type="button" class="button button-primary" data-action="apply-polish">采纳润色</button>', true);
    dialog.querySelector('header button')?.focus({ preventScroll: true });
  } catch {
    if (!signal.aborted && recordReview === review && dialog.open && byId('polish-status')) {
      byId('polish-status').textContent = '暂时无法连接润色服务，请刷新工坊后重试。';
    }
  }
}

function applyPolish() {
  const review = recordReview;
  const resume = current();
  const section = resume.sections.find(item => item.id === review?.sectionId);
  const record = section?.records.find(item => item.id === review?.recordId);
  if (!review?.after || review.resumeId !== resume.id || record?.body !== review.before) {
    dialog.close();
    return toast('原文已有变动，请重新生成润色。');
  }
  dialogOpener = null;
  dialog.close();
  mutate('已采纳当前条目的润色。', () => replaceBodyLines(record, review.after));
}

function moduleDialog() {
  openDialog('添加模块', `<div class="module-options">${Object.entries(sectionTypes).map(([type, info]) =>
    `<button class="button button-outline" type="button" data-action="create-section" data-value="${type}">${icon(info.icon)}${info.name}</button>`).join('')}</div>`);
}

function profileOrderDialog(field, action) {
  const top = dialog.scrollTop;
  openDialog('基本信息展示顺序', profileOrderMarkup(current().profile),
    '<button class="button button-outline" type="button" data-action="profile-order-reset">恢复默认顺序</button><button class="button button-primary" type="button" data-action="close-dialog">完成</button>', true);
  if (field) {
    const key = CSS.escape(field);
    const moved = action && dialog.querySelector(`[data-action="${action}"][data-value="${key}"]:enabled`);
    (moved || dialog.querySelector(`[data-profile-row="${key}"]`))?.focus({ preventScroll: true });
  } else {
    dialog.querySelector('header button').focus({ preventScroll: true });
  }
  dialog.scrollTop = top;
  if (field) document.activeElement?.scrollIntoView({ block: 'nearest' });
}

function changeProfileOrder(field, targetRow, offset) {
  const profile = current().profile;
  const rows = profileRows(profile);
  const index = rows.findIndex(row => row.includes(field));
  if (index === -1) return;
  const from = rows[index];
  const position = from.indexOf(field);
  if (offset) {
    if (!moveItem(from, position, offset)) return;
  } else {
    if (!rows[targetRow] || index === targetRow) return;
    from.splice(position, 1);
    rows[targetRow].push(field);
  }
  profile.rows = rows;
  save();
  queuePreview();
  profileOrderDialog(field, offset === -1 ? 'profile-up' : offset === 1 ? 'profile-down' : '');
}

function confirmDialog(title, message, action) {
  confirmation = action;
  openDialog(title, `<p class="dialog-copy">${esc(message)}</p>`,
    '<button class="button button-outline" type="button" data-action="close-dialog">取消</button><button class="button button-danger" type="button" data-action="confirm">确定删除</button>');
}

function importDialog() {
  openDialog('导入简历', `
    <div class="dropzone" id="dropzone"><span class="dropzone-icon">${icon('upload', 25)}</span>
      <strong>拖放简历文件到这里</strong><p>支持 PDF（25 MB 以内）和简历工坊 JSON 编辑稿（15 MB 以内）。</p>
      <button class="button button-primary" type="button" data-action="pick-pdf">选择文件</button></div>
    <p class="import-note">${icon('lock', 15)}文件在当前浏览器中解析。导入后将建立一份独立简历。</p>
    <details class="paste-panel"><summary>粘贴已提取的简历文字</summary>
      <label class="field"><span>简历原文</span><textarea id="paste-resume" rows="7" placeholder="请保留模块标题及换行。"></textarea></label>
      <button class="button button-outline" type="button" data-action="parse-paste">识别文字</button>
    </details>`);
}

function reviewImport() {
  const resume = pendingImport;
  const source = resume.source;
  const identified = resume.sections.filter(section => section.type !== 'custom');
  const noText = source && !source.raw.trim();
  const title = source ? `${source.pages} 页 · 识别到 ${resume.sections.length} 个模块` : `识别到 ${resume.sections.length} 个模块`;
  openDialog('核对导入内容', `
    <div class="import-overview"><span class="library-icon">${icon('file')}</span><div><strong>${esc(source?.name || resume.title)}</strong><small>${title}</small></div></div>
    ${noText ? '<p class="notice">未提取到可编辑文字。若 PDF 是扫描件，请先做 OCR，再将文字粘贴到下方。</p>'
      : source?.emptyPages.length ? `<p class="notice">第 ${source.emptyPages.join('、')} 页没有识别到文字，请核对原件。</p>` : ''}
    ${!noText && !identified.length ? '<p class="notice">未可靠识别模块标题，已把文字保存在「导入内容」模块。</p>' : ''}
    ${resume.profile.name || resume.profile.role ? `<p class="import-profile"><strong>${esc(resume.profile.name)}</strong> ${esc(resume.profile.role)}</p>` : ''}
    <div class="review-sections">${resume.sections.map(section => `<span class="keyword matched">${esc(section.title)} · ${section.records.length}</span>`).join('')}</div>
    ${source ? `<details class="paste-panel" ${noText ? 'open' : ''}><summary>查看或修正识别原文</summary>
      <label class="field"><span>按当前文字重新识别</span><textarea id="import-text" rows="9">${esc(source.raw)}</textarea></label>
      <button class="button button-outline" type="button" data-action="reparse">重新识别</button></details>` : ''}
    <label class="field import-title"><span>简历名称</span><input id="import-title" value="${esc(resume.title)}"></label>`,
    `<button class="button button-outline" type="button" data-action="import">选择其他文件</button>
     <button class="button button-primary" type="button" data-action="commit-import" ${noText ? 'disabled' : ''}>${icon('check', 17)}导入并编辑</button>`, true);
}

async function importFile(file) {
  if (!file) return;
  const run = ++importRun;
  pendingImport = null;
  if (/\.json$/i.test(file.name) || file.type === 'application/json') return restoreBackup(file, run);
  openDialog('正在识别 PDF', '<p class="dialog-copy" id="import-progress" role="status">正在读取本机文件…</p>');
  try {
    const { readResumePdf } = await import('./pdf-import.mjs');
    const resume = await readResumePdf(file, (page, total) => {
      if (run === importRun) byId('import-progress').textContent = `正在识别第 ${page} / ${total} 页…`;
    });
    if (run !== importRun) return;
    pendingImport = resume;
    reviewImport();
  } catch (error) {
    if (run !== importRun) return;
    const message = error instanceof Error ? error.message : '';
    const description = /[\p{Script=Han}]/u.test(message) ? message : '无法读取这份 PDF。请重新导出文件，或粘贴已提取的文字。';
    openDialog('导入遇到问题', `<p class="notice">${esc(description)}</p>`,
      '<button class="button button-primary" type="button" data-action="import">重新选择文件</button>');
  }
}

function editField(control) {
  const key = control.dataset.field;
  if (!key) return;
  const resume = current();
  const [scope, field, property] = key.split('.');
  const value = control.type === 'checkbox' ? control.checked : control.value;
  undo = null;
  if (scope === 'profile') {
    resume.profile[field] = value;
    if (field === 'birthday') {
      const age = ageFromBirthday(value);
      const feedback = editor.querySelector('[data-age-feedback]');
      feedback.hidden = !age;
      feedback.querySelector('strong').textContent = age;
    }
  }
  if (scope === 'layout') resume.layout[field] = ['size', 'leading', 'margin'].includes(field) ? Number(value) : value;
  if (scope === 'section' && activeSection()) {
    activeSection()[field] = ['gap', 'companyGap', 'blankLineHeight'].includes(field) ? sectionGap(control.valueAsNumber) : value;
    if (field === 'title' || field === 'visible') renderOutline();
    if (field === 'title') editor.querySelector('h1').textContent = value || '未命名模块';
  }
  if (scope === 'record' && activeSection()) {
    const record = activeSection().records.find(item => item.id === field);
    if (record) {
      record[property] = property === 'companyGap' ? sectionGap(control.valueAsNumber) : value;
      updateRecordSummary(control, record, property);
    }
  }
  if (scope === 'jobDescription') {
    resume.jobDescription = value;
    clearTimeout(optimizeTimer);
    optimizeTimer = setTimeout(() => {
      const results = byId('optimization-results');
      if (results) results.innerHTML = optimizationResults(current());
    }, 140);
  }
  if (scope === 'layout' && field === 'accent') {
    editor.querySelectorAll('.swatch').forEach(button => {
      const selected = button.dataset.value === value;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  }
  save();
  if (scope !== 'jobDescription') queuePreview();
}

function downloadFile(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function downloadBackup() {
  upgradeResume(current());
  save();
  const resume = current();
  const blob = new Blob([JSON.stringify({ version: 1, resume }, null, 2)], { type: 'application/json' });
  downloadFile(blob, exportFilename((resume.title || '简历') + '-resume-backup', 'json'));
  toast('已导出当前简历的 JSON 备份。');
}

function restoreCopy(resume) {
  const copy = structuredClone(resume);
  copy.id = id();
  for (const section of copy.sections) {
    section.id = id();
    for (const record of section.records) record.id = id();
  }
  return upgradeResume(copy);
}

async function restoreBackup(file, run = ++importRun) {
  if (!file) return;
  try {
    if (file.size > 15 * 1024 * 1024) throw new Error();
    const { version, resume } = JSON.parse(await file.text());
    if (run !== importRun) return;
    if (version !== 1 || !validResume(resume)) throw new Error();
    addResume(restoreCopy(resume));
    toast('已将备份恢复为独立简历。');
  } catch {
    if (run === importRun) openDialog('无法导入编辑稿', '<p>请选择简历工坊导出的 JSON 文件，大小需在 15 MB 以内。</p>', '<button class="button button-primary" data-action="import">重新选择文件</button>');
  }
}

async function importPhoto(file, resume) {
  if (!file) return;
  if (file.size > 12 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    toast('请选择 12 MB 以内的 JPG、PNG 或 WebP 照片。');
    return;
  }
  let image;
  try {
    const { portraitData } = await import('./pdf-import.mjs');
    image = await createImageBitmap(file);
    if (current().id !== resume.id) return;
    const photo = portraitData(image, image.width, image.height);
    mutate('照片已更新。', () => { resume.profile.photo = photo; });
  } catch {
    toast('这张照片无法读取，请更换文件。');
  } finally {
    image?.close();
  }
}

function compact() {
  const resume = current();
  const layout = resume.layout;
  if (paginate(resume).length === 1) {
    toast('当前排版已经是一页。');
    return;
  }
  const candidates = [
    { margin: 14, leading: 1.4, size: layout.size },
    { margin: 12, leading: 1.4, size: Math.min(layout.size, 10) },
    { margin: 10, leading: 1.25, size: Math.min(layout.size, 9) },
  ];
  const adjusted = candidates.find(candidate => paginate({ ...resume, layout: { ...layout, ...candidate } }).length === 1);
  if (!adjusted) {
    toast('一页排不下当前内容。可先精简正文，再尝试压缩。');
    return;
  }
  mutate('已压缩到一页。', () => { Object.assign(layout, adjusted); });
}

function exportDialog() {
  const formats = [
    ['pdf', 'PDF', '保留 A4 版式，适合投递', 'pages'],
    ['html', 'HTML', '保留版式，可离线打开', 'code'],
    ['docx', 'Word (.docx)', '可编辑，分页随 Word 版式调整', 'file'],
    ['md', 'Markdown (.md)', '便于编辑和复制的文字版', 'align'],
    ['sidecar', '浏览器侧边栏 JSON', '导入求职随身简历，搜索、复制和填入资料', 'file'],
  ];
  openDialog('导出简历', `<p class="dialog-copy">选择文件格式。导出内容与当前可见模块一致。</p>
    <div class="export-detail">${icon('pages', 20)}<span>${esc(current().title || '未命名简历')}</span><strong>${paginate(current()).length} 页</strong></div>
    <div class="export-formats">${formats.map(([key, name, description, symbol]) =>
      `<button class="export-format" type="button" data-action="${key === 'pdf' ? 'export-pdf' : 'export-file'}" data-value="${key}">
        ${icon(symbol, 18)}<span><strong>${name}</strong><small>${description}</small></span></button>`).join('')}</div>
    <p id="export-status" class="field-help" role="status" hidden></p>
    ${deliveryCheckMarkup(current())}`,
    '<button class="button button-outline" type="button" data-action="close-dialog">关闭</button>');
}

function exportPdfDialog() {
  openDialog('导出 PDF', '<p class="dialog-copy">请在浏览器打印窗口选择「另存为 PDF」，并关闭「页眉和页脚」。</p>',
    '<button class="button button-outline" type="button" data-action="export">返回</button><button class="button button-primary" type="button" data-action="print">打开打印窗口</button>');
  dialog.querySelector('[data-action="print"]').focus();
}

async function exportFile(format) {
  if (!['html', 'docx', 'md', 'sidecar'].includes(format)) return;
  upgradeResume(current());
  save();
  const resume = structuredClone(current());
  const status = byId('export-status');
  const buttons = dialog.querySelectorAll('.export-format');
  buttons.forEach(button => { button.disabled = true; });
  status.hidden = false;
  status.textContent = '正在生成文件…';
  try {
    let blob;
    if (format === 'html') {
      paginate(resume); // Request the fonts used by the selected template before final pagination.
      await document.fonts.ready;
      blob = new Blob([await standaloneHtml(resume, paginate(resume))], { type: 'text/html;charset=utf-8' });
    } else if (format === 'docx') {
      const { docxResume } = await import('./export-docx.mjs');
      blob = await docxResume(resume);
    } else if (format === 'sidecar') {
      blob = new Blob([JSON.stringify(sidecarBackup(resume), null, 2)], { type: 'application/json;charset=utf-8' });
    } else {
      blob = new Blob([markdownResume(resume)], { type: 'text/markdown;charset=utf-8' });
    }
    if (!status.isConnected || !dialog.open) return;
    const extension = format === 'sidecar' ? 'sidepanel.json' : format;
    downloadFile(blob, exportFilename(resume.title || resume.profile.name, extension));
    status.textContent = '文件已生成。可在浏览器下载列表中查看。';
  } catch {
    if (status.isConnected && dialog.open) status.textContent = '未能生成文件，请刷新工坊后重试。';
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
}

function togglePreview() {
  const workspace = byId('workspace');
  if (matchMedia('(max-width: 980px)').matches) {
    workspace.dataset.mobile = workspace.dataset.mobile === 'preview' ? 'editor' : 'preview';
  } else {
    workspace.classList.toggle('preview-focus');
  }
}

function actionHandler(button) {
  const action = button.dataset.action;
  const value = button.dataset.value;
  const resume = current();
  const section = activeSection();
  const recordId = button.dataset.record;
  const actions = {
    library: libraryDialog,
    'job-copy': jobCopyDialog,
    'profile-order': () => profileOrderDialog(),
    'profile-order-reset': () => {
      delete resume.profile.rows;
      save();
      queuePreview();
      profileOrderDialog();
    },
    'profile-up': () => changeProfileOrder(value, null, -1),
    'profile-down': () => changeProfileOrder(value, null, 1),
    'record-check': () => recordTextReview(recordId, 'check'),
    'record-polish': () => recordTextReview(recordId, 'polish'),
    'apply-polish': applyPolish,
    'ai-settings': aiSettingsDialog,
    'ai-save': () => updateAiSettings('save'),
    'ai-clear': () => updateAiSettings('clear'),
    'create-job-copy': createJobCopy,
    'edit-issue': () => editIssue(value, recordId, button.dataset.target),
    import: importDialog,
    export: exportDialog,
    'export-pdf': exportPdfDialog,
    'export-file': () => exportFile(value),
    'close-dialog': () => dialog.close(),
    'pick-pdf': () => byId('pdf-file').click(),
    'parse-paste': () => {
      const text = byId('paste-resume').value.trim();
      if (text) {
        pendingImport = parsePastedText(text, '粘贴的简历');
        reviewImport();
      } else toast('请先粘贴简历文字。');
    },
    reparse: () => {
      const text = byId('import-text').value.trim();
      if (!text) return toast('请填写要识别的文字。');
      const parsed = parsePastedText(text, byId('import-title').value || pendingImport.title);
      parsed.profile.photo = pendingImport.profile.photo;
      parsed.source = { ...pendingImport.source, raw: text };
      pendingImport = parsed;
      reviewImport();
    },
    'commit-import': () => {
      if (!pendingImport) return;
      pendingImport.title = byId('import-title').value.trim() || pendingImport.title;
      addResume(pendingImport);
      pendingImport = null;
      toast('简历已导入，可核对和编辑各模块。');
    },
    'new-resume': () => {
      const blank = createResume();
      blank.sections.push(createSection('summary'), createSection('skills'), createSection('work'), createSection('education'));
      addResume(blank);
    },
    'switch-resume': () => switchResume(value),
    rename: () => {
      resume.title = byId('resume-title').value.trim() || '未命名简历';
      save();
      render();
      libraryDialog();
      toast('简历名称已保存。');
    },
    duplicate: () => {
      const copy = restoreCopy(resume);
      copy.title += ' · 副本';
      addResume(copy);
      toast('已创建可独立编辑的副本。');
    },
    'delete-resume': () => {
      const target = store.resumes.find(item => item.id === value);
      if (!target) return;
      confirmDialog('删除简历', `将从当前浏览器移除「${target.title}」。`, () => {
        store.resumes = store.resumes.filter(item => item.id !== target.id);
        if (!store.resumes.length) store.resumes = [createResume()];
        switchResume(target.id === resume.id ? store.resumes[0].id : resume.id);
        toast('简历已删除。');
      });
    },
    backup: downloadBackup,
    restore: () => byId('backup-file').click(),
    source: () => openDialog('PDF 识别原文', `<label class="field"><span>${esc(resume.source.name)}</span><textarea rows="16" readonly>${esc(resume.source.raw)}</textarea></label>`,
      '<button class="button button-outline" type="button" data-action="library">返回我的简历</button>', true),
    confirm: () => { const perform = confirmation; confirmation = null; perform?.(); },
    'add-section': moduleDialog,
    'create-section': () => {
      if (!sectionTypes[value]) return;
      const added = createSection(value);
      dialog.close();
      mutate('已添加模块。', () => {
        resume.sections.push(added);
        selectedSection = added.id;
        tab = 'content';
      }, true);
    },
    'add-record': () => {
      const record = createRecord();
      openRecords.set(record.id, true);
      mutate('已添加条目。', () => section.records.push(record));
      const card = Array.from(editor.querySelectorAll('details')).find(item => item.dataset.record === record.id);
      card?.querySelector('input, [contenteditable]')?.focus();
      card?.scrollIntoView({ block: 'nearest' });
    },
    'shift-section-up': () => mutate('模块已上移。', () => moveItem(resume.sections, resume.sections.indexOf(section), -1)),
    'shift-section-down': () => mutate('模块已下移。', () => moveItem(resume.sections, resume.sections.indexOf(section), 1)),
    'remove-section': () => confirmDialog('删除模块', `将删除「${section.title || '未命名模块'}」及其条目。`, () => {
      dialog.close();
      mutate('模块已删除。', () => {
        resume.sections = resume.sections.filter(item => item.id !== section.id);
        selectedSection = 'profile';
      }, true);
    }),
    'shift-record-up': () => mutate('条目已上移。', () => moveItem(section.records, section.records.findIndex(item => item.id === recordId), -1)),
    'shift-record-down': () => mutate('条目已下移。', () => moveItem(section.records, section.records.findIndex(item => item.id === recordId), 1)),
    'remove-record': () => mutate('条目已删除。', () => { section.records = section.records.filter(item => item.id !== recordId); }),
    photo: () => byId('photo-file').click(),
    'remove-photo': () => mutate('照片已移除。', () => { resume.profile.photo = ''; }),
    template: () => mutate(null, () => {
      resume.layout.template = value;
      resume.layout.accent = templates[value].color;
    }),
    color: () => mutate(null, () => { resume.layout.accent = value; }),
    compact,
    'reset-layout': () => mutate('已恢复默认排版。', () => { resume.layout = createResume().layout; }),
    'apply-edit': () => {
      const edit = analyzeResume(resume).edits.find(item => item.recordId === recordId && item.key === value);
      if (!edit) return;
      const item = resume.sections.find(item => item.id === edit.sectionId).records.find(item => item.id === recordId);
      mutate('已采纳建议。', () => { replaceBodyText(item, edit.after, edit.key === 'results-first'); });
    },
    undo: () => {
      if (!undo || undo.id !== resume.id) return;
      store.resumes[store.resumes.indexOf(resume)] = undo;
      undo = null;
      if (selectedSection !== 'profile' && !activeSection()) selectedSection = 'profile';
      save();
      render();
      toast('已撤销上一次操作。');
    },
    'toggle-preview': togglePreview,
    'toggle-paper-edit': () => {
      paperEditing.toggle();
      button.setAttribute('aria-pressed', String(paperEditing.enabled));
      byId('preview-edit-status').textContent = paperEditing.enabled ? '点选文字直接编辑' : '与编辑同步';
    },
    'zoom-in': () => preview.setZoom(.1),
    'zoom-out': () => preview.setZoom(-.1),
    'zoom-fit': () => preview.setZoom(null),
    'prev-page': () => preview.changePage(-1),
    'next-page': () => preview.changePage(1),
    print: async () => {
      dialog.close();
      paperEditing.session?.element.blur();
      upgradeResume(current());
      save();
      renderPaper();
      const families = new Set(['Resume Sans SC']);
      if (current().layout.font === 'serif' || current().layout.template === 'editorial') {
        families.add('Resume Serif SC');
      }
      await Promise.all([...families].flatMap(family =>
        ['400', '700'].map(weight => document.fonts.load(weight + ' 12px "' + family + '"', '中文核心抽象'))));
      await document.fonts.ready;
      renderPaper();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      document.title = current().title || '简历';
      try {
        window.print();
      } finally {
        document.title = '简历工坊';
      }
    },
  };
  actions[action]?.();
}

function syncRichContent(control) {
  const record = activeSection()?.records.find(item => item.id === control.dataset.richRecord);
  if (!record) return;
  const blocks = blocksFromEditor(control);
  const text = textFromBlocks(blocks);
  if (text === record.body && JSON.stringify(blocks) === JSON.stringify(record.bodyBlocks)) return;
  record.bodyBlocks = blocks;
  record.body = text;
  undo = null;
  save();
  queuePreview();
}

function updateRichToolbar(control) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !control.contains(selection.getRangeAt(0).commonAncestorContainer)) return;
  richSelections.set(control, selection.getRangeAt(0).cloneRange());
  if (activeRichEditor !== control) {
    activeRichEditor?.closest('.rich-field')?.querySelectorAll('[aria-pressed="true"]').forEach(button => button.setAttribute('aria-pressed', 'false'));
    activeRichEditor = control;
  }
  control.closest('.rich-field').querySelectorAll('button[aria-pressed]').forEach(button => {
    button.setAttribute('aria-pressed', String(document.queryCommandState(button.dataset.richCommand)));
  });
}

function richCommand(control, command) {
  const selection = window.getSelection();
  if (!selection) return;
  const inControl = selection.rangeCount && control.contains(selection.getRangeAt(0).commonAncestorContainer);
  const stored = inControl ? selection.getRangeAt(0).cloneRange() : richSelections.get(control);
  const range = stored && control.contains(stored.commonAncestorContainer) ? stored : new Range();
  if (!control.contains(range.commonAncestorContainer)) {
    range.selectNodeContents(control);
    range.collapse(false);
  }
  let value = null;
  if (command === 'createLink') {
    if (range.collapsed) return toast('请先选中要添加链接的文字。');
    const url = window.prompt('输入链接地址。留空可移除所选链接。', 'https://');
    if (url === null) return;
    if (!url.trim()) command = 'unlink';
    else {
      value = safeUrl(url);
      if (!value) return toast('请输入有效的 HTTP、HTTPS 或邮件链接。');
    }
  }
  control.focus({ preventScroll: true });
  selection.removeAllRanges();
  selection.addRange(range);
  document.execCommand(command, false, value);
  syncRichContent(control);
  updateRichToolbar(control);
}

document.querySelectorAll('[data-icon]').forEach(element => {
  element.innerHTML = icon(element.dataset.icon);
});

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.richCommand) richCommand(button.closest('.rich-field').querySelector('[contenteditable]'), button.dataset.richCommand);
  else if (button.dataset.action) actionHandler(button);
  else if (button.dataset.section) selectSection(button.dataset.section);
  else if (button.dataset.tab) {
    tab = button.dataset.tab;
    renderOutline();
    renderEditor(true);
  }
});
editor.addEventListener('input', event => {
  if (event.target.matches('[data-rich-record]')) syncRichContent(event.target);
  else editField(event.target);
});
editor.addEventListener('change', event => {
  const control = event.target;
  if (control.type === 'number' && /\.(?:gap|companyGap|blankLineHeight)$/.test(control.dataset.field)) {
    control.value = sectionGap(control.valueAsNumber) ?? '';
  }
});
editor.addEventListener('mousedown', event => {
  if (event.target.closest('[data-rich-command]')) event.preventDefault();
});
editor.addEventListener('keydown', event => {
  const control = event.target.closest('[data-rich-record]');
  const command = { b: 'bold', i: 'italic' }[event.key.toLowerCase()];
  if (!control || !command || (!event.metaKey && !event.ctrlKey) || event.altKey) return;
  event.preventDefault();
  richCommand(control, command);
});
editor.addEventListener('paste', event => {
  if (!event.target.closest('[data-rich-record]')) return;
  event.preventDefault();
  const text = event.clipboardData?.getData('text/plain');
  if (text) document.execCommand('insertText', false, text);
});
editor.addEventListener('drop', event => {
  if (event.target.closest('[data-rich-record]')) event.preventDefault();
});
document.addEventListener('selectionchange', () => {
  const anchor = window.getSelection()?.anchorNode;
  const control = (anchor instanceof Element ? anchor : anchor?.parentElement)?.closest('[data-rich-record]');
  if (control) updateRichToolbar(control);
});
editor.addEventListener('toggle', event => {
  if (event.target.matches('details[data-record]')) openRecords.set(event.target.dataset.record, event.target.open);
}, true);
byId('mobile-section').addEventListener('change', event => selectSection(event.target.value));
dialog.addEventListener('input', event => {
  if (event.target.id === 'job-copy-title') event.target.setCustomValidity('');
  if (event.target.id !== 'library-search') return;
  const query = event.target.value.trim().toLocaleLowerCase();
  const matches = new Set(store.resumes.filter(item =>
    [item.title, item.profile.role].some(text => text.toLocaleLowerCase().includes(query))).map(item => item.id));
  dialog.querySelectorAll('.library-row').forEach(row => {
    row.hidden = !matches.has(row.querySelector('.library-document').dataset.value);
  });
  byId('library-empty').hidden = matches.size > 0;
});
dialog.addEventListener('change', event => {
  const { profileRow } = event.target.dataset;
  if (profileRow) changeProfileOrder(profileRow, Number(event.target.value), 0);
});
for (const [input, callback] of [['pdf-file', importFile], ['photo-file', file => importPhoto(file, current())], ['backup-file', restoreBackup]]) {
  byId(input).addEventListener('change', event => {
    const file = event.target.files[0];
    event.target.value = '';
    callback(file);
  });
}
dialog.addEventListener('close', () => {
  // A previous close event can arrive after another dialog has opened.
  if (dialog.open) return;
  if (byId('ai-key')) byId('ai-key').value = '';
  importRun++;
  confirmation = null;
  recordReview?.controller?.abort();
  recordReview = null;
  dialogOpener?.focus();
});
for (const eventName of ['dragover', 'dragleave', 'drop']) {
  dialog.addEventListener(eventName, event => {
    const target = event.target.closest('#dropzone');
    if (!target) return;
    event.preventDefault();
    target.classList.toggle('dragging', eventName === 'dragover');
    if (eventName === 'drop') importFile(event.dataTransfer.files[0]);
  });
}
window.addEventListener('beforeprint', () => {
  paperEditing.session?.element.blur();
  renderPaper();
});
window.addEventListener('storage', event => {
  if (event.key !== storageKey || !event.newValue) return;
  const incoming = readStore();
  paperEditing.session?.element.blur();
  store.resumes = incoming.resumes;
  if (!store.resumes.some(resume => resume.id === store.active)) store.active = incoming.active;
  if (!activeSection()) selectedSection = 'profile';
  undo = null;
  render();
});

save();
render(true);
document.fonts.ready.then(queuePreview);
document.fonts.addEventListener('loadingdone', queuePreview);
