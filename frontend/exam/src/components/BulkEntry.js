import React, { useRef, useState } from 'react';
import { extractFromDocx, extractFromPdf, imageToken, imagesInText, prepareImage, splitQuestions } from '../utils/bulkExtract';

const readAsDataUrl = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
});

export default function BulkEntry({ onProcessed, onClear, currentIndex, total }) {
    const [bulkText, setBulkText] = useState('');
    const [images, setImages] = useState({}); // id -> { id, url, name, width, height }
    const [isProcessing, setIsProcessing] = useState(false);
    const [notice, setNotice] = useState('');
    const textareaRef = useRef(null);

    const sections = splitQuestions(bulkText);
    const used = imagesInText(bulkText, images);

    const addImages = list => setImages(current => ({ ...current, ...Object.fromEntries(list.map(img => [String(img.id), img])) }));

    const insertAtCaret = value => {
        const textarea = textareaRef.current;
        const start = textarea ? textarea.selectionStart : bulkText.length;
        const end = textarea ? textarea.selectionEnd : bulkText.length;
        setBulkText(current => `${current.slice(0, start)}${value}${current.slice(end)}`);
    };

    const handleFileUpload = async event => {
        const file = event.target.files[0];
        if (!file) return;
        setIsProcessing(true);
        setNotice('');
        try {
            let result = { text: '', images: [], skipped: 0 };
            const name = file.name.toLowerCase();
            if (file.type === 'text/plain' || name.endsWith('.txt')) result.text = await file.text();
            else if (name.endsWith('.docx')) result = await extractFromDocx(await file.arrayBuffer());
            else if (name.endsWith('.pdf')) result = await extractFromPdf(await file.arrayBuffer());
            else { alert('Unsupported file. Use .txt, .docx, or .pdf'); return; }
            setBulkText(result.text);
            setImages(Object.fromEntries(result.images.map(img => [String(img.id), img])));
            const parts = [];
            if (result.images.length) parts.push(`${result.images.length} image${result.images.length === 1 ? '' : 's'} extracted and attached to their questions`);
            if (result.skipped) parts.push(`${result.skipped} picture${result.skipped === 1 ? '' : 's'} could not be read (unsupported format) and ${result.skipped === 1 ? 'was' : 'were'} skipped`);
            setNotice(parts.join('. '));
        } catch (err) {
            alert('Error reading file: ' + err.message);
        } finally {
            setIsProcessing(false);
            event.target.value = '';
        }
    };

    // Pictures pasted (for example copied from Word) or chosen by hand are tokenised straight into the text.
    const addImageFiles = async files => {
        const added = [];
        for (const file of files) {
            if (!file.type.startsWith('image/')) continue;
            const record = await prepareImage(await readAsDataUrl(file), file.name || 'pasted image');
            if (record) added.push(record);
        }
        if (!added.length) return;
        addImages(added);
        insertAtCaret(added.map(img => `\n${imageToken(img)}\n`).join(''));
        setNotice(`${added.length} image${added.length === 1 ? '' : 's'} added at the cursor`);
    };

    const handlePaste = event => {
        const files = [...(event.clipboardData?.files || [])].filter(file => file.type.startsWith('image/'));
        if (!files.length) return;
        event.preventDefault();
        addImageFiles(files);
    };

    const removeImage = id => {
        setBulkText(current => current.replace(new RegExp(`\\n?\\[IMAGE:${String(id).replace('.', '\\.')}:\\d+x\\d+px\\]\\n?`, 'g'), '\n'));
        setImages(current => { const copy = { ...current }; delete copy[String(id)]; return copy; });
    };

    const handleProcess = () => {
        if (!sections.length) return;
        const pool = Object.fromEntries(used.map(img => [String(img.id), img]));
        onProcessed(sections, pool);
    };

    const handleClear = () => {
        if (window.confirm('Clear all bulk entry data?')) {
            setBulkText('');
            setImages({});
            setNotice('');
            onClear();
        }
    };

    return (
        <div className="bg-blue-50 border-2 border-blue-200 rounded-xl p-4 mb-6">
            <h3 className="font-bold text-blue-800 mb-3">📋 Bulk Entry</h3>

            {total > 0 && (
                <div className="mb-3 p-2 bg-blue-100 rounded text-sm text-blue-800 font-semibold">
                    Processing question {currentIndex + 1} of {total}
                </div>
            )}

            <div className="mb-3 flex flex-wrap items-center gap-2">
                <label className="cursor-pointer bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm inline-flex items-center gap-2">
                    {isProcessing ? 'Reading file & images...' : '📁 Browse File (.txt, .docx, .pdf)'}
                    <input type="file" accept=".txt,.docx,.pdf" onChange={handleFileUpload} className="hidden" disabled={isProcessing} />
                </label>
                <label className="cursor-pointer bg-white hover:bg-blue-100 text-blue-700 border border-blue-300 px-3 py-2 rounded-lg text-sm inline-flex items-center gap-2">
                    🖼 Add image at cursor
                    <input type="file" accept="image/*" multiple className="hidden"
                        onChange={event => { addImageFiles([...event.target.files]); event.target.value = ''; }} />
                </label>
                <span className="text-xs text-blue-700">Pictures in Word and PDF files are extracted automatically and kept with the question they belong to.</span>
            </div>

            {notice && <div className="mb-3 rounded border border-green-300 bg-green-50 px-3 py-1.5 text-sm text-green-800">{notice}</div>}

            <div className="mb-3">
                <label className="block text-sm font-bold text-blue-700 mb-1">Questions (separate with a blank line; you can paste images here too)</label>
                <textarea
                    ref={textareaRef}
                    value={bulkText}
                    onChange={event => setBulkText(event.target.value)}
                    onPaste={handlePaste}
                    rows={8}
                    className="w-full px-3 py-2 border-2 border-blue-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="Paste questions separated by blank lines..."
                />
                <p className="mt-1 text-xs text-gray-600">
                    A line like <code>[IMAGE:…]</code> is a picture. Move it to change where it appears, or delete it to leave the picture out.
                </p>
            </div>

            {used.length > 0 && (
                <div className="mb-3">
                    <div className="text-xs font-semibold text-blue-700 mb-1">Images found ({used.length})</div>
                    <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto">
                        {used.map((img, index) => (
                            <div key={img.id} className="relative rounded border border-blue-200 bg-white p-1">
                                <img src={img.url} alt={`Bulk image ${index + 1}`} className="h-16 w-auto max-w-[120px] object-contain" />
                                <button type="button" onClick={() => removeImage(img.id)} title="Remove this image"
                                    className="absolute -right-1 -top-1 h-4 w-4 rounded-full bg-red-600 text-[10px] leading-4 text-white">×</button>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            <div className="flex gap-2">
                <button
                    type="button"
                    onClick={handleProcess}
                    disabled={!sections.length}
                    className="flex-1 bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50"
                >
                    Process ({sections.length} questions{used.length ? `, ${used.length} images` : ''})
                </button>
                <button
                    type="button"
                    onClick={handleClear}
                    className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
                >
                    Clear
                </button>
            </div>
        </div>
    );
}
