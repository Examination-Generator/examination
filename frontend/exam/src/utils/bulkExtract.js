import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';

// Reads questions out of .txt / .docx / .pdf files for bulk entry. Pictures found in a document are turned into
// inline images ([IMAGE:id:WxHpx] tokens) placed right where they appear, so a picture that belongs to a question
// travels with that question.

const MAX_DISPLAY_WIDTH = 400;
const MAX_DISPLAY_HEIGHT = 500;
const MAX_STORED_WIDTH = 800;
const SMALL_BYTES = 150000;

export const imageToken = img => `[IMAGE:${img.id}:${img.width}x${img.height}px]`;
export const IMAGE_TOKEN_GLOBAL = /\[IMAGE:([\d.]+):(\d+)x(\d+)px\]/g;

export const splitQuestions = text => text.split(/\n\s*\n/).map(section => section.trim()).filter(Boolean);

// Images whose token appears in the text.
export const imagesInText = (text, pool) => {
    const ids = new Set([...text.matchAll(IMAGE_TOKEN_GLOBAL)].map(match => match[1]));
    return Object.values(pool || {}).filter(img => ids.has(String(img.id)));
};

const loadImage = src => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('image could not be decoded'));
    image.src = src;
});

// Decodes the picture, keeps it small enough to save with the question, and sizes it for the page.
export async function prepareImage(dataUrl, name = 'image') {
    let image;
    try { image = await loadImage(dataUrl); } catch { return null; }
    const naturalW = image.naturalWidth || image.width;
    const naturalH = image.naturalHeight || image.height;
    if (naturalW < 16 || naturalH < 16) return null;

    let url = dataUrl;
    if (naturalW > MAX_STORED_WIDTH || dataUrl.length > SMALL_BYTES) {
        const scale = Math.min(1, MAX_STORED_WIDTH / naturalW);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(naturalW * scale));
        canvas.height = Math.max(1, Math.round(naturalH * scale));
        const context = canvas.getContext('2d');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL('image/jpeg', 0.82);
        if (compressed.length < dataUrl.length) url = compressed;
    }
    let width = Math.min(naturalW, MAX_DISPLAY_WIDTH);
    let height = Math.round((naturalH * width) / naturalW);
    if (height > MAX_DISPLAY_HEIGHT) { height = MAX_DISPLAY_HEIGHT; width = Math.round((naturalW * height) / naturalH); }
    return { id: Date.now() + Math.random(), url, name, width: Math.max(20, width), height: Math.max(20, height) };
}

// ---- Word (.docx) ------------------------------------------------------------------------------------------------------
export async function extractFromDocx(arrayBuffer) {
    const converted = await mammoth.convertToHtml({ arrayBuffer }, {
        convertImage: mammoth.images.imgElement(async image => ({ src: `data:${image.contentType};base64,${await image.read('base64')}` })),
    });
    const doc = new DOMParser().parseFromString(converted.value, 'text/html');

    const images = [];
    let skipped = 0;
    const byElement = new Map();
    const elements = [...doc.querySelectorAll('img')];
    for (let i = 0; i < elements.length; i += 1) {
        const record = await prepareImage(elements[i].getAttribute('src') || '', `Image ${images.length + 1}`);
        if (record) { byElement.set(elements[i], record); images.push(record); } else skipped += 1;
    }

    const inline = node => {
        let out = '';
        node.childNodes.forEach(child => {
            if (child.nodeType === 3) out += child.nodeValue;
            else if (child.nodeName === 'IMG') { const record = byElement.get(child); if (record) out += `\n${imageToken(record)}\n`; }
            else if (child.nodeName === 'BR') out += '\n';
            else out += inline(child);
        });
        return out;
    };
    const clean = text => text.replace(/ /g, ' ').split('\n').map(line => line.replace(/[ \t]+/g, ' ').trim()).filter((line, index, all) => line || (index > 0 && index < all.length - 1)).join('\n').trim();

    const blocks = [];
    const NUMBERED = /^(?:Q(?:uestion)?\.?\s*)?\d{1,3}\s*[.)]\s+\S/i;
    const push = (text, starts) => { const value = clean(text); if (value) blocks.push({ text: value, starts: starts || NUMBERED.test(value) }); };
    [...doc.body.children].forEach(element => {
        const tag = element.tagName;
        if (tag === 'UL' || tag === 'OL') element.querySelectorAll(':scope > li').forEach(li => push(inline(li), true));
        else if (tag === 'TABLE') push([...element.querySelectorAll('tr')].map(row => [...row.children].map(cell => clean(inline(cell)).replace(/\n/g, ' ')).join(' | ')).join('\n'));
        else push(inline(element));
    });
    return { text: assemble(blocks), images, skipped };
}

