import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPolishService } from './local-polish.mjs';

const web = dirname(fileURLToPath(import.meta.url));
const root = resolve(web, '..');
const lib = resolve(root, 'extension/lib');
const host = '127.0.0.1';
const port = Number(process.env.RESUME_WEB_PORT || 4173);
const assets = new Set([
  'index.html', 'app.mjs', 'ui.mjs', 'model.mjs', 'parse.mjs', 'pdf-import.mjs', 'optimize.mjs', 'preview.mjs', 'preview-edit.mjs',
  'styles.css', 'paper.css', 'icons.mjs', 'rich-text.mjs', 'profile.mjs', 'export.mjs', 'export-docx.mjs',
  'fonts/OFL-sans.txt', 'fonts/OFL-serif.txt',
  'fonts/resume-sans-sc-400.woff2', 'fonts/resume-sans-sc-700.woff2',
  'fonts/resume-serif-sc-400.woff2', 'fonts/resume-serif-sc-700.woff2',
  'fonts/resume-sans-sc-400.ttf.gz', 'fonts/resume-sans-sc-700.ttf.gz',
  'fonts/resume-serif-sc-400.ttf.gz', 'fonts/resume-serif-sc-700.ttf.gz',
]);
const types = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', mjs: 'text/javascript; charset=utf-8', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8' };
const csp = "default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const polish = createPolishService({ settingsFile: resolve(root, '.env.deepseek.local') });

const server = createServer(async (request, response) => {
  if (request.method === 'POST' && ['/web/api/polish', '/web/api/ai-settings'].includes(request.url)) {
    await polish(request, response, server.address().port);
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  try {
    const pathname = decodeURIComponent(new URL(request.url, `http://${host}`).pathname);
    if (pathname === '/' || pathname === '/web') {
      response.writeHead(302, { Location: '/web/' }).end();
      return;
    }
    const webFile = pathname === '/web/' ? 'index.html' : pathname.slice(5);
    const file = pathname.startsWith('/web/') && assets.has(webFile)
      ? resolve(web, webFile)
      : pathname.startsWith('/extension/lib/') ? resolve(root, '.' + pathname) : null;
    if (!file || !file.startsWith(web + sep) && !file.startsWith(lib + sep)) throw new Error('Not found');
    const details = await stat(file);
    if (!details.isFile()) throw new Error('Not found');
    response.writeHead(200, {
      'Content-Type': types[file.split('.').at(-1)] || 'application/octet-stream', 'Content-Length': details.size,
      'Cache-Control': 'no-cache', 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff',
    });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).on('error', () => response.destroy()).pipe(response);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('页面不存在');
  }
});
server.listen(port, host, () => console.log(`简历工坊 · http://${host}:${server.address().port}/web/`));
