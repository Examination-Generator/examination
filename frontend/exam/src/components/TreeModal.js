import React, { useEffect, useMemo, useRef, useState } from 'react';
import { renderTextWithImages } from '../utils/renderTextWithImages';

let counter = 0;
const nextId = () => { counter += 1; return `t${counter}`; };
const newNode = () => ({ id: nextId(), e: '', l: '', r: '', c: [] });
const initialRoot = () => ({ id: nextId(), l: '', c: [newNode(), newNode()] });

const buildBalanced = (levels, branches) => {
    const make = depth => {
        const node = newNode();
        if (depth < levels) node.c = Array.from({ length: branches }, () => make(depth + 1));
        return node;
    };
    return { id: nextId(), l: '', c: Array.from({ length: branches }, () => make(1)) };
};

const depthOf = node => (node.c.length ? 1 + Math.max(...node.c.map(depthOf)) : 0);

const clean = node => {
    const out = {};
    if (node.e) out.e = node.e;
    if (node.l) out.l = node.l;
    if (node.r) out.r = node.r;
    if (node.c && node.c.length) out.c = node.c.map(clean);
    return out;
};

export const treeToToken = (orientation, titles, root, levels) => {
    const trimmedTitles = titles.slice(0, levels);
    while (trimmedTitles.length && !trimmedTitles[trimmedTitles.length - 1]) trimmedTitles.pop();
    const data = { o: orientation, n: clean(root) };
    if (trimmedTitles.length) data.t = trimmedTitles;
    return `[TREE:${encodeURIComponent(JSON.stringify(data))}]`;
};

const updateNode = (node, id, fn) => {
    if (node.id === id) return fn(node);
    return { ...node, c: node.c.map(child => updateNode(child, id, fn)) };
};
const removeNode = (node, id) => ({ ...node, c: node.c.filter(child => child.id !== id).map(child => removeNode(child, id)) });

// Text box with a small "fraction" helper so labels such as 3/12 can be typed as stacked fractions.
function LabelInput({ value, onChange, placeholder, width = 'w-24' }) {
    const ref = useRef(null);
    const [open, setOpen] = useState(false);
    const [num, setNum] = useState('');
    const [den, setDen] = useState('');
    const insert = () => {
        if (!num.trim() || !den.trim()) return;
        const token = `[FRAC:${num.trim().replace(/:/g, '∶')}:${den.trim().replace(/:/g, '∶')}]`;
        const input = ref.current;
        const start = input ? input.selectionStart ?? value.length : value.length;
        const end = input ? input.selectionEnd ?? value.length : value.length;
        onChange(value.slice(0, start) + token + value.slice(end));
        setNum(''); setDen(''); setOpen(false);
    };
    return (
        <span className="relative inline-flex items-center gap-0.5">
            <input ref={ref} value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder}
                className={`${width} border border-gray-300 rounded px-1.5 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500`} />
            <button type="button" onClick={() => setOpen(!open)} title="Insert a fraction (e.g. 3/12)"
                className="px-1 py-1 text-[11px] leading-none border border-gray-300 rounded bg-gray-50 hover:bg-blue-50">a⁄b</button>
            {open && (
                <span className="absolute z-30 top-full left-0 mt-1 flex items-center gap-1 p-1.5 bg-white border border-blue-300 rounded shadow-lg">
                    <input value={num} onChange={event => setNum(event.target.value)} placeholder="top" autoFocus className="w-12 border border-gray-300 rounded px-1 py-0.5 text-sm" />
                    <span>⁄</span>
                    <input value={den} onChange={event => setDen(event.target.value)} placeholder="bottom"
                        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); insert(); } }}
                        className="w-12 border border-gray-300 rounded px-1 py-0.5 text-sm" />
                    <button type="button" onClick={insert} className="px-2 py-0.5 text-xs bg-blue-600 text-white rounded">Add</button>
                </span>
            )}
        </span>
    );
}

function NodeEditor({ node, isRoot, onChange, onRemove, onAddChild }) {
    const isLeaf = !node.c.length;
    return (
        <div className={isRoot ? '' : 'ml-5 pl-3 border-l-2 border-gray-300'}>
            <div className="flex flex-wrap items-center gap-2 py-1">
                {!isRoot && (
                    <label className="flex items-center gap-1 text-xs text-gray-600">Branch
                        <LabelInput value={node.e} onChange={value => onChange(node.id, { e: value })} placeholder="3/12" width="w-20" />
                    </label>
                )}
                <label className="flex items-center gap-1 text-xs text-gray-600">{isRoot ? 'Start' : 'Node'}
                    <LabelInput value={node.l} onChange={value => onChange(node.id, { l: value })} placeholder={isRoot ? '(optional)' : 'B'} width="w-20" />
                </label>
                {!isRoot && isLeaf && (
                    <label className="flex items-center gap-1 text-xs text-gray-600">Result
                        <LabelInput value={node.r} onChange={value => onChange(node.id, { r: value })} placeholder="P(BB) = 6/132" width="w-36" />
                    </label>
                )}
                <button type="button" onClick={() => onAddChild(node.id)} className="px-2 py-1 text-xs rounded bg-green-600 text-white hover:bg-green-700">+ Branch</button>
                {!isRoot && <button type="button" onClick={() => onRemove(node.id)} className="px-2 py-1 text-xs rounded bg-red-100 text-red-700 hover:bg-red-200">Delete</button>}
            </div>
            {node.c.map(child => (
                <NodeEditor key={child.id} node={child} isRoot={false} onChange={onChange} onRemove={onRemove} onAddChild={onAddChild} />
            ))}
        </div>
    );
}