// Pictures that stand alone belong to the question just before them. When the document numbers its questions
// (1. 2. 3. or a Word list), paragraphs without a number are the rest of the previous question; otherwise every
// paragraph is its own question.
function assemble(blocks) {
    const numbered = blocks.filter(block => block.starts).length >= 2;
    let out = '';
    blocks.forEach(({ text, starts }) => {
        const value = text.trim();
        if (!value) return;
        const imageOnly = !value.replace(IMAGE_TOKEN_GLOBAL, '').trim();
        const continuation = imageOnly || (numbered && !starts);
        out += out ? (continuation ? '\n' : '\n\n') + value : value;
    });
    return out;
}

// ---- PDF ---------------------------------------------------------------------------------------------------------------
const multiply = (m, n) => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

const getPdfObject = (page, name) => new Promise(resolve => {
    try { (name.startsWith('g_') ? page.commonObjs : page.objs).get(name, resolve); } catch { resolve(null); }
});

function pdfImageToDataUrl(img) {
    if (!img) return null;
    const canvas = document.createElement('canvas');
    canvas.width = img.width; canvas.height = img.height;
    const context = canvas.getContext('2d');
    if (img.bitmap) { context.drawImage(img.bitmap, 0, 0); return canvas.toDataURL('image/png'); }
    if (!img.data) return null;
    const { width, height, data } = img;
    const out = context.createImageData(width, height);
    if (data.length === width * height * 4) out.data.set(data);
    else if (data.length === width * height * 3) { for (let i = 0, j = 0; i < data.length; i += 3, j += 4) { out.data[j] = data[i]; out.data[j + 1] = data[i + 1]; out.data[j + 2] = data[i + 2]; out.data[j + 3] = 255; } }
    else if (data.length === width * height) { for (let i = 0, j = 0; i < data.length; i += 1, j += 4) { out.data[j] = out.data[j + 1] = out.data[j + 2] = data[i]; out.data[j + 3] = 255; } }
    else { // 1 bit per pixel, rows padded to whole bytes
        const rowBytes = Math.ceil(width / 8);
        for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
            const bit = (data[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1;
            const j = (y * width + x) * 4; out.data[j] = out.data[j + 1] = out.data[j + 2] = bit ? 255 : 0; out.data[j + 3] = 255;
        }
    }
    context.putImageData(out, 0, 0);
    return canvas.toDataURL('image/png');
}

const signature = dataUrl => `${dataUrl.length}:${dataUrl.slice(-80)}`;

// Load the PDF engine inside the page itself (pdf.js then runs without a separate worker
// file). This avoids "Setting up fake worker failed" when the worker asset cannot be served.
async function ensurePdfWorker() {
    if (typeof window !== 'undefined' && window.pdfjsWorker && window.pdfjsWorker.WorkerMessageHandler) return;
    try {
        await import('pdfjs-dist/build/pdf.worker.entry');
    } catch (e) {
        // fall back to the CDN copy of the matching version
        pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;
    }
}

export async function extractFromPdf(arrayBuffer) {
    await ensurePdfWorker();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const pages = [];
    const seen = new Map();

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();

        // text → lines
        const lines = [];
        let current = null;
        content.items.forEach(item => {
            if (typeof item.str !== 'string') return;
            const x = item.transform[4]; const y = item.transform[5];
            const h = Math.abs(item.height) || Math.abs(item.transform[3]) || 10;
            if (current && Math.abs(y - current.y) <= h * 0.5) {
                if (item.str && x - current.endX > h * 0.15 && !current.text.endsWith(' ') && !item.str.startsWith(' ')) current.text += ' ';
                current.text += item.str; current.endX = x + (item.width || 0); current.h = Math.max(current.h, h);
            } else if (item.str.trim()) {
                if (current) lines.push(current);
                current = { y, text: item.str, endX: x + (item.width || 0), h };
            }
        });
        if (current) lines.push(current);
        lines.forEach(line => { line.text = line.text.replace(/\s+/g, ' ').trim(); });
        const textLines = lines.filter(line => line.text);

        // pictures → position on the page
        const found = [];
        const opList = await page.getOperatorList();
        const OPS = pdfjsLib.OPS;
        let ctm = [1, 0, 0, 1, 0, 0]; const stack = [];
        for (let i = 0; i < opList.fnArray.length; i += 1) {
            const fn = opList.fnArray[i]; const args = opList.argsArray[i];
            if (fn === OPS.save) stack.push(ctm.slice());
            else if (fn === OPS.restore) ctm = stack.pop() || ctm;
            else if (fn === OPS.transform) ctm = multiply(ctm, args);
            else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintJpegXObject) {
                const widthPt = Math.hypot(ctm[0], ctm[1]); const heightPt = Math.hypot(ctm[2], ctm[3]);
                if (widthPt < 24 || heightPt < 24) continue; // bullets, rules, decoration
                const ys = [ctm[5], ctm[5] + ctm[1], ctm[5] + ctm[3], ctm[5] + ctm[1] + ctm[3]];
                found.push({ arg: args[0], top: Math.max(...ys), bottom: Math.min(...ys), inline: fn === OPS.paintInlineImageXObject });
            }
        }
        const pictures = [];
        for (let i = 0; i < found.length; i += 1) {
            const object = found[i].inline ? found[i].arg : await getPdfObject(page, found[i].arg);
            const url = pdfImageToDataUrl(object);
            if (!url) continue;
            const key = signature(url);
            const entry = seen.get(key) || new Set(); entry.add(pageNumber); seen.set(key, entry);
            pictures.push({ url, key, top: found[i].top, bottom: found[i].bottom });
        }
        pages.push({ textLines, pictures });
    }

    // A picture that repeats on three or more pages is a logo / letterhead, not part of a question.
    const repeated = new Set([...seen.entries()].filter(([, set]) => set.size >= 3).map(([key]) => key));
    const images = [];
    let skipped = 0;
    let out = '';
    const SEPARATOR = { attach: '\n', newline: '\n', space: ' ', para: '\n\n' };
    const append = (value, mode) => { out += out ? SEPARATOR[mode] + value : value; };

    for (const { textLines, pictures } of pages) {
        const gaps = [];
        textLines.forEach((line, index) => { if (index) { const gap = textLines[index - 1].y - line.y; if (gap > 0 && gap < line.h * 3) gaps.push(gap); } });
        gaps.sort((a, b) => a - b);
        const pitch = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 14;

        const ready = [];
        for (const picture of pictures) {
            if (repeated.has(picture.key)) continue;
            const record = await prepareImage(picture.url, `Image ${images.length + 1}`);
            if (record) { images.push(record); ready.push({ record, top: picture.top, bottom: picture.bottom }); } else skipped += 1;
        }
        ready.sort((a, b) => b.top - a.top);

        let lastY = null; let afterImage = false; let first = true;
        const flushImagesAbove = limit => {
            while (ready.length && ready[0].top >= limit) {
                const { record, bottom } = ready.shift();
                append(imageToken(record), 'attach'); lastY = bottom; afterImage = true;
            }
        };
        textLines.forEach(line => {
            flushImagesAbove(line.y);
            const numbered = /^(?:Q(?:uestion)?\s*)?\d{1,3}\s*[.)]\s+\S/i.test(line.text);
            const subItem = /^(\(?[a-zA-Z]{1,3}\)|\([ivxIVX]+\)|[•\u25AA\-–]\s)/.test(line.text);
            let mode = afterImage || subItem ? 'newline' : 'space';
            if (first) mode = !out || /[.?!:;)\]]$/.test(out.trim()) ? 'para' : mode;
            else if (lastY !== null && lastY - line.y > pitch * 1.6) mode = 'para';
            if (numbered && out) mode = 'para';
            append(line.text, mode);
            lastY = line.y; afterImage = false; first = false;
        });
        flushImagesAbove(-Infinity);
        void afterImage;
    }
    return { text: out, images, skipped };
}
