import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_GRAPH_BOXES_X, MAX_GRAPH_BOXES_Y } from '../hooks/useDrawing';
import PlotSvg, { encodePlot, renderPlotObject } from '../utils/PlotSvg';
import {
    compileExpression, formatNumber, generateAngle, generateAxes, generateBarChart, generateCurve,
    generateHistogram, generateLineGraph, toDegrees, toRadians,
} from '../utils/plotMath';

const clampBoxes = (value, max) => Math.max(1, Math.min(max, parseInt(value, 10) || 1));
const num = (value, fallback = 0) => { const n = parseFloat(value); return Number.isFinite(n) ? n : fallback; };
const round = (value, places = 2) => { const f = Math.pow(10, places); return Math.round(value * f) / f; };
const COLORS = ['#111111', '#dc2626', '#1d4ed8', '#15803d', '#7c3aed', '#6b7280'];
const WIDTHS = [0.25, 0.4, 0.6, 0.9];

const TOOLS = [
    { id: 'select', label: 'Select', icon: '⬚', help: 'Click an object to select it; drag to move. Delete removes it.' },
    { id: 'line', label: 'Ruler line', icon: '╱', help: 'Drag to draw a straight line. Hold Shift for 15° steps.' },
    { id: 'poly', label: 'Polygon', icon: '⬠', help: 'Click each corner. Double-click or press Enter to finish.' },
    { id: 'rect', label: 'Rectangle', icon: '▭', help: 'Drag from one corner to the opposite corner.' },
    { id: 'circle', label: 'Compass', icon: '◯', help: 'Drag from the centre to set the radius.' },
    { id: 'angle', label: 'Protractor', icon: '∠', help: 'Click the vertex, then a point on each arm. The angle is measured for you.' },
    { id: 'point', label: 'Marker', icon: '×', help: 'Click to place a marker (it is named A, B, C… automatically).' },
    { id: 'join', label: 'Join points', icon: '⌒', help: 'Click markers or corners in order, then join them with straight lines or a smooth curve. Double-click or Enter to finish.' },
    { id: 'dimension', label: 'Dimension', icon: '⟷', help: 'Click two points to add a dimension line with the measured length (to scale when a scale is set).' },
    { id: 'label', label: 'Label', icon: 'A', help: 'Type the label below, then click where it should go.' },
    { id: 'measure', label: 'Measure', icon: '↔', help: 'Click two points to read the exact distance and angle.' },
];

const UNIT_MM = { mm: 1, cm: 10, m: 1000, km: 1000000 };
const dedupeLast = points => (points.length > 1 && Math.hypot(points[points.length - 1][0] - points[points.length - 2][0], points[points.length - 1][1] - points[points.length - 2][1]) < 0.01 ? points.slice(0, -1) : points);

const translate = (o, dx, dy) => {
    const copy = JSON.parse(JSON.stringify(o));
    if (copy.a) { copy.a = [o.a[0] + dx, o.a[1] + dy]; copy.b = [o.b[0] + dx, o.b[1] + dy]; }
    if (copy.pts) copy.pts = o.pts.map(p => [p[0] + dx, p[1] + dy]);
    if (typeof copy.x === 'number') { copy.x = o.x + dx; copy.y = o.y + dy; }
    return copy;
};

function CommitNum({ label, value, onCommit, step = 'any', className = '' }) {
    const [text, setText] = useState(String(value));
    useEffect(() => { setText(String(value)); }, [value]);
    const commit = () => { const n = parseFloat(text); if (Number.isFinite(n)) onCommit(n); else setText(String(value)); };
    return (
        <label className={`block text-[11px] font-semibold text-gray-600 ${className}`}>{label}
            <input type="number" step={step} value={text} onChange={event => setText(event.target.value)} onBlur={commit}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }}
                className="mt-0.5 w-full rounded border border-gray-300 px-1.5 py-1 text-sm font-normal" />
        </label>
    );
}

function Field({ label, value, onChange, type = 'number', className = '', ...rest }) {
    return (
        <label className={`block text-[11px] font-semibold text-gray-600 ${className}`}>{label}
            <input type={type} step="any" value={value} onChange={event => onChange(event.target.value)} {...rest}
                className="mt-0.5 w-full rounded border border-gray-300 px-1.5 py-1 text-sm font-normal" />
        </label>
    );
}

function Section({ title, children, defaultOpen = false }) {
    const [open, setOpen] = useState(defaultOpen);
    return (
        <div className="rounded-lg border border-gray-200 bg-white">
            <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-semibold text-gray-700">
                {title}<span className="text-gray-400">{open ? '–' : '+'}</span>
            </button>
            {open && <div className="space-y-2 border-t border-gray-100 p-3">{children}</div>}
        </div>
    );
}

const primaryBtn = 'rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700';

