import { companyHeadings, dividers, dividerOverrides, profileFields, sectionGap, sectionTypes, templates } from './model.mjs';
import { analyzeResume, deliveryChecks } from './optimize.mjs';
import { icon } from './icons.mjs';

import { editorMarkup, esc, recordBlocks } from './rich-text.mjs';
import { ageFromBirthday, extraProfileFields, profileRows } from './profile.mjs';

export { esc };

export function profileOrderMarkup(profile) {
  const names = { ...profileFields, ...extraProfileFields, ageDisplay: '年龄／生日' };
  const rows = profileRows(profile);
  return `<p class="dialog-copy">调整姓名下方各字段的位置。空字段和已隐藏的资料会自动跳过。</p>
    <div class="profile-order">${rows.map((fields, row) => `<fieldset><legend>第 ${row + 1} 行</legend>
      ${fields.length ? fields.map((field, index) => {
        const name = names[field];
        const data = `data-value="${field}"`;
        return `<div class="profile-order-item"><span>${esc(name)}</span>
          <select aria-label="${esc(name)}所在行" data-profile-row="${field}">
            ${rows.map((_, index) => `<option value="${index}" ${index === row ? 'selected' : ''}>第 ${index + 1} 行</option>`).join('')}
          </select>
          ${iconButton('profile-up', 'arrowUp', name + '上移', index === 0, data)}
          ${iconButton('profile-down', 'arrowDown', name + '下移', index === fields.length - 1, data)}
        </div>`;
      }).join('') : '<p class="field-help">这一行为空</p>'}
    </fieldset>`).join('')}</div>`;
}

export function iconButton(action, glyph, label, disabled = false, data = '') {
  return `<button class="icon-button" type="button" data-action="${action}" title="${label}" aria-label="${label}" ${disabled ? 'disabled' : ''} ${data}>${icon(glyph)}</button>`;
}

function input(label, model, value, placeholder = '', attributes = '') {
  return `<label class="field"><span>${label}</span><input data-field="${esc(model)}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${attributes}></label>`;
}

function toggle(label, field, checked) {
  return `<label class="toggle-row"><span>${label}</span><input type="checkbox" class="switch" data-field="${field}" ${checked ? 'checked' : ''}></label>`;
}

function select(label, model, value, choices) {
  const options = choices.map(([key, name]) => `<option value="${esc(key)}" ${String(key) === String(value) ? 'selected' : ''}>${esc(name)}</option>`).join('');
  return `<label class="field"><span>${label}</span><select data-field="${model}">${options}</select></label>`;
}

function spacingInput(label, model, value, placeholder = '留空使用默认值') {
  return input(label, model, sectionGap(value) ?? '', placeholder, 'type="number" min="0" max="36" step="0.5"');
}

export function outlineMarkup(resume, selected) {
  const item = (key, title, glyph, hidden = false) =>
    `<button class="outline-item ${selected === key ? 'selected' : ''}" data-section="${esc(key)}" type="button" ${selected === key ? 'aria-current="true"' : ''}>
      <span class="outline-icon">${icon(glyph, 17)}</span><span class="outline-name">${esc(title)}</span>
      ${hidden ? `<span class="outline-indicator" title="预览中已隐藏">${icon('hidden', 15)}</span>` : selected === key ? `<span class="outline-indicator">${icon('right', 14)}</span>` : ''}
    </button>`;
  return item('profile', '基本信息', 'user') + resume.sections.map(section =>
    item(section.id, section.title || '未命名模块', sectionTypes[section.type].icon, !section.visible)).join('');
}

function heading(title, description, glyph, actions = '') {
  return `<div class="editor-heading"><span class="heading-icon">${icon(glyph, 21)}</span>
      <div class="heading-text"><h1>${esc(title)}</h1><p>${esc(description)}</p></div>${actions}
    </div>`;
}

const richControls = [
  ['undo', '撤销编辑', 'undo'], ['redo', '重做编辑', 'redo'],
  ['bold', '加粗', 'bold'], ['italic', '斜体', 'italic'],
  ['justifyLeft', '左对齐', 'align'], ['justifyCenter', '居中', 'center'], ['justifyRight', '右对齐', 'rightAlign'],
  ['insertUnorderedList', '项目符号列表', 'list'], ['insertOrderedList', '编号列表', 'numbered'],
  ['createLink', '添加链接', 'link'], ['removeFormat', '清除文字格式', 'clear'],
];

