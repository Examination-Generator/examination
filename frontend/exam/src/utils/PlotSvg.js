import React from 'react';

// Graph-paper drawing token: [PLOT:WxHcm:encodeURIComponent(JSON)]
//   JSON = { g: 1|0 (grid), o: [objects] }; every coordinate is in millimetres from the top-left corner of the paper.
//   l line {a:[x,y], b:[x,y], ar:1 arrow}   p polyline/polygon {pts, cl:1 closed, f fill}   r rect {x,y,wd,ht,f}
//   c circle {x,y,r,f}                      a arc {x,y,r,s,e} (degrees, anticlockwise, 0 = east)
//   t text {x,y,s,z size,an: 's'|'m'|'e',rot,i italic,b bold}   m point marker {x,y}
//   p with sm:1 is a smooth curve through its points; q quadratic curve {a, b, bend} (bend = sag of the curve in mm)
//   l with ar:2 has arrow heads at both ends (dimension lines)
//   Common: k colour, w stroke width (mm), d 1 = dashed.
// django_backend/api/process_text.py (render_plot_token) draws exactly the same SVG for printing.

export const PLOT_MAX_W_CM = 21;
export const PLOT_MAX_H_CM = 30;
const DEFAULT_STROKE = 0.4;
const FONT = "'Times New Roman', Times, serif";

const round2 = value => Math.round(value * 100) / 100;
const roundDeep = value => {
    if (typeof value === 'number') return round2(value);
    if (Array.isArray(value)) return value.map(roundDeep);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, roundDeep(item)]));
    return value;
};

export function encodePlot(widthCm, heightCm, grid, objects) {
    const data = { g: grid ? 1 : 0, o: roundDeep(objects) };
    return `[PLOT:${widthCm}x${heightCm}cm:${encodeURIComponent(JSON.stringify(data))}]`;
}

export function decodePlot(token) {
    const match = /^\[PLOT:([\d.]+)x([\d.]+)cm:([^\]]*)\]$/.exec(token);
    if (!match) return null;
    try {
        const data = JSON.parse(decodeURIComponent(match[3]));
        return {
            widthCm: Math.min(PLOT_MAX_W_CM, Math.max(1, parseFloat(match[1]))),
            heightCm: Math.min(PLOT_MAX_H_CM, Math.max(1, parseFloat(match[2]))),
            grid: data.g !== 0,
            objects: Array.isArray(data.o) ? data.o : [],
        };
    } catch {
        return null;
    }
}

const arrowPoints = (a, b) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.sqrt(dx * dx + dy * dy) || 1;
    const ux = dx / length;
    const uy = dy / length;
    const back = [b[0] - ux * 2.6, b[1] - uy * 2.6];
    return `${round2(b[0])},${round2(b[1])} ${round2(back[0] - uy * 0.9)},${round2(back[1] + ux * 0.9)} ${round2(back[0] + uy * 0.9)},${round2(back[1] - ux * 0.9)}`;
};