function GraphEditor({ onClose, onSave, section, graphBoxesX, setGraphBoxesX, graphBoxesY, setGraphBoxesY }) {
    const W = graphBoxesX * 10;
    const H = graphBoxesY * 10;
    const svgRef = useRef(null);

    const [objects, setObjects] = useState([]);
    const [past, setPast] = useState([]);
    const [future, setFuture] = useState([]);
    const [tool, setTool] = useState('select');
    const [grid, setGrid] = useState(true);
    const [snap, setSnap] = useState(1);
    const [zoom, setZoom] = useState(3);
    const [color, setColor] = useState('#111111');
    const [strokeW, setStrokeW] = useState(0.4);
    const [dashed, setDashed] = useState(false);
    const [labelText, setLabelText] = useState('A');
    const [labelSize, setLabelSize] = useState(3.5);
    const [selected, setSelected] = useState(null);
    const [draft, setDraft] = useState(null);
    const [polyPts, setPolyPts] = useState([]);
    const [anglePts, setAnglePts] = useState([]);
    const [measurePts, setMeasurePts] = useState([]);
    const [cursor, setCursor] = useState(null);
    const [tab, setTab] = useState('construct');
    const [message, setMessage] = useState('');
    const dragRef = useRef(null);
    const [scaleOn, setScaleOn] = useState(false);
    const [ratio, setRatio] = useState('100');
    const [unit, setUnit] = useState('m');
    const [lengthMode, setLengthMode] = useState('paper');
    const [autoMeasure, setAutoMeasure] = useState(false);
    const [autoProtract, setAutoProtract] = useState(false);
    const [snapObj, setSnapObj] = useState(true);
    const [autoName, setAutoName] = useState(true);
    const [joinMode, setJoinMode] = useState('straight');
    const [joinClose, setJoinClose] = useState(false);
    const [joinPts, setJoinPts] = useState([]);
    const [dimPts, setDimPts] = useState([]);

    // ---- history --------------------------------------------------------------------------------------------------
    const commit = useCallback(next => { setPast(p => [...p, objects]); setFuture([]); setObjects(next); }, [objects]);
    const add = useCallback(list => { commit([...objects, ...list]); }, [commit, objects]);
    const undo = () => { if (!past.length) return; setFuture(f => [objects, ...f]); setObjects(past[past.length - 1]); setPast(past.slice(0, -1)); setSelected(null); };
    const redo = () => { if (!future.length) return; setPast(p => [...p, objects]); setObjects(future[0]); setFuture(future.slice(1)); setSelected(null); };
    const deleteSelected = useCallback(() => { if (selected === null) return; commit(objects.filter((_, i) => i !== selected)); setSelected(null); }, [selected, commit, objects]);

    const resetTemp = () => { setDraft(null); setPolyPts([]); setAnglePts([]); setMeasurePts([]); setJoinPts([]); setDimPts([]); dragRef.current = null; };
    const chooseTool = id => { resetTemp(); setTool(id); if (id !== 'select') setSelected(null); };

    useEffect(() => {
        const onKey = event => {
            const tag = event.target && event.target.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelected(); }
            else if (event.key === 'Escape') { resetTemp(); setSelected(null); }
            else if (event.key === 'Enter' && tool === 'poly') finishPoly();
            else if (event.key === 'Enter' && tool === 'join') finishJoin();
            else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); undo(); }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    // ---- coordinates ---------------------------------------------------------------------------------------------
    const style = () => ({ k: color, ...(strokeW !== 0.4 ? { w: strokeW } : {}), ...(dashed ? { d: 1 } : {}) });
    const toMm = event => {
        const svg = svgRef.current;
        const pt = svg.createSVGPoint();
        pt.x = event.clientX; pt.y = event.clientY;
        const p = pt.matrixTransform(svg.getScreenCTM().inverse());
        return [p.x, p.y];
    };
    const snapPoint = ([x, y], shiftFrom = null, shift = false) => {
        if (snapObj && tool !== 'select' && tool !== 'label' && !shift) {
            const hit = nearestPoint([x, y]);
            if (hit) return hit;
        }
        let px = x; let py = y;
        if (shift && shiftFrom) {
            const dx = px - shiftFrom[0]; const dy = -(py - shiftFrom[1]);
            const length = Math.hypot(dx, dy);
            const angle = Math.round(toDegrees(Math.atan2(dy, dx)) / 15) * 15;
            px = shiftFrom[0] + length * Math.cos(toRadians(angle));
            py = shiftFrom[1] - length * Math.sin(toRadians(angle));
        }
        if (snap > 0) { px = Math.round(px / snap) * snap; py = H - Math.round((H - py) / snap) * snap; }
        return [Math.min(W, Math.max(0, round(px, 3))), Math.min(H, Math.max(0, round(py, 3)))];
    };
    const mathY = y => round(H - y, 2);
    const angleOf = (a, b) => { const deg = toDegrees(Math.atan2(-(b[1] - a[1]), b[0] - a[0])); return (deg + 360) % 360; };
    const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

    // ---- scale, snapping to existing points, automatic measurement ---------------------------------------------------
    const ratioN = Math.max(1e-9, num(ratio, 1));
    const unitMm = UNIT_MM[unit];
    const realOf = mm => (mm * ratioN) / unitMm;
    const fmtReal = mm => { const v = realOf(mm); return `${formatNumber(round(v, v >= 100 ? 1 : v >= 1 ? 2 : 3))} ${unit}`; };
    const fmtLen = mm => (scaleOn ? fmtReal(mm) : `${formatNumber(round(mm, 1))} mm`);
    const toPaperMm = value => (scaleOn && lengthMode === 'real' ? (value * unitMm) / ratioN : value);
    const lenUnit = scaleOn && lengthMode === 'real' ? unit : 'mm';

    const pointsOf = list => {
        const out = [];
        list.forEach(o => {
            if (o.a && o.b) out.push(o.a, o.b);
            if (o.pts) out.push(...o.pts);
            if (['m', 'c', 'a'].includes(o.t)) out.push([o.x, o.y]);
            if (o.t === 'r') out.push([o.x, o.y], [o.x + o.wd, o.y], [o.x, o.y + o.ht], [o.x + o.wd, o.y + o.ht]);
        });
        return out;
    };
    const nearestPoint = raw => {
        let best = null; let bestD = Math.max(1.5, 8 / zoom);
        pointsOf(objects).forEach(q => { const d = Math.hypot(q[0] - raw[0], q[1] - raw[1]); if (d < bestD) { bestD = d; best = q; } });
        return best ? [best[0], best[1]] : null;
    };
    const nextName = () => {
        const count = objects.filter(o => o.t === 'm').length;
        const letter = String.fromCharCode(65 + (count % 26));
        return count >= 26 ? `${letter}${Math.floor(count / 26)}` : letter;
    };

    const angleBetween = (v, a, b) => { const diff = Math.abs(angleOf(v, a) - angleOf(v, b)); return diff > 180 ? 360 - diff : diff; };
    // Far ends of existing lines/curves/polygon sides that meet at vertex v.
    const attached = v => {
        const out = [];
        const near = q => Math.hypot(q[0] - v[0], q[1] - v[1]) < 0.8;
        objects.forEach(o => {
            if (o.t === 'l' || o.t === 'q') { if (near(o.a)) out.push(o.b); if (near(o.b)) out.push(o.a); }
            else if (o.t === 'p') {
                const n = o.pts.length;
                o.pts.forEach((q, i) => {
                    if (!near(q)) return;
                    const prev = i > 0 ? o.pts[i - 1] : (o.cl ? o.pts[n - 1] : null);
                    const next = i < n - 1 ? o.pts[i + 1] : (o.cl ? o.pts[0] : null);
                    if (prev) out.push(prev);
                    if (next) out.push(next);
                });
            }
        });
        return out;
    };
    // Every angle formed where the new shape's sides meet each other or existing lines.
    const anglePairs = (pts, closed = false) => {
        const pairs = []; const n = pts.length;
        pts.forEach((v, i) => {
            const prev = i > 0 ? pts[i - 1] : (closed ? pts[n - 1] : null);
            const next = i < n - 1 ? pts[i + 1] : (closed ? pts[0] : null);
            const mine = [prev, next].filter(q => q && dist(q, v) > 0.3);
            if (mine.length === 2) pairs.push([v, mine[0], mine[1]]);
            attached(v).forEach(o => { if (dist(o, v) > 0.3) mine.forEach(m => pairs.push([v, o, m])); });
        });
        return pairs.filter(([v, a, b]) => { const ang = angleBetween(v, a, b); return ang > 0.5 && ang < 179.5; }).slice(0, 8);
    };
    const arcFor = (v, a, b, col = '#b45309') => {
        const a1 = angleOf(v, a); const a2 = angleOf(v, b);
        const ccw = (a2 - a1 + 360) % 360;
        const [start, size] = ccw <= 180 ? [a1, ccw] : [a2, 360 - ccw];
        const r = Math.max(3, Math.min(8, Math.min(dist(v, a), dist(v, b)) * 0.3));
        const mid = start + size / 2;
        return [
            { t: 'a', x: v[0], y: v[1], r, s: start, e: start + size, k: col, w: 0.3 },
            { t: 't', x: v[0] + (r + 4) * Math.cos(toRadians(mid)), y: v[1] - (r + 4) * Math.sin(toRadians(mid)), s: `${round(size, 1)}°`, z: 3, k: col },
        ];
    };
    const dimLabel = (a, b) => {
        const ang = angleOf(a, b);
        const rot = ((((ang + 90) % 180) + 180) % 180) - 90;
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        return { t: 't', x: mid[0] - 3 * Math.sin(toRadians(rot)), y: mid[1] - 3 * Math.cos(toRadians(rot)), s: fmtLen(dist(a, b)), z: 3, rot, k: color };
    };
    const annotate = (pts, closed = false) => {
        const list = []; const n = pts.length;
        if (autoMeasure) for (let i = 0; i < (closed ? n : n - 1); i += 1) list.push(dimLabel(pts[i], pts[(i + 1) % n]));
        if (autoProtract) anglePairs(pts, closed).forEach(([v, a, b]) => list.push(...arcFor(v, a, b)));
        return list;
    };

    // ---- pointer handling ----------------------------------------------------------------------------------------
    const finishPoly = (pts = polyPts) => {
        if (pts.length >= 2) {
            const closed = pts.length > 2;
            add([{ t: 'p', pts, cl: closed ? 1 : 0, ...style() }, ...annotate(pts, closed)]);
        }
        setPolyPts([]); setDraft(null);
    };
    const finishJoin = (pts = joinPts) => {
        if (pts.length >= 2) {
            const closed = joinClose && pts.length > 2;
            if (joinMode === 'curve' && pts.length === 2) add([{ t: 'q', a: pts[0], b: pts[1], bend: 10, ...style() }]);
            else if (joinMode === 'curve') add([{ t: 'p', pts, sm: 1, cl: closed ? 1 : 0, ...style() }]);
            else add([{ t: 'p', pts, cl: closed ? 1 : 0, ...style() }, ...annotate(pts, closed)]);
        }
        setJoinPts([]);
    };

    const onPointerDown = event => {
        if (event.button !== 0) return;
        const raw = toMm(event);
        const p = snapPoint(raw);
        if (tool === 'select') {
            const holder = event.target.closest ? event.target.closest('[data-i]') : null;
            if (holder) {
                const index = Number(holder.getAttribute('data-i'));
                setSelected(index); setTab('selected');
                dragRef.current = { index, start: p, before: objects, orig: objects[index], moved: false };
                svgRef.current.setPointerCapture(event.pointerId);
            } else setSelected(null);
            return;
        }
        svgRef.current.setPointerCapture(event.pointerId);
        if (tool === 'line') setDraft({ t: 'l', a: p, b: p, ...style() });
        else if (tool === 'rect') setDraft({ t: 'r', x: p[0], y: p[1], wd: 0, ht: 0, start: p, ...style() });
        else if (tool === 'circle') setDraft({ t: 'c', x: p[0], y: p[1], r: 0, ...style() });
        else if (tool === 'poly') setPolyPts(points => [...points, p]);
        else if (tool === 'point') add([{ t: 'm', x: p[0], y: p[1], ...style() }, ...(autoName ? [{ t: 't', x: p[0] + 2.8, y: p[1] - 2.8, s: nextName(), z: labelSize, k: color, i: 1 }] : [])]);
        else if (tool === 'join') setJoinPts(points => [...points, p]);
        else if (tool === 'dimension') {
            if (dimPts.length === 1) {
                const a = dimPts[0];
                if (dist(a, p) > 0.3) add([{ t: 'l', a, b: p, ar: 2, w: 0.3, k: color }, dimLabel(a, p)]);
                setDimPts([]);
            } else setDimPts([p]);
        }
        else if (tool === 'label') { add([{ t: 't', x: p[0], y: p[1], s: labelText || 'A', z: labelSize, k: color }]); }
        else if (tool === 'angle') {
            const points = [...anglePts, p];
            if (points.length < 3) setAnglePts(points);
            else {
                const [v, r1, r2] = points;
                let a1 = angleOf(v, r1); const a2 = angleOf(v, r2);
                let size = (a2 - a1 + 360) % 360;
                if (size > 180) { a1 = a2; size = 360 - size; }
                const length = Math.min(dist(v, r1), dist(v, r2));
                const arcR = Math.max(4, Math.min(length * 0.4, 14));
                const mid = a1 + size / 2;
                add([
                    { t: 'l', a: v, b: r1, ...style() }, { t: 'l', a: v, b: r2, ...style() },
                    { t: 'a', x: v[0], y: v[1], r: arcR, s: a1, e: a1 + size, ...style() },
                    { t: 't', x: v[0] + (arcR + 5) * Math.cos(toRadians(mid)), y: v[1] - (arcR + 5) * Math.sin(toRadians(mid)), s: `${round(size, 1)}°`, z: 3.5, k: color },
                ]);
                setAnglePts([]);
            }
        } else if (tool === 'measure') setMeasurePts(points => (points.length >= 2 ? [p] : [...points, p]));
    };

    const onPointerMove = event => {
        const raw = toMm(event);
        const shift = event.shiftKey;
        const base = draft && draft.t === 'l' ? draft.a : (tool === 'poly' && polyPts.length ? polyPts[polyPts.length - 1] : (tool === 'angle' && anglePts.length ? anglePts[anglePts.length - 1] : (tool === 'join' && joinPts.length ? joinPts[joinPts.length - 1] : null)));
        const p = snapPoint(raw, base, shift);
        setCursor(p);
        const drag = dragRef.current;
        if (drag) {
            const dx = p[0] - drag.start[0]; const dy = p[1] - drag.start[1];
            if (dx || dy) { drag.moved = true; setObjects(objects.map((o, i) => (i === drag.index ? translate(drag.orig, dx, dy) : o))); }
            return;
        }
        if (draft) {
            if (draft.t === 'l') setDraft({ ...draft, b: p });
            else if (draft.t === 'r') setDraft({ ...draft, x: Math.min(draft.start[0], p[0]), y: Math.min(draft.start[1], p[1]), wd: Math.abs(p[0] - draft.start[0]), ht: Math.abs(p[1] - draft.start[1]) });
            else if (draft.t === 'c') setDraft({ ...draft, r: dist([draft.x, draft.y], p) });
        }
    };

    const onPointerUp = event => {
        try { svgRef.current.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
        const drag = dragRef.current;
        if (drag) { if (drag.moved) { setPast(p => [...p, drag.before]); setFuture([]); } dragRef.current = null; return; }
        if (!draft) return;
        const { start, ...clean } = draft;
        const valid = (draft.t === 'l' && dist(draft.a, draft.b) > 0.3) || (draft.t === 'r' && draft.wd > 0.3 && draft.ht > 0.3) || (draft.t === 'c' && draft.r > 0.3);
        if (valid) add([clean, ...(draft.t === 'l' ? annotate([draft.a, draft.b]) : [])]);
        setDraft(null);
    };

    // ---- live readout ------------------------------------------------------------------------------------------------
    let readout = cursor ? `x ${formatNumber(round(cursor[0]))} mm, y ${formatNumber(mathY(cursor[1]))} mm` : 'Move over the paper';
    if (draft && draft.t === 'l') readout += `  |  length ${round(dist(draft.a, draft.b), 1)} mm${scaleOn ? ` = ${fmtReal(dist(draft.a, draft.b))}` : ''}, bearing ${round(angleOf(draft.a, draft.b), 1)}°`;
    if (draft && draft.t === 'c') readout += `  |  radius ${round(draft.r, 1)} mm${scaleOn ? ` = ${fmtReal(draft.r)}` : ''}`;
    if (draft && draft.t === 'r') readout += `  |  ${round(draft.wd, 1)} × ${round(draft.ht, 1)} mm`;
    if (tool === 'poly' && polyPts.length && cursor) readout += `  |  segment ${round(dist(polyPts[polyPts.length - 1], cursor), 1)} mm${scaleOn ? ` = ${fmtReal(dist(polyPts[polyPts.length - 1], cursor))}` : ''}`;
    if (tool === 'join' && joinPts.length && cursor) readout += `  |  segment ${round(dist(joinPts[joinPts.length - 1], cursor), 1)} mm${scaleOn ? ` = ${fmtReal(dist(joinPts[joinPts.length - 1], cursor))}` : ''}`;
    if (tool === 'dimension' && dimPts.length && cursor) readout += `  |  ${round(dist(dimPts[0], cursor), 1)} mm${scaleOn ? ` = ${fmtReal(dist(dimPts[0], cursor))}` : ''}`;
    // Automatic protractor: every angle formed by the line being drawn with the lines it meets.
    const liveAngles = (() => {
        if (draft && draft.t === 'l') return anglePairs([draft.a, draft.b]);
        if (tool === 'poly' && polyPts.length && cursor) return anglePairs([...polyPts, cursor]);
        if (tool === 'join' && joinPts.length && cursor) return anglePairs([...joinPts, cursor]);
        return [];
    })();
    if (liveAngles.length) readout += `  |  angle ${liveAngles.map(([v, a, b]) => `${round(angleBetween(v, a, b), 1)}°`).join(', ')}`;
    if (tool === 'angle' && anglePts.length === 2 && cursor) {
        const diff = Math.abs(angleOf(anglePts[0], anglePts[1]) - angleOf(anglePts[0], cursor));
        readout += `  |  angle ${round(diff > 180 ? 360 - diff : diff, 1)}°`;
    }
    const measured = measurePts.length === 2 ? { d: dist(measurePts[0], measurePts[1]), a: angleOf(measurePts[0], measurePts[1]) } : null;

    // ---- overlay (drafts, selection, measuring) ---------------------------------------------------------------------
    const overlayItems = [];
    if (draft) overlayItems.push(renderPlotObject(draft, 'draft', { opacity: 0.8 }));
    if (polyPts.length) overlayItems.push(renderPlotObject({ t: 'p', pts: cursor ? [...polyPts, cursor] : polyPts, ...style(), d: 1 }, 'polydraft', { opacity: 0.8 }));
    if (joinPts.length) {
        const jp = cursor ? [...joinPts, cursor] : joinPts;
        const curved = joinMode === 'curve' && jp.length > 1;
        overlayItems.push(renderPlotObject(jp.length === 2 && curved ? { t: 'q', a: jp[0], b: jp[1], bend: 10, ...style() } : { t: 'p', pts: jp, sm: curved && jp.length > 2 ? 1 : 0, ...style(), d: 1 }, 'joindraft', { opacity: 0.8 }));
        joinPts.forEach((pt, index) => overlayItems.push(<circle key={`jp${index}`} cx={pt[0]} cy={pt[1]} r="1" fill="#f59e0b" />));
    }
    if (dimPts.length && cursor) {
        overlayItems.push(<line key="dl" x1={dimPts[0][0]} y1={dimPts[0][1]} x2={cursor[0]} y2={cursor[1]} stroke="#db2777" strokeWidth="0.3" strokeDasharray="1.5 1" />);
        overlayItems.push(<circle key="dp" cx={dimPts[0][0]} cy={dimPts[0][1]} r="1" fill="#db2777" />);
    }
    liveAngles.forEach(([v, a, b], index) => {
        const [arc, label] = arcFor(v, a, b, '#d97706');
        overlayItems.push(renderPlotObject(arc, `la${index}`, { pointerEvents: 'none' }));
        overlayItems.push(renderPlotObject({ ...label, b: 1 }, `lt${index}`, { pointerEvents: 'none' }));
    });
    anglePts.forEach((pt, index) => overlayItems.push(<circle key={`ap${index}`} cx={pt[0]} cy={pt[1]} r="0.9" fill="#f59e0b" />));
    if (anglePts.length >= 1 && cursor) {
        overlayItems.push(<line key="ar1" x1={anglePts[0][0]} y1={anglePts[0][1]} x2={(anglePts[1] || cursor)[0]} y2={(anglePts[1] || cursor)[1]} stroke="#f59e0b" strokeWidth="0.4" />);
        if (anglePts.length === 2) overlayItems.push(<line key="ar2" x1={anglePts[0][0]} y1={anglePts[0][1]} x2={cursor[0]} y2={cursor[1]} stroke="#f59e0b" strokeWidth="0.4" />);
    }
    measurePts.forEach((pt, index) => overlayItems.push(<circle key={`mp${index}`} cx={pt[0]} cy={pt[1]} r="1" fill="#db2777" />));
    if (measurePts.length === 2) overlayItems.push(<line key="ml" x1={measurePts[0][0]} y1={measurePts[0][1]} x2={measurePts[1][0]} y2={measurePts[1][1]} stroke="#db2777" strokeWidth="0.4" strokeDasharray="1.5 1" />);
    if (selected !== null && objects[selected]) {
        const o = objects[selected];
        overlayItems.push(renderPlotObject({ ...o, k: '#f59e0b', w: (o.w || 0.4) + 1.4, d: 0, f: undefined }, 'selected', { opacity: 0.35, pointerEvents: 'none' }));
    }
    if (cursor && tool !== 'select') {
        const snapped = snapObj && tool !== 'label' && pointsOf(objects).some(q => Math.hypot(q[0] - cursor[0], q[1] - cursor[1]) < 0.01);
        overlayItems.push(<circle key="cur" cx={cursor[0]} cy={cursor[1]} r={snapped ? 1.8 : 0.7} fill="none" stroke={snapped ? '#f59e0b' : '#2563eb'} strokeWidth={snapped ? 0.5 : 0.3} pointerEvents="none" />);
    }

    const decorate = (o, index) => (
        <g key={index} data-i={index} style={{ cursor: tool === 'select' ? 'move' : 'crosshair' }}>
            {tool === 'select' && ['l', 'p', 'a', 'c', 'm', 'q'].includes(o.t) && renderPlotObject({ ...o, k: 'rgba(0,0,0,0)', w: 3.2, d: 0, f: undefined }, 'hit')}
            {renderPlotObject(o, 'o')}
        </g>
    );

    // ---- selected-object editing ------------------------------------------------------------------------------------
    const sel = selected !== null ? objects[selected] : null;
    const patchSelected = patch => commit(objects.map((o, i) => (i === selected ? { ...o, ...patch } : o)));
    const duplicateSelected = () => { if (sel) { add([translate(sel, 4, 4)]); setSelected(objects.length); } };

    // ---- construction forms ---------------------------------------------------------------------------------------------
    const [ruler, setRuler] = useState({ x: '20', y: '20', len: '100', ang: '0', arrow: false, label: true });
    const [prot, setProt] = useState({ x: '40', y: '40', len: '60', start: '0', size: '60' });
    const [compass, setCompass] = useState({ x: String(Math.round(W / 2)), y: String(Math.round(H / 2)), r: '30', from: '0', to: '360', centre: true });
    const [perp, setPerp] = useState({ end: 'b', len: '40', offset: '10' });
    const [poly, setPoly] = useState({ n: '5', x: String(Math.round(W / 2)), y: String(Math.round(H / 2)), r: '30', rot: '90' });

    const P = (x, y) => [num(x), H - num(y)];
    const addRuler = () => {
        const a = P(ruler.x, ruler.y); const len = toPaperMm(num(ruler.len)); const ang = num(ruler.ang);
        const b = [a[0] + len * Math.cos(toRadians(ang)), a[1] - len * Math.sin(toRadians(ang))];
        const list = [{ t: 'l', a, b, ...(ruler.arrow ? { ar: 1 } : {}), ...style() }];
        if (ruler.label) {
            const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            list.push({ t: 't', x: mid[0] - 3.5 * Math.sin(toRadians(ang)), y: mid[1] - 3.5 * Math.cos(toRadians(ang)), s: fmtLen(len), z: 3, rot: ((ang + 90) % 180) - 90 });
        }
        add(list);
    };
    const addAngle = () => add(generateAngle(P(prot.x, prot.y), toPaperMm(num(prot.len)), num(prot.start), num(prot.size), color));
    const addCompass = () => {
        const c = P(compass.x, compass.y); const r = toPaperMm(num(compass.r)); const from = num(compass.from); const to = num(compass.to);
        if (r <= 0) return;
        const list = [];
        if (Math.abs(to - from) >= 360) list.push({ t: 'c', x: c[0], y: c[1], r, ...style() });
        else list.push({ t: 'a', x: c[0], y: c[1], r, s: from, e: to, ...style() });
        if (compass.centre) list.push({ t: 'm', x: c[0], y: c[1], k: color });
        add(list);
    };
    const addPerpendicular = () => {
        if (!sel || sel.t !== 'l') { setMessage('Select a straight line first.'); return; }
        const origin = perp.end === 'a' ? sel.a : sel.b;
        const ang = angleOf(sel.a, sel.b) + 90;
        const len = toPaperMm(num(perp.len));
        const end = [origin[0] + len * Math.cos(toRadians(ang)), origin[1] - len * Math.sin(toRadians(ang))];
        const along = perp.end === 'a' ? angleOf(sel.b, sel.a) : angleOf(sel.a, sel.b);
        const mark = 3; const u = [Math.cos(toRadians(along)), -Math.sin(toRadians(along))]; const v = [Math.cos(toRadians(ang)), -Math.sin(toRadians(ang))];
        const sq = [[origin[0] - u[0] * mark, origin[1] - u[1] * mark], [origin[0] - u[0] * mark + v[0] * mark, origin[1] - u[1] * mark + v[1] * mark], [origin[0] + v[0] * mark, origin[1] + v[1] * mark]];
        add([{ t: 'l', a: origin, b: end, ...style() }, { t: 'p', pts: sq, w: 0.3, k: color }]);
        setMessage('');
    };
    const addParallel = () => {
        if (!sel || sel.t !== 'l') { setMessage('Select a straight line first.'); return; }
        const ang = angleOf(sel.a, sel.b) + 90; const d = toPaperMm(num(perp.offset));
        const dx = d * Math.cos(toRadians(ang)); const dy = -d * Math.sin(toRadians(ang));
        add([{ ...sel, a: [sel.a[0] + dx, sel.a[1] + dy], b: [sel.b[0] + dx, sel.b[1] + dy] }]);
        setMessage('');
    };
    const addPolygon = () => {
        const n = Math.max(3, Math.min(24, Math.round(num(poly.n, 5)))); const c = P(poly.x, poly.y); const r = toPaperMm(num(poly.r)); const rot = num(poly.rot);
        const pts = Array.from({ length: n }, (_, i) => [c[0] + r * Math.cos(toRadians(rot + (360 * i) / n)), c[1] - r * Math.sin(toRadians(rot + (360 * i) / n))]);
        add([{ t: 'p', pts, cl: 1, ...style() }]);
    };
    const [sbar, setSbar] = useState({ x: '20', y: '15', len: '50' });
    const addScaleBar = () => {
        if (!scaleOn) { setMessage('Turn on "To scale" first.'); return; }
        const a = P(sbar.x, sbar.y); const len = num(sbar.len); const barMm = (len * unitMm) / ratioN;
        if (!(barMm > 0)) return;
        const list = [{ t: 'l', a, b: [a[0] + barMm, a[1]], w: 0.5, k: '#111' }];
        [0, 0.5, 1].forEach(f => {
            const x = a[0] + barMm * f;
            list.push({ t: 'l', a: [x, a[1] - 1.5], b: [x, a[1] + 1.5], w: 0.4 });
            list.push({ t: 't', x, y: a[1] + 4.5, s: f === 0 ? '0' : `${formatNumber(round(len * f, 3))}${f === 1 ? ` ${unit}` : ''}`, z: 3 });
        });
        list.push({ t: 't', x: a[0] + barMm / 2, y: a[1] - 4.5, s: `Scale 1 : ${formatNumber(round(ratioN, 3))}`, z: 3 });
        add(list); setMessage('');
    };
    const addMeasureLabel = () => {
        if (!measured) return;
        const [a, b] = measurePts;
        add([{ t: 't', x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 - 3, s: fmtLen(measured.d), z: 3, k: color }]);
    };

    // ---- plotting ---------------------------------------------------------------------------------------------------------
    const fitX = Math.floor((W / 2 - 8) / 10); const fitY = Math.floor((H / 2 - 8) / 10);
    const [cs, setCs] = useState({ ox: String(W / 2), oy: String(H / 2), sx: '10', sy: '10', xmin: String(-fitX), xmax: String(fitX), ymin: String(-fitY), ymax: String(fitY), xstep: '1', ystep: '1', xlabel: 'x', ylabel: 'y' });
    const [eq, setEq] = useState({ expr: 'x^2 - 3', from: '', to: '', color: '#1d4ed8', label: '', degrees: false });
    const [pointsText, setPointsText] = useState('0,0\n1,2\n2,3\n3,5\n4,4');
    const [lineColor, setLineColor] = useState('#dc2626');
    const [bar, setBar] = useState({ x: '30', y: '40', w: String(Math.min(150, W - 45)), h: String(Math.min(110, H - 65)), data: 'Mon,12\nTue,18\nWed,9\nThu,15', xTitle: '', yTitle: '', values: true });
    const [hist, setHist] = useState({ x: '30', y: '40', w: String(Math.min(150, W - 45)), h: String(Math.min(110, H - 65)), data: '0-10,4\n10-20,9\n20-30,15\n30-40,7', xTitle: '', yTitle: '', density: false });
    const coordSystem = () => ({ ox: num(cs.ox), oy: H - num(cs.oy), sx: num(cs.sx, 10), sy: num(cs.sy, 10) });

    const guard = fn => () => { try { setMessage(''); fn(); } catch (error) { setMessage(error.message || 'Could not draw that.'); } };
    const plotAxes = guard(() => add(generateAxes(coordSystem(), { xmin: num(cs.xmin), xmax: num(cs.xmax), ymin: num(cs.ymin), ymax: num(cs.ymax), xstep: num(cs.xstep, 1) || 1, ystep: num(cs.ystep, 1) || 1, xlabel: cs.xlabel, ylabel: cs.ylabel })));
    const plotEquation = guard(() => {
        const fn = compileExpression(eq.expr, eq.degrees);
        const x1 = eq.from === '' ? num(cs.xmin) : num(eq.from); const x2 = eq.to === '' ? num(cs.xmax) : num(eq.to);
        const curve = generateCurve(coordSystem(), fn, { x1, x2, ymin: num(cs.ymin), ymax: num(cs.ymax), color: eq.color, label: eq.label });
        if (!curve.length) throw new Error('Nothing to draw inside the axis range.');
        add(curve);
    });
    const plotLine = guard(() => {
        const pts = pointsText.split('\n').map(line => line.split(/[,;\s]+/).filter(Boolean).map(Number)).filter(pair => pair.length >= 2 && pair.every(Number.isFinite));
        if (pts.length < 2) throw new Error('Enter at least two points as x,y on separate lines.');
        add(generateLineGraph(coordSystem(), pts, { color: lineColor }));
    });
    const area = form => ({ x: num(form.x), y: H - num(form.y), w: num(form.w, 100), h: num(form.h, 80) });
    const plotBars = guard(() => {
        const bars = bar.data.split('\n').map(line => { const i = line.lastIndexOf(','); return { label: line.slice(0, i).trim(), value: parseFloat(line.slice(i + 1)) }; }).filter(item => item.label && Number.isFinite(item.value));
        if (!bars.length) throw new Error('Enter rows as  label,value');
        add(generateBarChart(area(bar), bars, { xTitle: bar.xTitle, yTitle: bar.yTitle, showValues: bar.values }));
    });
    const plotHist = guard(() => {
        const classes = hist.data.split('\n').map(line => { const m = /^\s*(-?[\d.]+)\s*[-–to]+\s*(-?[\d.]+)\s*[,;:]\s*([\d.]+)/.exec(line); return m ? { lo: parseFloat(m[1]), hi: parseFloat(m[2]), f: parseFloat(m[3]) } : null; }).filter(item => item && item.hi > item.lo);
        if (!classes.length) throw new Error('Enter rows as  lower-upper,frequency  (e.g. 10-20,9)');
        add(generateHistogram(area(hist), classes, { xTitle: hist.xTitle, yTitle: hist.yTitle, density: hist.density }));
    });

    const insert = () => {
        const plotToken = objects.length || !grid ? encodePlot(graphBoxesX, graphBoxesY, grid, objects) : null;
        onSave({ type: 'graph', graphBoxesX, graphBoxesY, plotToken }, section);
        onClose();
    };

    const activeTool = TOOLS.find(item => item.id === tool);
    const setC = key => value => setCs(current => ({ ...current, [key]: value }));
    const setForm = (setter, key) => value => setter(current => ({ ...current, [key]: value }));

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3">
            <div className="flex max-h-[96vh] w-full max-w-[1500px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
                <div className="flex items-center justify-between border-b border-gray-200 bg-gradient-to-r from-emerald-50 to-sky-50 px-5 py-3">
                    <div>
                        <h2 className="text-lg font-bold text-gray-800">Graph Paper &amp; Geometry</h2>
                        <p className="text-xs text-gray-600">Draw with ruler, protractor and compass tools, plot equations, line graphs, bar charts and histograms, and label them.</p>
                    </div>
                    <button type="button" onClick={onClose} className="text-2xl font-light text-gray-500 hover:text-gray-700" title="Close">✕</button>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-gray-200 bg-gray-50 px-4 py-2 text-xs">
                    <div className="flex flex-wrap gap-1">
                        {TOOLS.map(item => (
                            <button key={item.id} type="button" onClick={() => chooseTool(item.id)} title={item.help}
                                className={`rounded border px-2 py-1 ${tool === item.id ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-gray-300 bg-white text-gray-700 hover:bg-emerald-50'}`}>
                                <span className="mr-1 font-semibold">{item.icon}</span>{item.label}
                            </button>
                        ))}
                    </div>
                    <div className="flex items-center gap-1">
                        {COLORS.map(c => (
                            <button key={c} type="button" onClick={() => { setColor(c); if (sel) patchSelected({ k: c }); }} title={c}
                                className={`h-5 w-5 rounded-full border-2 ${color === c ? 'border-gray-800' : 'border-white ring-1 ring-gray-300'}`} style={{ background: c }} />
                        ))}
                        <select value={strokeW} onChange={event => { setStrokeW(Number(event.target.value)); if (sel) patchSelected({ w: Number(event.target.value) }); }} className="ml-1 rounded border px-1 py-0.5" title="Line thickness">
                            {WIDTHS.map(w => <option key={w} value={w}>{w} mm</option>)}
                        </select>
                        <label className="ml-1 flex items-center gap-1"><input type="checkbox" checked={dashed} onChange={event => { setDashed(event.target.checked); if (sel) patchSelected({ d: event.target.checked ? 1 : 0 }); }} />dashed</label>
                    </div>
                    {tool === 'label' && (
                        <div className="flex items-center gap-1">
                            <input value={labelText} onChange={event => setLabelText(event.target.value)} className="w-28 rounded border px-1.5 py-0.5" placeholder="Label" />
                            <input type="number" min="2" max="10" step="0.5" value={labelSize} onChange={event => setLabelSize(num(event.target.value, 3.5))} className="w-14 rounded border px-1 py-0.5" title="Text size (mm)" />
                        </div>
                    )}
                    <div className="ml-auto flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1">Paper
                            <input type="number" min="1" max={MAX_GRAPH_BOXES_X} value={graphBoxesX} onChange={event => setGraphBoxesX(clampBoxes(event.target.value, MAX_GRAPH_BOXES_X))} className="w-12 rounded border px-1 py-0.5" />×
                            <input type="number" min="1" max={MAX_GRAPH_BOXES_Y} value={graphBoxesY} onChange={event => setGraphBoxesY(clampBoxes(event.target.value, MAX_GRAPH_BOXES_Y))} className="w-12 rounded border px-1 py-0.5" />cm
                        </label>
                        <label className="flex items-center gap-1"><input type="checkbox" checked={grid} onChange={event => setGrid(event.target.checked)} />grid</label>
                        <label className="flex items-center gap-1">Snap
                            <select value={snap} onChange={event => setSnap(Number(event.target.value))} className="rounded border px-1 py-0.5">
                                <option value={0}>off</option><option value={0.5}>0.5 mm</option><option value={1}>1 mm</option><option value={5}>5 mm</option><option value={10}>10 mm</option>
                            </select>
                        </label>
                        <label className="flex items-center gap-1">Zoom
                            <select value={zoom} onChange={event => setZoom(Number(event.target.value))} className="rounded border px-1 py-0.5">
                                {[2, 3, 4, 5, 6].map(z => <option key={z} value={z}>{z * 25}%</option>)}
                            </select>
                        </label>
                        <button type="button" onClick={undo} disabled={!past.length} className="rounded border bg-white px-2 py-1 disabled:opacity-40">↶ Undo</button>
                        <button type="button" onClick={redo} disabled={!future.length} className="rounded border bg-white px-2 py-1 disabled:opacity-40">↷ Redo</button>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-gray-200 bg-white px-4 py-1.5 text-xs">
                    <label className="flex items-center gap-1 font-semibold"><input type="checkbox" checked={scaleOn} onChange={event => setScaleOn(event.target.checked)} />To scale</label>
                    {scaleOn && (
                        <span className="flex flex-wrap items-center gap-1">
                            1 :
                            <input type="number" min="0" step="any" value={ratio} onChange={event => setRatio(event.target.value)} className="w-20 rounded border px-1 py-0.5" title="Scale ratio (real size : paper size)" />
                            <span className="text-gray-400">or</span> 1 cm =
                            <input type="number" min="0" step="any" value={formatNumber(round((10 * ratioN) / unitMm, 4))} onChange={event => { const v = num(event.target.value, 0); if (v > 0) setRatio(String((v * unitMm) / 10)); }} className="w-20 rounded border px-1 py-0.5" title="Real length shown by 1 cm of paper" />
                            <select value={unit} onChange={event => setUnit(event.target.value)} className="rounded border px-1 py-0.5">
                                {Object.keys(UNIT_MM).map(u => <option key={u} value={u}>{u}</option>)}
                            </select>
                        </span>
                    )}
                    <label className="flex items-center gap-1" title="Write the measured length on every line you draw"><input type="checkbox" checked={autoMeasure} onChange={event => setAutoMeasure(event.target.checked)} />Auto-measure</label>
                    <label className="flex items-center gap-1" title="Mark and write the angle wherever the line you draw meets another line"><input type="checkbox" checked={autoProtract} onChange={event => setAutoProtract(event.target.checked)} />Auto-protract</label>
                    <label className="flex items-center gap-1" title="Snap to markers, line ends and corners"><input type="checkbox" checked={snapObj} onChange={event => setSnapObj(event.target.checked)} />Snap to points</label>
                    <label className="flex items-center gap-1"><input type="checkbox" checked={autoName} onChange={event => setAutoName(event.target.checked)} />Name markers A, B, C…</label>
                    {tool === 'join' && (
                        <span className="flex items-center gap-2 rounded bg-amber-50 px-2 py-0.5">
                            Join with
                            <label className="flex items-center gap-1"><input type="radio" checked={joinMode === 'straight'} onChange={() => setJoinMode('straight')} />straight lines</label>
                            <label className="flex items-center gap-1"><input type="radio" checked={joinMode === 'curve'} onChange={() => setJoinMode('curve')} />curve</label>
                            <label className="flex items-center gap-1"><input type="checkbox" checked={joinClose} onChange={event => setJoinClose(event.target.checked)} />close shape</label>
                            {joinPts.length > 1 && <button type="button" onClick={() => finishJoin()} className="rounded bg-emerald-600 px-2 py-0.5 text-white">Finish</button>}
                        </span>
                    )}
                </div>

                <div className="grid min-h-0 flex-1 gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_340px]">
                    <div className="flex min-h-0 flex-col">
                        <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-gray-300 bg-gray-100 p-2" style={{ maxHeight: '66vh' }}>
                            <div style={{ width: W * zoom + 4, touchAction: 'none' }}>
                                <PlotSvg svgRef={svgRef} widthCm={graphBoxesX} heightCm={graphBoxesY} grid={grid} objects={objects}
                                    cssWidth={W * zoom + 4} cssHeight={H * zoom + 4} decorate={decorate} overlay={overlayItems}
                                    svgProps={{ onPointerDown, onPointerMove, onPointerUp, onPointerLeave: () => setCursor(null), onDoubleClick: () => { if (tool === 'poly') finishPoly(dedupeLast(polyPts)); else if (tool === 'join') finishJoin(dedupeLast(joinPts)); }, style: { display: 'block', background: '#fff', border: `2px solid ${grid ? '#15803d' : '#9ca3af'}`, boxSizing: 'border-box', cursor: tool === 'select' ? 'default' : 'crosshair' } }} />
                            </div>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
                            <span className="font-mono">{readout}</span>
                            <span>{activeTool.help}</span>
                        </div>
                        {measured && (
                            <div className="mt-1 flex flex-wrap items-center gap-3 rounded border border-pink-200 bg-pink-50 px-3 py-1.5 text-sm text-pink-900">
                                Distance <b>{round(measured.d, 2)} mm</b> on paper{scaleOn && <> = <b>{fmtReal(measured.d)}</b> real</>}, bearing <b>{round(measured.a, 2)}°</b>,
                                Δx {round(measurePts[1][0] - measurePts[0][0], 2)} mm, Δy {round(-(measurePts[1][1] - measurePts[0][1]), 2)} mm
                                <button type="button" onClick={addMeasureLabel} className="rounded bg-pink-600 px-2 py-0.5 text-xs text-white">Place as label</button>
                            </div>
                        )}
                        {tool === 'poly' && polyPts.length > 0 && <button type="button" onClick={finishPoly} className="mt-1 self-start rounded bg-emerald-600 px-3 py-1 text-xs text-white">Finish shape</button>}
                    </div>

                    <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
                        <div className="flex border-b border-gray-200 text-sm">
                            {[['construct', 'Construct'], ['plot', 'Plot graphs'], ['selected', 'Selected']].map(([id, text]) => (
                                <button key={id} type="button" onClick={() => setTab(id)} className={`flex-1 px-2 py-2 font-semibold ${tab === id ? 'border-b-2 border-emerald-600 text-emerald-700' : 'text-gray-500'}`}>{text}</button>
                            ))}
                        </div>
                        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3" style={{ maxHeight: '66vh' }}>
                            {message && <div className="rounded border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-700">{message}</div>}
                            <p className="text-[11px] text-gray-500">Positions are in mm on the paper from the bottom-left corner; angles are anticlockwise from east.</p>
                            {tab === 'construct' && scaleOn && (
                                <div className="flex items-center gap-3 rounded border border-sky-200 bg-sky-50 px-2 py-1 text-xs text-sky-900">
                                    Enter lengths as
                                    <label className="flex items-center gap-1"><input type="radio" checked={lengthMode === 'paper'} onChange={() => setLengthMode('paper')} />paper mm</label>
                                    <label className="flex items-center gap-1"><input type="radio" checked={lengthMode === 'real'} onChange={() => setLengthMode('real')} />real ({unit})</label>
                                </div>
                            )}

                            {tab === 'construct' && (
                                <>
                                    <Section title="Ruler – line of exact length" defaultOpen>
                                        <div className="grid grid-cols-2 gap-2">
                                            <Field label="Start x (mm)" value={ruler.x} onChange={setForm(setRuler, 'x')} />
                                            <Field label="Start y (mm)" value={ruler.y} onChange={setForm(setRuler, 'y')} />
                                            <Field label={`Length (${lenUnit})`} value={ruler.len} onChange={setForm(setRuler, 'len')} />
                                            <Field label="Angle (°)" value={ruler.ang} onChange={setForm(setRuler, 'ang')} />
                                        </div>
                                        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={ruler.label} onChange={event => setRuler({ ...ruler, label: event.target.checked })} />write the length beside it</label>
                                        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={ruler.arrow} onChange={event => setRuler({ ...ruler, arrow: event.target.checked })} />arrow head</label>
                                        <button type="button" onClick={addRuler} className={primaryBtn}>Draw line</button>
                                    </Section>
                                    <Section title="Protractor – angle of exact size">
                                        <div className="grid grid-cols-2 gap-2">
                                            <Field label="Vertex x (mm)" value={prot.x} onChange={setForm(setProt, 'x')} />
                                            <Field label="Vertex y (mm)" value={prot.y} onChange={setForm(setProt, 'y')} />
                                            <Field label={`Arm length (${lenUnit})`} value={prot.len} onChange={setForm(setProt, 'len')} />
                                            <Field label="First arm angle (°)" value={prot.start} onChange={setForm(setProt, 'start')} />
                                            <Field label="Angle size (°)" value={prot.size} onChange={setForm(setProt, 'size')} className="col-span-2" />
                                        </div>
                                        <button type="button" onClick={addAngle} className={primaryBtn}>Draw angle</button>
                                    </Section>
                                    <Section title="Compass – circle or arc">
                                        <div className="grid grid-cols-2 gap-2">
                                            <Field label="Centre x (mm)" value={compass.x} onChange={setForm(setCompass, 'x')} />
                                            <Field label="Centre y (mm)" value={compass.y} onChange={setForm(setCompass, 'y')} />
                                            <Field label={`Radius (${lenUnit})`} value={compass.r} onChange={setForm(setCompass, 'r')} className="col-span-2" />
                                            <Field label="Arc from (°)" value={compass.from} onChange={setForm(setCompass, 'from')} />
                                            <Field label="Arc to (°)" value={compass.to} onChange={setForm(setCompass, 'to')} />
                                        </div>
                                        <p className="text-[11px] text-gray-500">0° to 360° draws a full circle.</p>
                                        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={compass.centre} onChange={event => setCompass({ ...compass, centre: event.target.checked })} />mark the centre</label>
                                        <button type="button" onClick={addCompass} className={primaryBtn}>Draw</button>
                                    </Section>
                                    <Section title="Set square – perpendicular / parallel">
                                        <p className="text-[11px] text-gray-500">Select a straight line on the paper first.</p>
                                        <div className="grid grid-cols-2 gap-2">
                                            <label className="block text-[11px] font-semibold text-gray-600">Perpendicular at
                                                <select value={perp.end} onChange={event => setPerp({ ...perp, end: event.target.value })} className="mt-0.5 w-full rounded border px-1 py-1 text-sm font-normal">
                                                    <option value="a">start of line</option><option value="b">end of line</option>
                                                </select>
                                            </label>
                                            <Field label={`Length (${lenUnit})`} value={perp.len} onChange={setForm(setPerp, 'len')} />
                                        </div>
                                        <button type="button" onClick={addPerpendicular} className={primaryBtn}>Draw perpendicular</button>
                                        <Field label={`Parallel line distance (${lenUnit})`} value={perp.offset} onChange={setForm(setPerp, 'offset')} />
                                        <button type="button" onClick={addParallel} className={primaryBtn}>Draw parallel</button>
                                    </Section>
                                    <Section title="Scale bar">
                                        <p className="text-[11px] text-gray-500">Adds a bar that shows the chosen real length at the current scale.</p>
                                        <div className="grid grid-cols-3 gap-2">
                                            <Field label="Left x (mm)" value={sbar.x} onChange={setForm(setSbar, 'x')} />
                                            <Field label="y (mm)" value={sbar.y} onChange={setForm(setSbar, 'y')} />
                                            <Field label={`Length (${unit})`} value={sbar.len} onChange={setForm(setSbar, 'len')} />
                                        </div>
                                        <button type="button" onClick={addScaleBar} className={primaryBtn}>Add scale bar</button>
                                    </Section>
                                    <Section title="Regular polygon">
                                        <div className="grid grid-cols-2 gap-2">
                                            <Field label="Sides" value={poly.n} onChange={setForm(setPoly, 'n')} />
                                            <Field label={`Radius (${lenUnit})`} value={poly.r} onChange={setForm(setPoly, 'r')} />
                                            <Field label="Centre x (mm)" value={poly.x} onChange={setForm(setPoly, 'x')} />
                                            <Field label="Centre y (mm)" value={poly.y} onChange={setForm(setPoly, 'y')} />
                                            <Field label="Rotation (°)" value={poly.rot} onChange={setForm(setPoly, 'rot')} className="col-span-2" />
                                        </div>
                                        <button type="button" onClick={addPolygon} className={primaryBtn}>Draw polygon</button>
                                    </Section>
                                </>
                            )}

                            {tab === 'plot' && (
                                <>
                                    <Section title="1. Axes (scale and range)" defaultOpen>
                                        <div className="grid grid-cols-2 gap-2">
                                            <Field label="Origin x (mm)" value={cs.ox} onChange={setC('ox')} />
                                            <Field label="Origin y (mm)" value={cs.oy} onChange={setC('oy')} />
                                            <Field label="mm per x unit" value={cs.sx} onChange={setC('sx')} />
                                            <Field label="mm per y unit" value={cs.sy} onChange={setC('sy')} />
                                            <Field label="x from" value={cs.xmin} onChange={setC('xmin')} />
                                            <Field label="x to" value={cs.xmax} onChange={setC('xmax')} />
                                            <Field label="y from" value={cs.ymin} onChange={setC('ymin')} />
                                            <Field label="y to" value={cs.ymax} onChange={setC('ymax')} />
                                            <Field label="x step" value={cs.xstep} onChange={setC('xstep')} />
                                            <Field label="y step" value={cs.ystep} onChange={setC('ystep')} />
                                            <Field label="x axis label" type="text" value={cs.xlabel} onChange={setC('xlabel')} />
                                            <Field label="y axis label" type="text" value={cs.ylabel} onChange={setC('ylabel')} />
                                        </div>
                                        <button type="button" onClick={plotAxes} className={primaryBtn}>Draw axes</button>
                                    </Section>
                                    <Section title="2. Plot an equation" defaultOpen>
                                        <Field label="y =" type="text" value={eq.expr} onChange={value => setEq({ ...eq, expr: value })} placeholder="x^2 - 3,  2x + 1,  sin(x)" />
                                        <div className="grid grid-cols-2 gap-2">
                                            <Field label="x from (blank = axis)" value={eq.from} onChange={value => setEq({ ...eq, from: value })} />
                                            <Field label="x to (blank = axis)" value={eq.to} onChange={value => setEq({ ...eq, to: value })} />
                                            <Field label="Curve label" type="text" value={eq.label} onChange={value => setEq({ ...eq, label: value })} />
                                            <label className="block text-[11px] font-semibold text-gray-600">Colour
                                                <input type="color" value={eq.color} onChange={event => setEq({ ...eq, color: event.target.value })} className="mt-0.5 h-7 w-full rounded border" />
                                            </label>
                                        </div>
                                        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={eq.degrees} onChange={event => setEq({ ...eq, degrees: event.target.checked })} />trig in degrees</label>
                                        <p className="text-[11px] text-gray-500">Use + − * / ^, brackets, sqrt, abs, sin, cos, tan, ln, log, exp, pi, e.</p>
                                        <button type="button" onClick={plotEquation} className={primaryBtn}>Plot curve</button>
                                    </Section>
                                    <Section title="3. Line graph from points">
                                        <textarea value={pointsText} onChange={event => setPointsText(event.target.value)} rows={5} className="w-full rounded border px-2 py-1 font-mono text-sm" placeholder="x,y per line" />
                                        <label className="block text-[11px] font-semibold text-gray-600">Colour
                                            <input type="color" value={lineColor} onChange={event => setLineColor(event.target.value)} className="mt-0.5 h-7 w-full rounded border" />
                                        </label>
                                        <p className="text-[11px] text-gray-500">Uses the axes scale from step 1 (draw the axes first).</p>
                                        <button type="button" onClick={plotLine} className={primaryBtn}>Plot line graph</button>
                                    </Section>
                                    <Section title="Bar graph">
                                        <textarea value={bar.data} onChange={event => setBar({ ...bar, data: event.target.value })} rows={5} className="w-full rounded border px-2 py-1 font-mono text-sm" placeholder="label,value per line" />
                                        <div className="grid grid-cols-2 gap-2">
                                            <Field label="Left x (mm)" value={bar.x} onChange={setForm(setBar, 'x')} />
                                            <Field label="Bottom y (mm)" value={bar.y} onChange={setForm(setBar, 'y')} />
                                            <Field label="Width (mm)" value={bar.w} onChange={setForm(setBar, 'w')} />
                                            <Field label="Height (mm)" value={bar.h} onChange={setForm(setBar, 'h')} />
                                            <Field label="x title" type="text" value={bar.xTitle} onChange={setForm(setBar, 'xTitle')} />
                                            <Field label="y title" type="text" value={bar.yTitle} onChange={setForm(setBar, 'yTitle')} />
                                        </div>
                                        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={bar.values} onChange={event => setBar({ ...bar, values: event.target.checked })} />show values on bars</label>
                                        <button type="button" onClick={plotBars} className={primaryBtn}>Draw bar graph</button>
                                    </Section>
                                    <Section title="Histogram">
                                        <textarea value={hist.data} onChange={event => setHist({ ...hist, data: event.target.value })} rows={5} className="w-full rounded border px-2 py-1 font-mono text-sm" placeholder="lower-upper,frequency" />
                                        <div className="grid grid-cols-2 gap-2">
                                            <Field label="Left x (mm)" value={hist.x} onChange={setForm(setHist, 'x')} />
                                            <Field label="Bottom y (mm)" value={hist.y} onChange={setForm(setHist, 'y')} />
                                            <Field label="Width (mm)" value={hist.w} onChange={setForm(setHist, 'w')} />
                                            <Field label="Height (mm)" value={hist.h} onChange={setForm(setHist, 'h')} />
                                            <Field label="x title" type="text" value={hist.xTitle} onChange={setForm(setHist, 'xTitle')} />
                                            <Field label="y title" type="text" value={hist.yTitle} onChange={setForm(setHist, 'yTitle')} />
                                        </div>
                                        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={hist.density} onChange={event => setHist({ ...hist, density: event.target.checked })} />use frequency density (unequal classes)</label>
                                        <button type="button" onClick={plotHist} className={primaryBtn}>Draw histogram</button>
                                    </Section>
                                </>
                            )}

                            {tab === 'selected' && (
                                sel ? (
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between text-sm font-semibold text-gray-700">
                                            {{ l: 'Line', p: sel.sm ? 'Curve' : (sel.cl ? 'Polygon' : 'Polyline'), q: 'Curve', r: 'Rectangle', c: 'Circle', a: 'Arc', t: 'Label', m: 'Marker' }[sel.t]}
                                            <span className="flex gap-1">
                                                <button type="button" onClick={duplicateSelected} className="rounded border bg-white px-2 py-0.5 text-xs">Duplicate</button>
                                                <button type="button" onClick={deleteSelected} className="rounded bg-red-100 px-2 py-0.5 text-xs text-red-700">Delete</button>
                                            </span>
                                        </div>
                                        {sel.t === 'l' && (
                                            <div className="grid grid-cols-2 gap-2">
                                                <CommitNum label="Start x (mm)" value={round(sel.a[0])} onCommit={v => patchSelected({ a: [v, sel.a[1]] })} />
                                                <CommitNum label="Start y (mm)" value={mathY(sel.a[1])} onCommit={v => patchSelected({ a: [sel.a[0], H - v] })} />
                                                <CommitNum label="End x (mm)" value={round(sel.b[0])} onCommit={v => patchSelected({ b: [v, sel.b[1]] })} />
                                                <CommitNum label="End y (mm)" value={mathY(sel.b[1])} onCommit={v => patchSelected({ b: [sel.b[0], H - v] })} />
                                                <CommitNum label={`Length (${lenUnit})`} value={round(dist(sel.a, sel.b), 2)} onCommit={v => { const ang = angleOf(sel.a, sel.b); patchSelected({ b: [sel.a[0] + v * Math.cos(toRadians(ang)), sel.a[1] - v * Math.sin(toRadians(ang))] }); }} />
                                                <CommitNum label="Angle (°)" value={round(angleOf(sel.a, sel.b), 2)} onCommit={v => { const len = dist(sel.a, sel.b); patchSelected({ b: [sel.a[0] + len * Math.cos(toRadians(v)), sel.a[1] - len * Math.sin(toRadians(v))] }); }} />
                                                {scaleOn && <CommitNum label={`Length (${unit}, to scale)`} value={round(realOf(dist(sel.a, sel.b)), 3)} onCommit={v => { const ang = angleOf(sel.a, sel.b); const len = (v * unitMm) / ratioN; patchSelected({ b: [sel.a[0] + len * Math.cos(toRadians(ang)), sel.a[1] - len * Math.sin(toRadians(ang))] }); }} className="col-span-2" />}
                                                <label className="col-span-2 text-[11px] font-semibold text-gray-600">Arrow heads
                                                    <select value={sel.ar || 0} onChange={event => patchSelected({ ar: Number(event.target.value) })} className="mt-0.5 w-full rounded border px-1 py-1 text-sm font-normal">
                                                        <option value={0}>none</option><option value={1}>at the end</option><option value={2}>both ends</option>
                                                    </select>
                                                </label>
                                            </div>
                                        )}
                                        {sel.t === 'c' && (
                                            <div className="grid grid-cols-2 gap-2">
                                                <CommitNum label="Centre x (mm)" value={round(sel.x)} onCommit={v => patchSelected({ x: v })} />
                                                <CommitNum label="Centre y (mm)" value={mathY(sel.y)} onCommit={v => patchSelected({ y: H - v })} />
                                                <CommitNum label={`Radius (${lenUnit})`} value={round(sel.r)} onCommit={v => patchSelected({ r: Math.max(0.1, v) })} className="col-span-2" />
                                            </div>
                                        )}
                                        {sel.t === 'a' && (
                                            <div className="grid grid-cols-2 gap-2">
                                                <CommitNum label="Centre x (mm)" value={round(sel.x)} onCommit={v => patchSelected({ x: v })} />
                                                <CommitNum label="Centre y (mm)" value={mathY(sel.y)} onCommit={v => patchSelected({ y: H - v })} />
                                                <CommitNum label={`Radius (${lenUnit})`} value={round(sel.r)} onCommit={v => patchSelected({ r: Math.max(0.1, v) })} />
                                                <span />
                                                <CommitNum label="From (°)" value={round(sel.s)} onCommit={v => patchSelected({ s: v })} />
                                                <CommitNum label="To (°)" value={round(sel.e)} onCommit={v => patchSelected({ e: v })} />
                                            </div>
                                        )}
                                        {sel.t === 'r' && (
                                            <div className="grid grid-cols-2 gap-2">
                                                <CommitNum label="Left x (mm)" value={round(sel.x)} onCommit={v => patchSelected({ x: v })} />
                                                <CommitNum label="Top y (mm)" value={mathY(sel.y)} onCommit={v => patchSelected({ y: H - v })} />
                                                <CommitNum label="Width (mm)" value={round(sel.wd)} onCommit={v => patchSelected({ wd: Math.max(0.1, v) })} />
                                                <CommitNum label="Height (mm)" value={round(sel.ht)} onCommit={v => patchSelected({ ht: Math.max(0.1, v) })} />
                                            </div>
                                        )}
                                        {sel.t === 'm' && (
                                            <div className="grid grid-cols-2 gap-2">
                                                <CommitNum label="x (mm)" value={round(sel.x)} onCommit={v => patchSelected({ x: v })} />
                                                <CommitNum label="y (mm)" value={mathY(sel.y)} onCommit={v => patchSelected({ y: H - v })} />
                                            </div>
                                        )}
                                        {sel.t === 'q' && (
                                            <div className="grid grid-cols-2 gap-2">
                                                <CommitNum label="Bend (mm, ± flips side)" value={round(sel.bend || 0)} onCommit={v => patchSelected({ bend: v })} className="col-span-2" />
                                                <p className="col-span-2 text-[11px] text-gray-500">Chord length {fmtLen(dist(sel.a, sel.b))}. Drag to move the whole curve.</p>
                                            </div>
                                        )}
                                        {sel.t === 'p' && (
                                            <div className="space-y-1 text-xs text-gray-600">
                                                <p>{sel.pts.length} points. Drag it to move; use Duplicate to copy.</p>
                                                <label className="flex items-center gap-1"><input type="checkbox" checked={!!sel.sm} onChange={event => patchSelected({ sm: event.target.checked ? 1 : 0 })} />smooth curve through the points</label>
                                                <label className="flex items-center gap-1"><input type="checkbox" checked={!!sel.cl} onChange={event => patchSelected({ cl: event.target.checked ? 1 : 0 })} />closed shape</label>
                                            </div>
                                        )}
                                        {sel.t === 't' && (
                                            <div className="grid grid-cols-2 gap-2">
                                                <Field label="Text" type="text" value={sel.s} onChange={value => patchSelected({ s: value })} className="col-span-2" />
                                                <CommitNum label="x (mm)" value={round(sel.x)} onCommit={v => patchSelected({ x: v })} />
                                                <CommitNum label="y (mm)" value={mathY(sel.y)} onCommit={v => patchSelected({ y: H - v })} />
                                                <CommitNum label="Size (mm)" value={sel.z || 3.5} onCommit={v => patchSelected({ z: Math.max(1.5, v) })} />
                                                <CommitNum label="Rotation (°)" value={sel.rot || 0} onCommit={v => patchSelected({ rot: v })} />
                                                <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={!!sel.i} onChange={event => patchSelected({ i: event.target.checked ? 1 : 0 })} />italic</label>
                                                <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={!!sel.b} onChange={event => patchSelected({ b: event.target.checked ? 1 : 0 })} />bold</label>
                                            </div>
                                        )}
                                    </div>
                                ) : <p className="text-sm text-gray-500">Choose the Select tool and click an object to edit its exact position, length, angle or text.</p>
                            )}
                        </div>
                    </div>
                </div>

                <div className="flex items-center justify-between border-t border-gray-200 bg-gray-100 px-5 py-3">
                    <span className="text-xs text-gray-600">{graphBoxesX} cm × {graphBoxesY} cm · {objects.length} drawn object{objects.length === 1 ? '' : 's'}</span>
                    <div className="flex gap-3">
                        <button type="button" onClick={onClose} className="rounded-lg bg-gray-300 px-5 py-2 font-medium text-gray-800 hover:bg-gray-400">Cancel</button>
                        <button type="button" onClick={insert} className="rounded-lg bg-emerald-600 px-5 py-2 font-medium text-white hover:bg-emerald-700">Insert Graph</button>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function GraphModal(props) {
    if (!props.open) return null;
    return <GraphEditor {...props} />;
}