function richField(record, allowReview) {
  const buttons = richControls.map(([command, label, glyph]) => `<button type="button" class="icon-button" data-rich-command="${command}" aria-label="${label}" title="${label}" ${/^(?:bold|italic|justify|insert)/.test(command) ? 'aria-pressed="false"' : ''}>${icon(glyph, 16)}</button>`).join('');
  return `<div class="field body-field"><span>内容</span><div class="rich-field">
    <div class="rich-controls" role="group" aria-label="文字格式">${buttons}</div>
    <div class="rich-editor" contenteditable="true" role="textbox" aria-multiline="true"
      aria-label="内容" data-rich-record="${esc(record.id)}" data-placeholder="输入描述，选中文字可设置格式。">${editorMarkup(recordBlocks(record))}</div>
  </div>
  ${allowReview ? `<div class="record-review-actions" aria-label="正文优化">
    <button type="button" class="button button-outline button-small" data-action="record-check" data-record="${esc(record.id)}">${icon('check', 15)}智能检查</button>
    <button type="button" class="button button-outline button-small" data-action="record-polish" data-record="${esc(record.id)}">${icon('spark', 15)}AI 润色</button>
  </div>` : ''}</div>`;
}

export function contentMarkup(resume, sectionId, openRecords) {
  const profile = resume.profile;
  if (sectionId === 'profile') {
    const field = (key, placeholder, attributes) => input(profileFields[key] || extraProfileFields[key], 'profile.' + key, profile[key], placeholder, attributes);
    const calculatedAge = ageFromBirthday(profile.birthday);
    return heading('基本信息', '编辑简历页首、联系方式和求职意向。', 'user') +
      `<div class="editor-card">
        <div class="card-heading"><h2>个人资料</h2><button type="button" class="button button-outline button-small" data-action="profile-order">调整展示顺序</button></div>
        <div class="field-grid">
          ${field('name', '你的姓名', 'autocomplete="name"')}
          ${input('现居城市', 'profile.location', profile.location, '例如：杭州')}
          ${field('phone', '你的手机号码', 'type="tel" autocomplete="tel"')}
          ${field('email', '你的联系邮箱', 'type="email" autocomplete="email"')}
          ${field('experience', '例如：9 年工作经验')}
          ${field('educationLevel', '例如：本科', 'list="education-options"')}
          <div class="span-two">${input('GitHub / 个人主页', 'profile.website', profile.website, '例如：https://github.com/yourname')}</div>
          <div class="span-two">${field('portfolio', '例如：https://example.com/work')}</div>
        </div>
        <datalist id="education-options"><option value="专科"><option value="本科"><option value="硕士"><option value="博士"></datalist>
        <details class="profile-extras">
          <summary>年龄、生日与其他可选信息</summary>
          <div class="field-grid">
            ${field('gender', '选填', 'list="gender-options"')}
            ${field('ethnicity', '选填')}
            ${field('birthday', '', 'type="date"')}
            ${field('age', '未填写生日时可手动输入', 'type="number" min="0" max="130" step="1"')}
            ${select('年龄／生日展示', 'profile.ageDisplay', profile.ageDisplay, [['hidden', '隐藏'], ['age', '显示年龄'], ['birthday', '显示生日']])}
            <div class="age-feedback" data-age-feedback ${calculatedAge ? '' : 'hidden'}>按生日计算：<strong>${esc(calculatedAge)}</strong> 岁</div>
            <div class="span-two">${field('details', '其他希望出现在页首的说明')}</div>
          </div>
          <div class="profile-toggles">
            ${toggle('显示性别', 'profile.showGender', profile.showGender)}
            ${toggle('显示民族', 'profile.showEthnicity', profile.showEthnicity)}
          </div>
        </details>
        <datalist id="gender-options"><option value="男"><option value="女"></datalist>
      </div>
      <div class="editor-card">
        <div class="card-heading"><h2>求职意向</h2></div>
        <div class="field-grid">
          <div class="span-two">${field('role', '例如：Java 后端工程师')}</div>
          ${field('status', '如：在职看机会', 'list="job-status-options"')}
          ${field('availability', '如：一个月内到岗', 'list="availability-options"')}
          ${field('targetLocation', '如：杭州 / 远程')}
          ${field('salary', '如：25–30K / 月')}
        </div>
        <datalist id="job-status-options"><option value="在职看机会"><option value="离职"><option value="自由职业"><option value="应届毕业生"></datalist>
        <datalist id="availability-options"><option value="随时到岗"><option value="两周内到岗"><option value="一个月内到岗"><option value="到岗时间可协商"></datalist>
        <div class="profile-toggles">${toggle('在简历中显示薪资', 'profile.showSalary', profile.showSalary)}</div>
      </div>
      <div class="editor-card">
        ${select('基本信息下分隔线', 'layout.profileDivider', resume.layout.profileDivider || 'default', Object.entries(dividerOverrides))}
      </div>
      <div class="editor-card photo-card">
        <div class="photo-thumb">${/^data:image\/(?:jpeg|png|webp);base64,/.test(profile.photo) ? `<img alt="简历照片" src="${esc(profile.photo)}">` : icon('image', 24)}</div>
        <div class="photo-copy"><h2>个人照片</h2><p>可选，支持 JPG、PNG、WebP</p></div>
        ${profile.photo ? iconButton('remove-photo', 'trash', '移除照片') : ''}
        <button class="button button-outline button-small" type="button" data-action="photo">${profile.photo ? '更换' : '上传'}</button>
      </div>`;
  }

  const sectionIndex = resume.sections.findIndex(section => section.id === sectionId);
  const section = resume.sections[sectionIndex];
  if (!section) return '';
  const isWork = section.type === 'work';
  const companyOptions = Object.entries(companyHeadings);
  const showMetadata = ['work', 'projects', 'education', 'custom'].includes(section.type);
  const actions = `<div class="heading-actions">${iconButton('shift-section-up', 'arrowUp', '上移模块', sectionIndex === 0)}
    ${iconButton('shift-section-down', 'arrowDown', '下移模块', sectionIndex === resume.sections.length - 1)}
    ${iconButton('remove-section', 'trash', '删除模块')}</div>`;
  return heading(section.title || '未命名模块', '修改内容、显示方式与模块顺序。', sectionTypes[section.type].icon, actions) +
    `<div class="editor-card section-settings"><div class="field-grid">
      ${input('模块名称', 'section.title', section.title)}
      ${select('正文格式', 'section.format', section.format, [['paragraphs', '段落'], ['bullets', '项目符号']])}
      ${select('模块下划线', 'section.divider', section.divider || 'default', Object.entries(dividerOverrides))}
      ${spacingInput('与上一模块的距离（pt）', 'section.gap', section.gap)}
    </div>
    ${isWork ? `<div class="work-layout-fields">
      <div class="card-heading"><h2>工作经历排版</h2></div>
      <div class="field-grid">
        ${select('默认公司标题', 'section.companyHeading', section.companyHeading || 'inline', companyOptions)}
        ${spacingInput('默认公司间距（pt）', 'section.companyGap', section.companyGap)}
        ${spacingInput('正文空行高度（pt）', 'section.blankLineHeight', section.blankLineHeight, '例如 6，留空按行距')}
      </div>
      <p class="field-help">在项目之间留一条空行，再设置它的高度。公司间距只用于同页公司之间。</p>
    </div>` : ''}
    <label class="toggle-row section-visibility"><span>${icon(section.visible ? 'eye' : 'hidden', 17)}在简历中显示</span><input type="checkbox" class="switch" data-field="section.visible" ${section.visible ? 'checked' : ''}></label></div>
    <div class="records">
      ${section.records.map((record, index) => {
        const key = `record.${record.id}`;
        const hasMetadata = showMetadata || record.title || record.subtitle || record.period;
        const open = openRecords.has(record.id) ? openRecords.get(record.id) : index === 0;
        const title = record.title || (hasMetadata ? `条目 ${index + 1}` : '正文内容');
        const recordData = `data-record="${esc(record.id)}"`;
        return `<details class="editor-card record-card" ${recordData} ${open ? 'open' : ''}>
          <summary><span class="record-summary"><strong>${esc(title)}</strong>
            ${record.period ? `<small>${esc(record.period)}</small>` : ''}</span>${icon('chevron', 16)}</summary>
          <div class="record-fields">
            ${hasMetadata ? `<div class="field-grid">
              <div class="span-two">${input(section.type === 'work' ? '公司 / 组织' : section.type === 'education' ? '学校 / 机构' : '标题', key + '.title', record.title)}</div>
              ${input('职位 / 副标题', key + '.subtitle', record.subtitle)}
              ${input('时间', key + '.period', record.period, '例如：2022.04 – 至今')}
              ${isWork ? `
                ${select('公司标题展示', key + '.companyHeading', record.companyHeading || '', [['', '跟随模块'], ...companyOptions])}
                ${spacingInput('公司前间距（pt）', key + '.companyGap', record.companyGap, '留空跟随模块')}
              ` : ''}
            </div>` : ''}
            <label class="toggle-row"><span>从新页开始</span><input type="checkbox" class="switch" data-field="${esc(key)}.pageBreakBefore" ${record.pageBreakBefore === true ? 'checked' : ''}></label>
            ${richField(record, ['summary', 'skills', 'work', 'projects', 'custom'].includes(section.type))}
            <div class="record-actions">
              ${iconButton('shift-record-up', 'arrowUp', '上移条目', index === 0, recordData)}
              ${iconButton('shift-record-down', 'arrowDown', '下移条目', index === section.records.length - 1, recordData)}
              ${iconButton('remove-record', 'trash', '删除条目', false, recordData)}
            </div>
          </div>
        </details>`;
      }).join('')}
    </div>
    <button class="add-section add-record" type="button" data-action="add-record">${icon('plus', 17)}添加条目</button>`;
}

