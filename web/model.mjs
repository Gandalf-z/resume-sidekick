import { profileDefaults, upgradeProfile } from './profile.mjs';

const cjkCompatibilityPattern = /[\u2e80-\u2fff\uf900-\ufaff\u{2f800}-\u{2fa1f}]/gu;

// Convert compatibility radicals/ideographs to their canonical Unicode characters.
// Keep the normalization narrow: do not NFKC-normalize full-width punctuation or Latin text.
export function normalizeCjkCompatibility(value = '') {
  return String(value).replace(cjkCompatibilityPattern, character => character.normalize('NFKC'));
}

export function normalizeResumeContent(resume) {
  const visit = (value, key = '') => {
    if (typeof value === 'string') {
      return ['id', 'photo', 'raw'].includes(key) ? value : normalizeCjkCompatibility(value);
    }
    if (Array.isArray(value)) return value.map(item => visit(item, key));
    if (value && typeof value === 'object') {
      for (const [childKey, child] of Object.entries(value)) {
        if (['id', 'photo', 'raw'].includes(childKey)) continue;
        value[childKey] = visit(child, childKey);
      }
    }
    return value;
  };
  return visit(resume);
}

export const templates = {
  editorial: { name: '文稿', color: '#245c4c', description: '衬线标题 · 细线分隔' },
  modern: { name: '现代', color: '#244e8f', description: '无衬线标题 · 色带分区' },
  minimal: { name: '极简', color: '#343943', description: '黑白为主 · 简洁留白' },
};

export const sectionTypes = {
  summary: { name: '个人简介', icon: 'align', format: 'paragraphs' },
  skills: { name: '专业技能', icon: 'code', format: 'bullets' },
  work: { name: '工作经历', icon: 'briefcase', format: 'paragraphs' },
  projects: { name: '项目经历', icon: 'layers', format: 'bullets' },
  education: { name: '教育经历', icon: 'school', format: 'paragraphs' },
  awards: { name: '荣誉奖项', icon: 'award', format: 'bullets' },
  custom: { name: '自定义模块', icon: 'file', format: 'paragraphs' },
};

export const profileFields = {
  name: '姓名', role: '求职岗位', phone: '手机', email: '邮箱',
  location: '城市', website: '链接', details: '其他信息',
};

export function id() {
  return globalThis.crypto.randomUUID();
}

export function createRecord(values = {}) {
  return { id: id(), title: '', subtitle: '', period: '', body: '', ...values };
}

export function createSection(type, values = {}) {
  return {
    id: id(), type, title: sectionTypes[type].name, visible: true,
    format: sectionTypes[type].format, divider: 'default', gap: null, records: [createRecord()], ...values,
  };
}

export function createResume(title = '未命名简历') {
  return {
    id: id(), title, profile: { ...Object.fromEntries(Object.keys(profileFields).map(key => [key, ''])), ...profileDefaults(), photo: '' },
    sections: [], layout: { template: 'editorial', font: 'system', size: 10.5, leading: 1.5, margin: 16, accent: templates.editorial.color, photo: true, numbers: true },
    source: null, jobDescription: '',
  };
}

export function demoResume() {
  const resume = createResume('高级后端工程师 · 示例');
  resume.profile = {
    ...resume.profile,
    name: '林知远', role: '高级后端工程师 · Java / 分布式系统',
    phone: '138 0000 0000', email: 'lin@example.com', location: '杭州',
    website: 'https://example.com', details: '', photo: '',
  };
  resume.sections = [
    createSection('summary', { records: [createRecord({ body: '拥有 7 年后端研发经验，专注于 Java 分布式系统、搜索服务与数据处理。负责核心服务设计、交付与线上治理，能够独立推进从需求拆解到上线验证的完整研发流程。' })] }),
    createSection('skills', { records: [createRecord({ body: '服务开发：Java、Spring Boot、Spring Cloud、MyBatis\n数据与搜索：MySQL、Redis、Elasticsearch\n基础设施：Kafka、Docker、Kubernetes、Git' })] }),
    createSection('work', { records: [
      createRecord({ title: '示例科技有限公司', subtitle: '高级后端工程师 · 搜索平台', period: '2022.04 – 至今', body: '主要负责搜索平台相关功能的开发与维护，设计检索链路并推动核心服务上线。\n引入 Redis 与本地缓存，优化热点查询链路，核心接口 P95 延迟降低 32%。\n建立服务监控和告警指标，负责生产问题定位与复盘。' }),
      createRecord({ title: '云杉软件工作室', subtitle: 'Java 后端工程师', period: '2018.07 – 2022.03', body: '参与企业级 SaaS 系统的研发，完成消息处理、用户权限与开放接口模块的开发。\n基于 Kafka 改造异步处理链路，减少外部系统波动对主流程的影响。' }),
    ] }),
    createSection('projects', { records: [createRecord({ title: '统一搜索服务', subtitle: '项目负责人', body: '整合多数据源索引，支持按关键词与条件组合检索。\n设计索引重建与灰度切换流程，完成旧搜索接口平滑迁移。' })] }),
    createSection('education', { records: [createRecord({ title: '东湖大学', subtitle: '计算机科学与技术 · 本科', period: '2014.09 – 2018.06' })] }),
  ];
  return resume;
}

export function moveItem(list, index, offset) {
  const next = index + offset;
  if (index < 0 || next < 0 || next >= list.length) return false;
  [list[index], list[next]] = [list[next], list[index]];
  return true;
}

export function validResume(resume) {
  return Boolean(resume && typeof resume.id === 'string' && typeof resume.title === 'string'
    && resume.profile && Object.keys(profileFields).every(key => typeof resume.profile[key] === 'string')
    && typeof resume.profile.photo === 'string' && resume.layout && Object.hasOwn(templates, resume.layout.template)
    && typeof resume.jobDescription === 'string' && Array.isArray(resume.sections)
    && resume.sections.every(section => section && Object.hasOwn(sectionTypes, section.type) && typeof section.id === 'string'
      && typeof section.title === 'string' && Array.isArray(section.records)
      && section.records.every(record => record && ['id', 'title', 'subtitle', 'period', 'body'].every(key => typeof record[key] === 'string'))));
}

export function upgradeResume(resume) {
  resume.profile = upgradeProfile(resume.profile);
  return normalizeResumeContent(resume);
}

export function sectionGap(value) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(36, value)) : null;
}

export const dividers = {
  default: '跟随模板', solid: '实线', dashed: '虚线', none: '隐藏',
};

export const dividerOverrides = { ...dividers, default: '跟随全局' };

export function effectiveDivider(override, layout) {
  if (override && override !== 'default' && Object.hasOwn(dividers, override)) return override;
  return Object.hasOwn(dividers, layout.divider) ? layout.divider : 'default';
}

export const companyHeadings = {
  inline: '公司在左，日期在右',
  center: '公司名独立居中',
};

export function visibleRecords(section) {
  return section.records.filter(record => [record.title, record.subtitle, record.period, record.body].some(value => value.trim()));
}