export default function TreeModal({ open, onClose, onInsert }) {
    const [orientation, setOrientation] = useState('h');
    const [titles, setTitles] = useState([]);
    const [root, setRoot] = useState(initialRoot);
    const [levels, setLevels] = useState(2);
    const [branches, setBranches] = useState(2);

    useEffect(() => {
        if (!open) {
            setOrientation('h');
            setTitles([]);
            setRoot(initialRoot());
            setLevels(2);
            setBranches(2);
        }
    }, [open]);

    const depth = useMemo(() => depthOf(root), [root]);
    const token = useMemo(() => treeToToken(orientation, titles, root, depth), [orientation, titles, root, depth]);

    if (!open) return null;

    const change = (id, patch) => setRoot(current => updateNode(current, id, node => ({ ...node, ...patch })));
    const addChild = id => setRoot(current => updateNode(current, id, node => ({ ...node, c: [...node.c, newNode()] })));
    const remove = id => setRoot(current => removeNode(current, id));
    const setTitle = (index, value) => setTitles(current => {
        const copy = [...current];
        while (copy.length <= index) copy.push('');
        copy[index] = value;
        return copy;
    });

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <button type="button" aria-label="Close tree diagram builder" className="absolute inset-0 bg-black/50" onClick={onClose} />
            <div className="relative z-10 bg-white rounded-xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col">
                <div className="px-6 pt-5 pb-3 border-b">
                    <h3 className="text-xl font-bold text-gray-800">Tree Diagram</h3>
                    <p className="text-sm text-gray-600">Add branches, then label the branches (fractions allowed), the nodes and the results.</p>
                </div>

                <div className="flex-1 overflow-y-auto px-6 py-4 grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div>
                        <div className="flex flex-wrap items-center gap-3 mb-3">
                            <div className="inline-flex rounded-lg border border-gray-300 overflow-hidden text-sm font-semibold">
                                <button type="button" onClick={() => setOrientation('h')} className={`px-3 py-1.5 ${orientation === 'h' ? 'bg-blue-600 text-white' : 'bg-white text-gray-700'}`}>Horizontal →</button>
                                <button type="button" onClick={() => setOrientation('v')} className={`px-3 py-1.5 ${orientation === 'v' ? 'bg-blue-600 text-white' : 'bg-white text-gray-700'}`}>Vertical ↓</button>
                            </div>
                            <div className="flex items-center gap-1 text-xs text-gray-600">
                                Quick structure
                                <select value={levels} onChange={event => setLevels(Number(event.target.value))} className="border rounded px-1 py-1">
                                    {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n} level{n > 1 ? 's' : ''}</option>)}
                                </select>
                                <select value={branches} onChange={event => setBranches(Number(event.target.value))} className="border rounded px-1 py-1">
                                    {[2, 3, 4, 5].map(n => <option key={n} value={n}>{n} branches</option>)}
                                </select>
                                <button type="button" onClick={() => setRoot(buildBalanced(levels, branches))} className="px-2 py-1 rounded bg-gray-700 text-white hover:bg-gray-800">Build</button>
                            </div>
                        </div>

                        <div className="mb-3">
                            <div className="text-xs font-semibold text-gray-600 mb-1">Level titles (optional)</div>
                            <div className="flex flex-wrap gap-2">
                                {Array.from({ length: Math.max(depth, 1) }, (_, index) => (
                                    <input key={index} value={titles[index] || ''} onChange={event => setTitle(index, event.target.value)}
                                        placeholder={`Level ${index + 1} title`} className="w-44 border border-gray-300 rounded px-2 py-1 text-sm" />
                                ))}
                            </div>
                        </div>

                        <NodeEditor node={root} isRoot onChange={change} onRemove={remove} onAddChild={addChild} />
                    </div>

                    <div>
                        <div className="text-xs font-semibold text-gray-600 mb-1">Preview</div>
                        <div className="p-4 bg-gray-50 border rounded-lg overflow-auto min-h-[200px]" style={{ color: '#111' }}>
                            {renderTextWithImages(token)}
                        </div>
                    </div>
                </div>

                <div className="flex justify-end gap-3 px-6 py-4 border-t">
                    <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg bg-gray-200">Cancel</button>
                    <button type="button" onClick={() => onInsert({ token })} className="px-4 py-2 rounded-lg bg-green-600 text-white font-semibold">Insert Tree</button>
                </div>
            </div>
        </div>
    );
}