export function layoutMarkup(layout) {
  const swatches = ['#245c4c', '#244e8f', '#684483', '#9b5040', '#343943'];
  return heading('排版设置', '调整整份简历的版式，预览会重新分页。', 'sliders') +
    `<div class="editor-card">
      <div class="card-heading"><h2>简历模板</h2></div>
      <div class="template-grid">${Object.entries(templates).map(([key, template]) => `<button class="template-option ${layout.template === key ? 'selected' : ''}" type="button" data-action="template" data-value="${key}" aria-pressed="${layout.template === key}">
        <span class="template-thumb thumb-${key}" style="--swatch:${template.color}"><i></i><i></i><i></i><i></i><i></i></span>
        <strong>${template.name}</strong><small>${template.description}</small>
      </button>`).join('')}</div>
    </div>
    <div class="editor-card">
      <div class="card-heading"><h2>字体与间距</h2></div>
      <div class="field-grid">
        ${select('正文字体', 'layout.font', layout.font, [['system', '现代无衬线'], ['serif', '宋体 / 衬线']])}
        ${select('字号', 'layout.size', layout.size, [9, 9.5, 10, 10.5, 11, 11.5, 12, 13].map(size => [size, size + ' pt']))}
        ${select('行距', 'layout.leading', layout.leading, [[1.25, '紧凑'], [1.4, '适中'], [1.5, '标准'], [1.65, '宽松'], [1.8, '舒展']])}
        ${select('页边距', 'layout.margin', layout.margin, [10, 12, 14, 16, 18, 20, 24].map(margin => [margin, margin + ' mm']))}
        ${select('全局模块下划线', 'layout.divider', layout.divider || 'default', Object.entries(dividers))}
      </div>
      <div class="color-field"><span>主题颜色</span><div class="swatches">${swatches.map(color => `<button type="button" class="swatch ${layout.accent === color ? 'selected' : ''}" style="--swatch:${color}" data-action="color" data-value="${color}" aria-label="颜色 ${color}" aria-pressed="${layout.accent === color}"></button>`).join('')}
      <input type="color" data-field="layout.accent" value="${esc(layout.accent)}" aria-label="自定义颜色"></div></div>
      <div class="toggle-stack">
        <label class="toggle-row"><span>显示个人照片</span><input type="checkbox" class="switch" data-field="layout.photo" ${layout.photo ? 'checked' : ''}></label>
        <label class="toggle-row"><span>显示页码</span><input type="checkbox" class="switch" data-field="layout.numbers" ${layout.numbers ? 'checked' : ''}></label>
      </div>
    </div>
    <div class="layout-action-row"><button type="button" class="button button-outline" data-action="compact">${icon('pages', 17)}尝试压缩为一页</button><button type="button" class="button button-quiet" data-action="reset-layout">恢复默认</button></div>`;
}

