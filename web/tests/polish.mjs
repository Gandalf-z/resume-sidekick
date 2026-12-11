import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createPolishService, reviewPolishedLines } from '../local-polish.mjs';

const text = '职责：主要负责使用 Redis 构建查询服务。\n\n成果：核心接口稳定支撑 2 万+ QPS。';
const lines = ['职责：基于 Redis 构建查询服务。', '成果：核心接口稳定支撑 2 万+ QPS。'];
assert.equal(reviewPolishedLines(text, lines), lines.join('\n\n'));
assert.equal(reviewPolishedLines(text, [lines[0], lines[1].replace('+', '')]), null);
assert.equal(reviewPolishedLines(text, [lines[0], lines[1].replace('2 万', '3 万')]), null);
assert.equal(reviewPolishedLines(text, [lines[0].replace('职责：', ''), lines[1]]), null);
assert.equal(reviewPolishedLines(text, [lines[0]]), null);

const folder = await mkdtemp(join(tmpdir(), 'resume-polish-test-'));
try {
  const settingsFile = join(folder, '.env.deepseek.local');
  const key = 'sk-synthetic-test-credential';
  let calls = 0;
  let upstreamStatus = 200;
  let selected = 'deepseek-flash';
  const options = { settingsFile, envKey: '', async fetchImpl(url, request) {
    calls++;
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(request.headers.Authorization, 'Bearer ' + key);
    assert.equal(request.redirect, 'error');
    const body = JSON.parse(request.body);
    assert.equal(body.model, selected);
    assert.deepEqual(JSON.parse(body.messages[1].content), text.split('\n').filter(Boolean));
    assert.deepEqual(body.response_format, { type: 'json_object' });
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ lines }) } }] }, { status: upstreamStatus });
  } };
  let service = createPolishService(options);
  async function call(action, body, { origin = 'http://127.0.0.1:4173' } = {}) {
    const request = Readable.from([Buffer.from(JSON.stringify(body))]);
    request.url = '/web/api/' + action;
    request.headers = { host: '127.0.0.1:4173', origin, 'content-type': 'application/json' };
    const response = new EventEmitter();
    response.writeHead = status => { response.status = status; return response; };
    response.end = json => { response.json = JSON.parse(json); };
    await service(request, response, 4173);
    assert.ok(!JSON.stringify(response.json).includes(key), '密钥不能出现在响应中');
    return response;
  }
  assert.equal((await call('polish', { text }, { origin: 'https://example.com' })).status, 403);
  assert.equal((await call('polish', { text })).status, 428);
  assert.equal((await call('ai-settings', { action: 'save', key, model: selected, remember: true })).json.storage, 'disk');
  assert.equal((await stat(settingsFile)).mode & 0o777, 0o600);
  assert.equal(JSON.parse(await readFile(settingsFile, 'utf8')).key, key);
  assert.equal(calls, 0);
  service = createPolishService(options);
  assert.equal((await call('ai-settings', { action: 'status' })).json.configured, true);
  assert.equal((await call('polish', { text, privateProfile: '不会转发' })).json.revised, lines.join('\n\n'));
  selected = 'deepseek-v4-pro';
  assert.equal((await call('ai-settings', { action: 'save', model: selected, remember: true })).json.model, selected);
  upstreamStatus = 402;
  assert.equal((await call('polish', { text })).status, 402);
  assert.equal(calls, 2);
  assert.equal((await call('ai-settings', { action: 'clear' })).json.configured, false);
  await assert.rejects(stat(settingsFile), { code: 'ENOENT' });
} finally {
  await rm(folder, { recursive: true, force: true });
}
console.log('PASS: DeepSeek 调用协议、正文与指标校验、密钥状态及权限');
