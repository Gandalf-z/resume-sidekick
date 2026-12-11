import { GlobalWorkerOptions, getDocument, OPS } from '../extension/lib/pdf.mjs';
import { pageLines, parseResume } from './parse.mjs';

const asset = path => new URL('../extension/lib/' + path, import.meta.url).href;
GlobalWorkerOptions.workerSrc = asset('pdf.worker.mjs');

export async function readResumePdf(file, onProgress = () => {}) {
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') throw new Error('请上传 PDF 文件。');
  if (file.size > 25 * 1024 * 1024) throw new Error('文件超过 25 MB。请压缩后重试。');
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()), cMapUrl: asset('cmaps/'), cMapPacked: true,
    standardFontDataUrl: asset('standard_fonts/'), useWorkerFetch: true, useWasm: false,
    isEvalSupported: false, maxImageSize: 16_000_000, verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 60) throw new Error('请上传 60 页以内的简历。');
    const lines = [];
    const emptyPages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      onProgress(number, pdf.numPages);
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const extracted = pageLines(content.items, page.getViewport({ scale: 1 }), number);
      if (extracted.length) lines.push(...extracted);
      else emptyPages.push(number);
      if (number > 1) page.cleanup();
    }
    const resume = parseResume(lines, file.name);
    if (typeof document !== 'undefined' && lines.length) {
      try { resume.profile.photo = await extractPortrait(await pdf.getPage(1)); }
      catch { /* An optional portrait must not prevent text import. */ }
    }
    resume.source = { name: file.name, pages: pdf.numPages, emptyPages, raw: lines.map(line => line.text).join('\n') };
    return resume;
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('这份 PDF 需要密码。请先另存一份已解锁的文件。');
    if (error.name === 'InvalidPDFException') throw new Error('无法读取此 PDF。请确认文件完整，或重新导出后再导入。');
    throw error;
  } finally {
    await task.destroy();
  }
}

async function extractPortrait(page) {
  const operators = await page.getOperatorList();
  const images = operators.fnArray.flatMap((op, index) => {
    if (op !== OPS.paintImageXObject) return [];
    const [key, width, height] = operators.argsArray[index];
    return width >= 80 && width / height >= .67 && width / height <= .95 ? [{ key }] : [];
  });
  if (images.length !== 1) return '';
  const { key } = images[0];
  const objects = key.startsWith('g_') ? page.commonObjs : page.objs;
  const image = await new Promise(resolve => {
    const timeout = setTimeout(() => resolve(null), 750);
    objects.get(key, value => {
      clearTimeout(timeout);
      resolve(value);
    });
  });
  if (!image) return '';
  if (image.bitmap) return portraitData(image.bitmap, image.width, image.height);
  const { width, height, data } = image;
  if (!data || ![width * height * 3, width * height * 4].includes(data.length)) return '';
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const pixels = context.createImageData(width, height);
  const stride = data.length / (width * height);
  for (let i = 0, j = 0; i < data.length; i += stride, j += 4) {
    pixels.data.set(data.subarray(i, i + 3), j);
    pixels.data[j + 3] = stride === 4 ? data[i + 3] : 255;
  }
  context.putImageData(pixels, 0, 0);
  return portraitData(canvas, width, height);
}

export function portraitData(source, width, height) {
  const scale = Math.min(1, 360 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', .87);
}