export function deliveryCheckMarkup(resume) {
  const issues = deliveryChecks(resume);
  return `<section class="editor-card delivery-checks" aria-label="投递前检查">
    <div class="card-heading"><h2>投递前检查</h2><span class="section-count">${issues.length} 项需核对</span></div>
    ${issues.length ? `<ul class="delivery-issues">${issues.map(item => `<li>
      <div><strong>${esc(item.title)}</strong><p>${esc(item.body)}</p></div>
      <button type="button" class="button button-quiet button-small" data-action="edit-issue"
        data-value="${esc(item.sectionId)}" data-record="${esc(item.recordId)}" data-target="${esc(item.field)}">去核对</button>
    </li>`).join('')}</ul>` : '<p class="check-clear">联系方式、任职时间和正文未发现规则可识别的异常。</p>'}
  </section>`;
}

export function optimizationResults(resume) {
  const { matched, missing, keywords, edits, guidance } = analyzeResume(resume);
  const renderTags = (list, className) => list.map(name => `<span class="keyword ${className}">${esc(name)}</span>`).join('');
  return `${deliveryCheckMarkup(resume)}${resume.jobDescription.trim() ? `<div class="editor-card match-card"><div class="card-heading"><h2>岗位关键词</h2>${keywords ? `<span class="section-count">${matched.length} / ${keywords} 已覆盖</span>` : ''}</div>
    ${keywords ? `<p>基于岗位描述中识别出的技术词。</p>
      ${matched.length ? `<div class="keyword-row"><span>已在简历中出现</span><div>${renderTags(matched, 'matched')}</div></div>` : ''}
      ${missing.length ? `<div class="keyword-row"><span>可核对是否有对应经历</span><div>${renderTags(missing, 'missing')}</div></div>` : ''}`
    : '<p>暂未识别到技术关键词。可以粘贴完整的岗位要求。</p>'}</div>` : ''}
    <div class="suggestion-list"><div class="card-heading"><h2>检查结果</h2><span class="section-count">${edits.length + guidance.length} 项</span></div>
      ${!edits.length && !guidance.length ? '<p class="empty-message">当前内容通过了基础表达检查。</p>' : ''}
      ${edits.map(edit => `<details class="editor-card suggestion"><summary><span><strong>${esc(edit.label)}</strong><small>${esc(edit.title)}</small></span>${icon('chevron', 16)}</summary>
        <div class="suggestion-body"><span class="diff-label">原文</span><p class="diff-text">${esc(edit.before)}</p>
        <span class="diff-label">建议</span><p class="diff-text improved">${esc(edit.after)}</p>
        <button class="button button-primary button-small" type="button" data-action="apply-edit" data-record="${esc(edit.recordId)}" data-value="${esc(edit.key)}">${icon('check', 15)}采纳修改</button></div></details>`).join('')}
      ${guidance.map(guide => `<div class="editor-card guidance"><div><strong>${esc(guide.title)}</strong><p>${esc(guide.body)}</p></div>
        <button class="button button-quiet button-small" type="button" data-section="${esc(guide.sectionId)}">前往编辑</button></div>`).join('')}
    </div>`;
}

export function optimizeMarkup(resume) {
  return heading('优化建议', '检查表达与岗位匹配，逐条确认后应用。', 'spark') +
    `<div class="editor-card"><div class="card-heading"><h2>目标岗位描述</h2><span class="local-label">${icon('lock', 13)}本地分析</span></div>
    <label class="field"><span>岗位描述（可选）</span><textarea rows="5" data-field="jobDescription" placeholder="粘贴岗位要求，查看技术关键词覆盖情况。">${esc(resume.jobDescription)}</textarea></label>
    </div><div id="optimization-results">${optimizationResults(resume)}</div>`;
}