// Smooth curve through the points (Catmull-Rom converted to cubic Béziers).
export function smoothPath(pts, closed = false) {
    const n = pts.length;
    if (n < 2) return '';
    const at = i => (closed ? pts[((i % n) + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
    let d = `M ${round2(pts[0][0])} ${round2(pts[0][1])}`;
    const segments = closed ? n : n - 1;
    for (let i = 0; i < segments; i += 1) {
        const p0 = at(i - 1); const p1 = at(i); const p2 = at(i + 1); const p3 = at(i + 2);
        const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
        const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
        d += ` C ${round2(c1[0])} ${round2(c1[1])} ${round2(c2[0])} ${round2(c2[1])} ${round2(p2[0])} ${round2(p2[1])}`;
    }
    return closed ? `${d} Z` : d;
}

export function quadPath(a, b, bend) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.sqrt(dx * dx + dy * dy) || 1;
    const cx = (a[0] + b[0]) / 2 + (-dy / length) * bend * 2;
    const cy = (a[1] + b[1]) / 2 + (dx / length) * bend * 2;
    return `M ${round2(a[0])} ${round2(a[1])} Q ${round2(cx)} ${round2(cy)} ${round2(b[0])} ${round2(b[1])}`;
}

export function arcPath(x, y, r, start, end) {
    const sweep = (((end - start) % 360) + 360) % 360;
    const rad = degrees => (degrees * Math.PI) / 180;
    const sx = x + r * Math.cos(rad(start));
    const sy = y - r * Math.sin(rad(start));
    const ex = x + r * Math.cos(rad(start + sweep));
    const ey = y - r * Math.sin(rad(start + sweep));
    return `M ${round2(sx)} ${round2(sy)} A ${round2(r)} ${round2(r)} 0 ${sweep > 180 ? 1 : 0} 0 ${round2(ex)} ${round2(ey)}`;
}

export function renderPlotObject(o, key, extra = {}) {
    const stroke = o.k || '#111';
    const strokeWidth = o.w || DEFAULT_STROKE;
    const common = { stroke, strokeWidth, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round', strokeDasharray: o.d ? '2 1.4' : undefined, ...extra };
    switch (o.t) {
        case 'l':
            return (
                <g key={key} {...extra}>
                    <line x1={o.a[0]} y1={o.a[1]} x2={o.b[0]} y2={o.b[1]} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeDasharray={o.d ? '2 1.4' : undefined} />
                    {o.ar ? <polygon points={arrowPoints(o.a, o.b)} fill={stroke} stroke="none" /> : null}
                    {o.ar === 2 ? <polygon points={arrowPoints(o.b, o.a)} fill={stroke} stroke="none" /> : null}
                </g>
            );
        case 'p': {
            if (o.sm && (o.pts || []).length > 1) return <path key={key} d={smoothPath(o.pts, !!o.cl)} {...common} fill={o.cl ? (o.f || 'none') : 'none'} />;
            const points = (o.pts || []).map(point => `${point[0]},${point[1]}`).join(' ');
            return o.cl
                ? <polygon key={key} points={points} {...common} fill={o.f || 'none'} />
                : <polyline key={key} points={points} {...common} />;
        }
        case 'r':
            return <rect key={key} x={o.x} y={o.y} width={o.wd} height={o.ht} {...common} fill={o.f || 'none'} />;
        case 'c':
            return <circle key={key} cx={o.x} cy={o.y} r={o.r} {...common} fill={o.f || 'none'} />;
        case 'q':
            return <path key={key} d={quadPath(o.a, o.b, o.bend || 0)} {...common} />;
        case 'a':
            return <path key={key} d={arcPath(o.x, o.y, o.r, o.s, o.e)} {...common} />;
        case 'm': {
            const s = 1.3;
            return (
                <g key={key} {...extra}>
                    <line x1={o.x - s} y1={o.y - s} x2={o.x + s} y2={o.y + s} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" />
                    <line x1={o.x - s} y1={o.y + s} x2={o.x + s} y2={o.y - s} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" />
                </g>
            );
        }
        case 't':
            return (
                <text key={key} x={o.x} y={o.y} dy="0.35em" fontSize={o.z || 3.5} fontFamily={FONT} fill={stroke} stroke="#ffffff" strokeWidth="0.9" paintOrder="stroke" strokeLinejoin="round"
                    textAnchor={{ s: 'start', e: 'end' }[o.an] || 'middle'} fontStyle={o.i ? 'italic' : 'normal'} fontWeight={o.b ? 'bold' : 'normal'}
                    transform={o.rot ? `rotate(${-o.rot} ${o.x} ${o.y})` : undefined} style={{ userSelect: 'none' }} {...extra}>
                    {o.s}
                </text>
            );
        default:
            return null;
    }
}

const gridStyle = index => {
    if (index % 10 === 0) return { stroke: '#15803d', strokeWidth: 0.45 };
    if (index % 5 === 0) return { stroke: '#16a34a', strokeWidth: 0.28 };
    return { stroke: '#86efac', strokeWidth: 0.18 };
};

export default function PlotSvg({ widthCm, heightCm, grid = true, objects = [], svgRef, cssWidth, cssHeight, overlay = null, svgProps = {}, decorate }) {
    const widthMm = Math.max(10, Math.round(widthCm * 10));
    const heightMm = Math.max(10, Math.round(heightCm * 10));
    const lines = [];
    if (grid) {
        for (let x = 0; x <= widthMm; x += 1) lines.push(<line key={`gx${x}`} x1={x} y1={0} x2={x} y2={heightMm} {...gridStyle(x)} />);
        for (let y = 0; y <= heightMm; y += 1) lines.push(<line key={`gy${y}`} x1={0} y1={y} x2={widthMm} y2={y} {...gridStyle(y)} />);
    }
    return (
        <svg ref={svgRef} xmlns="http://www.w3.org/2000/svg" width={cssWidth || `${widthCm}cm`} height={cssHeight || `${heightCm}cm`}
            viewBox={`0 0 ${widthMm} ${heightMm}`} preserveAspectRatio="none"
            style={{ display: 'block', background: '#fff', border: `2px solid ${grid ? '#15803d' : '#9ca3af'}`, boxSizing: 'border-box', printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
            {...svgProps}>
            <rect x="0" y="0" width={widthMm} height={heightMm} fill="#ffffff" />
            {lines}
            <rect x="0" y="0" width={widthMm} height={heightMm} fill="none" stroke={grid ? '#15803d' : '#9ca3af'} strokeWidth="0.5" />
            {objects.map((object, index) => (decorate ? decorate(object, index) : renderPlotObject(object, index)))}
            {overlay}
        </svg>
    );
}
