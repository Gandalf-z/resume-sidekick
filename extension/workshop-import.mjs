const PROFILE_LABELS = {
  name: '姓名', role: '求职岗位', phone: '手机号', email: '邮箱', location: '所在城市',
  website: '个人主页', portfolio: '作品集', details: '补充信息', experience: '工作年限',
  educationLevel: '最高学历', status: '求职状态', availability: '到岗时间',
  targetLocation: '意向城市', salary: '期望薪资',
};

const OMIT_PROFILE_FIELDS = new Set([
  'photo', 'rows', 'age', 'ageDisplay', 'birthday', 'gender', 'ethnicity',
  'showGender', 'showEthnicity', 'showSalary',
]);

function text(value) {
  return typeof value === 'string' ? value.trim()
    : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
}

export function isWorkshopResume(value) {
  return Boolean(value && typeof value === 'object' && typeof value.id === 'string'
    && typeof value.title === 'string' && value.profile && typeof value.profile === 'object'
    && Array.isArray(value.sections));
}

function richBody(record) {
  if (typeof record.body === 'string' && record.body.trim()) return record.body.trim();
  if (!Array.isArray(record.bodyBlocks)) return '';
  return record.bodyBlocks.map(block => {
    if (!block || typeof block !== 'object') return '';
    if (typeof block.text === 'string') return block.text;
    if (Array.isArray(block.runs)) return block.runs.map(run => text(run?.text)).join('');
    return '';
  }).join('\n').trim();
}

function shortBody(body) {
  if (!body) return '';
  return body.split(/\n\s*\n/).map(part => part.trim()).find(Boolean) || body;
}

function makeItem(resume, section, record, sectionIndex, recordIndex) {
  const type = section.type;
  const sectionTitle = text(section.title) || '简历内容';
  const title = text(record.title) || sectionTitle;
  const subtitle = [text(record.subtitle), text(record.period)].filter(Boolean).join(' · ') || sectionTitle;
  const body = richBody(record);
  const fields = {};

  if (type === 'work') {
    if (text(record.title)) fields['公司名称'] = text(record.title);
    if (text(record.subtitle)) fields['职位'] = text(record.subtitle);
    if (text(record.period)) fields['任职时间'] = text(record.period);
    if (body) fields['工作内容'] = body;
  } else if (type === 'projects') {
    if (text(record.title)) fields['项目名称'] = text(record.title);
    if (text(record.subtitle)) fields['项目角色'] = text(record.subtitle);
    if (text(record.period)) fields['项目时间'] = text(record.period);
    if (body) fields['项目内容'] = body;
  } else {
    if (text(record.title)) fields['条目名称'] = text(record.title);
    if (text(record.subtitle)) fields['补充说明'] = text(record.subtitle);
    if (text(record.period)) fields['时间'] = text(record.period);
    if (body) fields['内容'] = body;
  }

  const aiSection = /\bAI\b|Agent|大模型|智能体|人工智能/i.test(sectionTitle + ' ' + title);
  const group = type === 'work' ? 'work'
    : type === 'projects' ? (aiSection ? 'ai' : 'project') : 'custom';
  const source = {
    type: 'resume-workshop',
    resumeId: resume.id,
    resumeTitle: text(resume.title),
    sectionId: text(section.id) || String(sectionIndex),
    recordId: text(record.id) || String(recordIndex),
  };

  return {
    id: `workshop:${resume.id}:${source.sectionId}:${source.recordId}`,
    title,
    subtitle,
    group,
    short: shortBody(body),
    long: body,
    fields,
    favorite: false,
    source,
  };
}

export function workshopResumeToSidecarItems(resume) {
  if (!isWorkshopResume(resume)) throw new TypeError('Invalid Resume Workshop resume');
  const items = [];
  const profile = resume.profile || {};
  Object.entries(profile).forEach(([key, value]) => {
    if (OMIT_PROFILE_FIELDS.has(key) || typeof value !== 'string' || !value.trim()) return;
    const label = PROFILE_LABELS[key] || key;
    const content = value.trim();
    items.push({
      id: `workshop:${resume.id}:profile:${key}`,
      title: label,
      subtitle: text(resume.title) || '来自简历工坊',
      group: 'basic',
      short: content,
      long: content,
      fields: { 字段: label, 值: content },
      favorite: false,
      source: { type: 'resume-workshop', resumeId: resume.id, resumeTitle: text(resume.title), sectionId: 'profile', recordId: key },
    });
  });

  resume.sections.forEach((section, sectionIndex) => {
    if (!section || section.visible === false || !Array.isArray(section.records)) return;
    section.records.forEach((record, recordIndex) => {
      if (!record || typeof record !== 'object') return;
      const body = richBody(record);
      if (![record.title, record.subtitle, record.period, body].some(value => text(value))) return;
      items.push(makeItem(resume, section, record, sectionIndex, recordIndex));
    });
  });

  return items;
}

export function mergeSidecarItems(existingItems, incoming) {
  if (!Array.isArray(existingItems) || !incoming || !Array.isArray(incoming.items)) {
    throw new TypeError('Invalid Sidekick import merge input');
  }
  const incomingIds = new Set(incoming.items.map(item => String(item?.id || '')).filter(Boolean));
  const sourceResumeIds = new Set(incoming.workshopResumeIds || []);
  let items = existingItems.slice();
  let removed = 0;
  if (incoming.sourceType === 'workshop' && sourceResumeIds.size) {
    const before = items.length;
    items = items.filter(item => !(item.source?.type === 'resume-workshop'
      && sourceResumeIds.has(String(item.source.resumeId))
      && !incomingIds.has(String(item.id))));
    removed = before - items.length;
  }

  const byId = new Map(items.map(item => [String(item.id), item]));
  let added = 0;
  let updated = 0;
  incoming.items.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object') return;
    const id = text(raw.id) || 'imported-' + index;
    const old = byId.get(id);
    byId.set(id, { ...old, ...raw, id, favorite: old?.favorite ?? raw.favorite ?? false });
    if (old) updated += 1;
    else added += 1;
  });
  return { items: Array.from(byId.values()), added, updated, removed };
}

export function parseSidecarImport(data) {
  if (Array.isArray(data)) {
    return { items: data, lastUsed: {}, sourceType: 'sidecar', workshopResumeIds: [] };
  }
  if (!data || typeof data !== 'object') throw new TypeError('Unsupported import format');

  if (Array.isArray(data.resumeSidecarItems)) {
    return {
      items: data.resumeSidecarItems,
      lastUsed: data.resumeSidecarLastUsed && typeof data.resumeSidecarLastUsed === 'object'
        ? data.resumeSidecarLastUsed : {},
      sourceType: 'sidecar',
      workshopResumeIds: [],
    };
  }

  const resumes = isWorkshopResume(data.resume) ? [data.resume]
    : Array.isArray(data.resumes) && data.resumes.length && data.resumes.every(isWorkshopResume) ? data.resumes : null;
  if (!resumes) throw new TypeError('No Resume Workshop resume found');

  const items = resumes.flatMap(workshopResumeToSidecarItems);
  if (!items.length) throw new TypeError('The selected resume has no importable content');
  return {
    items,
    lastUsed: {},
    sourceType: 'workshop',
    workshopResumeIds: resumes.map(resume => resume.id),
  };
}
