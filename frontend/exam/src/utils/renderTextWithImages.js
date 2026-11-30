// src/utils/renderTextWithImages.jsx
import React, { useEffect, useRef } from 'react';
import { parseFormulaToken } from './formula';
import TreeDiagram, { decodeTree } from './TreeDiagram';
import PlotSvg, { decodePlot } from './PlotSvg';

const PX_PER_CM = 96 / 2.54;
export const DEFAULT_SPACE_MM = 20;
const MAX_GRAPH_WIDTH_CM = 21;
const MAX_GRAPH_HEIGHT_CM = 30;

export function parseGraphToken(token) {
    const match = token.match(/^\[GRAPH:([\d.]+):([\d.]+)x([\d.]+)cm\]$/);
    if (!match) return null;
    return {
        id: parseFloat(match[1]),
        widthCm: Math.min(MAX_GRAPH_WIDTH_CM, Math.max(1, parseFloat(match[2]))),
        heightCm: Math.min(MAX_GRAPH_HEIGHT_CM, Math.max(1, parseFloat(match[3]))),
    };
}

function GraphPaperCanvas({ widthCm, heightCm }) {
    const canvasRef = useRef(null);
    const widthPx = Math.max(1, Math.round(widthCm * PX_PER_CM));
    const heightPx = Math.max(1, Math.round(heightCm * PX_PER_CM));

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.round(widthPx * dpr));
        canvas.height = Math.max(1, Math.round(heightPx * dpr));
        canvas.style.width = '100%';
        canvas.style.height = '100%';

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, widthPx, heightPx);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, widthPx, heightPx);

        const pxPerMm = PX_PER_CM / 10;

        for (let i = 0; i <= Math.ceil(widthPx / pxPerMm); i++) {
            const x = i * pxPerMm + 0.5;
            if (i % 10 === 0) {
                ctx.strokeStyle = '#15803d';
                ctx.lineWidth = 2;
            } else if (i % 5 === 0) {
                ctx.strokeStyle = 'rgba(22,163,74,0.9)';
                ctx.lineWidth = 1;
            } else {
                ctx.strokeStyle = 'rgba(134,239,172,0.85)';
                ctx.lineWidth = 1;
            }
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, heightPx);
            ctx.stroke();
        }

        for (let j = 0; j <= Math.ceil(heightPx / pxPerMm); j++) {
            const y = j * pxPerMm + 0.5;
            if (j % 10 === 0) {
                ctx.strokeStyle = '#15803d';
                ctx.lineWidth = 2;
            } else if (j % 5 === 0) {
                ctx.strokeStyle = 'rgba(22,163,74,0.9)';
                ctx.lineWidth = 1;
            } else {
                ctx.strokeStyle = 'rgba(134,239,172,0.85)';
                ctx.lineWidth = 1;
            }
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(widthPx, y);
            ctx.stroke();
        }

        ctx.lineWidth = 2;
        ctx.strokeStyle = '#15803d';
        ctx.strokeRect(0, 0, widthPx, heightPx);
    }, [widthCm, heightCm, widthPx, heightPx]);

    return <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />;
}

export function renderGraphBlock(graphId, widthCm, heightCm, key, onRemove) {
    return (
        <span key={key} className="inline-block align-middle my-2 mx-1">
            <span className="relative inline-block group">
                <span
                    style={{
                        width: `${widthCm}cm`,
                        height: `${heightCm}cm`,
                        display: 'block',
                        border: '2px solid #15803d',
                        borderRadius: 0,
                        boxSizing: 'border-box',
                        backgroundColor: 'white',
                        overflow: 'hidden',
                    }}
                />
                <span
                    style={{
                        position: 'absolute',
                        inset: 0,
                        display: 'block',
                        overflow: 'hidden',
                    }}
                >
                    <GraphPaperCanvas widthCm={widthCm} heightCm={heightCm} />
                </span>
                {onRemove && (
                    <button
                        type="button"
                        onClick={() => onRemove(graphId)}
                        className="absolute -top-2 -right-2 bg-red-500 hover:bg-red-600 text-white rounded-full w-6 h-6 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-xs font-bold z-10"
                    >✕</button>
                )}
            </span>
        </span>
    );
}

// Drawn radical sign: a real check-mark stroke that stretches with its content and joins the top bar.
export function Radical({ degree = null, children }) {
    return (
        <span style={{ display: 'inline-flex', alignItems: 'stretch', verticalAlign: 'middle', margin: '0 2px' }}>
            {degree ? (
                <span style={{ alignSelf: 'flex-start', fontSize: '0.6em', lineHeight: 1, marginRight: '-0.3em', position: 'relative', top: '0.2em' }}>{degree}</span>
            ) : null}
            <span style={{ position: 'relative', flex: 'none', width: '0.85em', marginTop: 1, minHeight: '1.1em' }}>
                <svg viewBox="0 0 12 100" preserveAspectRatio="none" aria-hidden="true"
                    style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', overflow: 'visible' }}>
                    <polyline points="0,66 2.5,62 5.5,97 12,0" fill="none" stroke="#111" strokeWidth="1.6"
                        strokeLinejoin="miter" strokeLinecap="butt" vectorEffect="non-scaling-stroke" />
                </svg>
            </span>
            <span style={{ borderTop: '2px solid #111', padding: '1px 3px 0', minWidth: '0.8em' }}>{children}</span>
        </span>
    );
}

// Thin stroked bracket that stretches with the content (so it never looks bold, whatever the height).
const BRACKET_PATHS = {
    square: 'M9,1 L2,1 L2,99 L9,99',
    rounded: 'M8,1 C1,28 1,72 8,99',
    curly: 'M9,1 C5,1 5,6 5,16 L5,40 C5,46 3,50 1,50 C3,50 5,54 5,60 L5,84 C5,94 5,99 9,99',
};

export function bracketWidthPx(shape, height) {
    if (!height) return shape === 'curly' ? 11 : shape === 'square' ? 7 : 9; // stretches to its content
    const [ratio, low, high] = shape === 'curly' ? [0.2, 10, 26] : shape === 'square' ? [0.1, 7, 14] : [0.14, 8, 20];
    return Math.round(Math.min(high, Math.max(low, height * ratio)));
}

export function BracketGlyph({ opening = true, shape = 'curly', height = null }) {
    return (
        <span style={{ position: 'relative', flex: 'none', width: bracketWidthPx(shape, height), minHeight: height || 0 }}>
            <svg viewBox="0 0 10 100" preserveAspectRatio="none" aria-hidden="true"
                style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', overflow: 'visible', transform: opening ? 'none' : 'scaleX(-1)' }}>
                <path d={BRACKET_PATHS[shape] || BRACKET_PATHS.rounded} fill="none" stroke="#111" strokeWidth="1.3"
                    strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
        </span>
    );
}

export function renderTextWithImages(
    text,
    images = [],
    imagePositions = {},
    answerLines = [],
    onRemoveImage = null,
    onRemoveLines = null,
    context = 'preview',
) {
    if (!text) return [];

    const findClosing = (str) => {
        let depth = 0;
        for (let i = 0; i < str.length; i++) {
            if (str[i] === '[') depth++;
            else if (str[i] === ']') {
                if (depth === 0) return i;
                depth--;
            }
        }
        return -1;
    };

    const splitByDelim = (content, delim = ':') => {
        const parts = [];
        let cur = '';
        let depth = 0;
        for (const ch of content) {
            if (ch === '[') { depth++; cur += ch; }
            else if (ch === ']') { depth--; cur += ch; }
            else if (ch === delim && depth === 0) { parts.push(cur); cur = ''; }
            else cur += ch;
        }
        if (cur) parts.push(cur);
        return parts;
    };

    const parseText = (str, base = 0) => {
        if (!str) return [];
        const results = [];
        let idx = 0;
        let kc = base;

        const startsPattern = (s) =>
            /^(\[FORMULA:|\[TABLE:|\[MATRIX:|\[FRAC:|\[MIX:|\[SQRT:|\[ROOT:|\[SUM:|\[TREE:|\[PLOT:|\[BRACKET:|\[SUP\]|\[SUB\]|\*\*|__|\*|_|\[LINES:|\[SPACE:|\[COLS:|\[GRAPH:|\[IMAGE:)/.test(s);

        while (idx < str.length) {
            const rem = str.slice(idx);

            // Stacked formula: scripts sit above and below the main text.
            if (rem.startsWith('[FORMULA:')) {
                const end = rem.indexOf(']');
                if (end !== -1) {
                    const formula = parseFormulaToken(rem.slice(0, end + 1));
                    if (formula) {
                        // The scripts are a small stacked block centred on the text; its negative margins keep it from
                        // enlarging the line, so the main text stays on the same baseline as the surrounding writing.
                        const renderSide = (superscript, subscript, key) => (superscript || subscript ? (
                            <span key={key} style={{ display: 'inline-block', verticalAlign: 'middle', textAlign: 'center', lineHeight: 1, fontSize: '0.8em', margin: '-0.35em 1px' }}>
                                <span style={{ display: 'block', minHeight: '1em', lineHeight: 1 }}>{parseText(superscript, key * 1000)}</span>
                                <span style={{ display: 'block', minHeight: '1em', lineHeight: 1, marginTop: '0.15em' }}>{parseText(subscript, key * 1000 + 1)}</span>
                            </span>
                        ) : null);
                        results.push(
                            <span key={kc++} style={{ display: 'inline-block', whiteSpace: 'nowrap', verticalAlign: 'baseline' }}>
                                {renderSide(formula.superscriptBefore, formula.subscriptBefore, kc * 10)}
                                {formula.squareRoot ? (
                                    <Radical degree={formula.rootDegree ? parseText(formula.rootDegree, kc * 100) : null}>{parseText(formula.mainText, kc * 10 + 2)}</Radical>
                                ) : (
                                    <span>{parseText(formula.mainText, kc * 10 + 2)}</span>
                                )}
                                {renderSide(formula.superscriptAfter, formula.subscriptAfter, kc * 10 + 4)}
                            </span>
                        );
                        idx += end + 1;
                        continue;
                    }
                }
            }

            // nth root or square root spanning an equation or selected fraction part.
            if (rem.startsWith('[ROOT:')) {
                // findClosing keeps nested tokens such as [SUP]..[/SUP] or another [ROOT:..] inside the radicand.
                const closing = findClosing(rem.slice(6));
                const end = closing === -1 ? -1 : closing + 6;
                if (end !== -1) {
                    const inner = rem.slice(6, end);
                    const separator = inner.indexOf('|');
                    let degree = separator >= 0 ? inner.slice(0, separator) : '';
                    let radicand = separator >= 0 ? inner.slice(separator + 1) : inner;
                    try { degree = decodeURIComponent(degree); } catch {}
                    try { radicand = decodeURIComponent(radicand); } catch {}
                    results.push(
                        <Radical key={kc++} degree={degree ? parseText(degree, kc * 100) : null}>{parseText(radicand, kc * 1000)}</Radical>
                    );
                    idx += end + 1;
                    continue;
                }
            }

            // Graph paper with drawn objects: [PLOT:WxHcm:encodedJson]
            if (rem.startsWith('[PLOT:')) {
                const end = rem.indexOf(']');
                const plot = end !== -1 ? decodePlot(rem.slice(0, end + 1)) : null;
                if (plot) {
                    results.push(
                        <span key={kc++} className="inline-block align-middle my-2 mx-1">
                            <PlotSvg widthCm={plot.widthCm} heightCm={plot.heightCm} grid={plot.grid} objects={plot.objects} />
                        </span>
                    );
                    idx += end + 1;
                    continue;
                }
            }

            // Tree diagram: [TREE:encodedJson]
            if (rem.startsWith('[TREE:')) {
                const end = rem.indexOf(']');
                const treeData = end !== -1 ? decodeTree(rem.slice(6, end)) : null;
                if (treeData) {
                    let labelKey = 0;
                    results.push(
                        <TreeDiagram key={kc++} data={treeData} renderLabel={text => <React.Fragment key={labelKey++}>{parseText(text, kc * 100 + labelKey * 7)}</React.Fragment>} />
                    );
                    idx += end + 1;
                    continue;
                }
            }

            // Summation: [SUM:upper|lower|body] draws a large sigma with limits and the summed expression.
            if (rem.startsWith('[SUM:')) {
                const closing = findClosing(rem.slice(5));
                const end = closing === -1 ? -1 : closing + 5;
                if (end !== -1) {
                    const inner = rem.slice(5, end);
                    const first = inner.indexOf('|');
                    const second = first >= 0 ? inner.indexOf('|', first + 1) : -1;
                    if (second >= 0) {
                        let upper = inner.slice(0, first);
                        let lower = inner.slice(first + 1, second);
                        const body = inner.slice(second + 1);
                        try { upper = decodeURIComponent(upper).trim(); } catch {}
                        try { lower = decodeURIComponent(lower).trim(); } catch {}
                        const limitStyle = { fontSize: '0.7em', lineHeight: 1.1, minHeight: '1.1em', whiteSpace: 'nowrap' };
                        results.push(
                            <span key={kc++} style={{ display: 'inline-flex', alignItems: 'center', verticalAlign: 'middle', gap: 3, margin: '0 2px' }}>
                                <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
                                    <span style={limitStyle}>{upper ? parseText(upper, kc * 100) : '\u00a0'}</span>
                                    <span style={{ fontSize: '1.9em', lineHeight: 1, fontFamily: "'Times New Roman', serif" }}>{'\u2211'}</span>
                                    <span style={limitStyle}>{lower ? parseText(lower, kc * 200) : '\u00a0'}</span>
                                </span>
                                <span>{parseText(body, kc * 1000)}</span>
                            </span>
                        );
                        idx += end + 1;
                        continue;
                    }
                }
            }

            if (rem.startsWith('[SQRT:')) {
                const end = rem.indexOf(']');
                if (end !== -1) {
                    let equation = rem.slice(6, end);
                    try { equation = decodeURIComponent(equation); } catch {}
                    results.push(
                        <Radical key={kc++}>{parseText(equation, kc * 1000)}</Radical>
                    );
                    idx += end + 1;
                    continue;
                }
            }

            // Adjustable opening or closing bracket.
            if (rem.startsWith('[BRACKET:')) {
                const end = rem.indexOf(']');
                if (end !== -1) {
                    const [side, shape, heightText, encodedText] = rem.slice(9, end).split('|');
                    let bracketText = '';
                    try { bracketText = decodeURIComponent(encodedText || ''); } catch { bracketText = encodedText || ''; }
                    // Height 0 / auto stretches to the content; side "both" draws an enclosing pair.
                    const auto = heightText === 'auto' || parseInt(heightText, 10) === 0;
                    const height = auto ? null : Math.min(400, Math.max(20, parseInt(heightText, 10) || 60));
                    const showLeft = side === 'opening' || side === 'both';
                    const showRight = side === 'closing' || side === 'both';
                    results.push(
                        <span key={kc++} style={{ display: 'inline-flex', alignItems: 'stretch', minHeight: height || undefined, lineHeight: 1.2, verticalAlign: 'middle', margin: '2px', padding: '1px 0', whiteSpace: 'normal' }}>
                            {showLeft && <BracketGlyph opening shape={shape} height={height} />}
                            <span style={{ display: 'inline-flex', alignItems: 'center', textAlign: 'left', padding: '0 3px', minWidth: 12, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{parseText(bracketText, kc * 1000)}</span>
                            {showRight && <BracketGlyph opening={false} shape={shape} height={height} />}
                        </span>
                    );
                    idx += end + 1;
                    continue;
                }
            }

            // COLUMNS: [COLS:n|line] column 1 [COL] column 2 [/COLS] - every column supports all other tokens.
            const colsM = rem.match(/^\[COLS:(\d+)(\|line)?\]/);
            if (colsM) {
                const closeAt = rem.indexOf('[/COLS]');
                if (closeAt !== -1) {
                    const columns = rem.slice(colsM[0].length, closeAt).split('[COL]').map(c => c.replace(/^\n/, '').replace(/\n$/, ''));
                    while (columns.length < parseInt(colsM[1], 10)) columns.push('');
                    const ruled = !!colsM[2];
                    results.push(
                        <span key={kc++} style={{ display: 'grid', gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))`, columnGap: '6mm', width: '100%', alignItems: 'start', margin: '4px 0' }}>
                            {columns.map((column, i) => (
                                <span key={i} style={{ display: 'block', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', borderLeft: ruled && i > 0 ? '1px solid #111' : 'none', paddingLeft: ruled && i > 0 ? '3mm' : 0, marginLeft: ruled && i > 0 ? '-3mm' : 0 }}>
                                    {parseText(column, kc * 1000 + i * 100)}
                                </span>
                            ))}
                        </span>
                    );
                    idx += closeAt + '[/COLS]'.length;
                    continue;
                }
            }

            // TABLE
            if (rem.startsWith('[TABLE:')) {
                const cs = 7;
                const ci = findClosing(rem.slice(cs));
                if (ci !== -1) {
                    results.push(parseTable(rem.slice(cs, cs + ci), kc++));
                    idx += cs + ci + 1;
                    continue;
                }
            }

            // MATRIX
            if (rem.startsWith('[MATRIX:')) {
                const cs = 8;
                const ci = findClosing(rem.slice(cs));
                if (ci !== -1) {
                    results.push(parseMatrix(rem.slice(cs, cs + ci), kc++));
                    idx += cs + ci + 1;
                    continue;
                }
            }

            // FRAC
            if (rem.startsWith('[FRAC:')) {
                const cs = 6;
                const ci = findClosing(rem.slice(cs));
                if (ci !== -1) {
                    const parts = splitByDelim(rem.slice(cs, cs + ci));
                    if (parts.length === 2) {
                        results.push(
                            <span key={kc++} style={{ display: 'inline-block', verticalAlign: 'middle', textAlign: 'center', lineHeight: 1, padding: '0 2px' }}>
                                <span style={{ display: 'block', fontSize: '0.85em', padding: '0 2px 1px' }}>{parseText(parts[0], kc * 1000)}</span>
                                <span style={{ display: 'block', borderTop: '1px solid', padding: '1px 2px 0', fontSize: '0.85em' }}>{parseText(parts[1], kc * 1000)}</span>
                            </span>
                        );
                        idx += cs + ci + 1;
                        continue;
                    }
                }
            }

            // MIX
            if (rem.startsWith('[MIX:')) {
                const cs = 5;
                const ci = findClosing(rem.slice(cs));
                if (ci !== -1) {
                    const parts = splitByDelim(rem.slice(cs, cs + ci));
                    if (parts.length === 3) {
                        results.push(
                            <span key={kc++} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <span>{parseText(parts[0], kc * 1000)}</span>
                                <span style={{ display: 'inline-block', verticalAlign: 'middle', textAlign: 'center', lineHeight: 1 }}>
                                    <span style={{ display: 'block', fontSize: '0.85em' }}>{parseText(parts[1], kc * 1000)}</span>
                                    <span style={{ display: 'block', borderTop: '1px solid', fontSize: '0.85em' }}>{parseText(parts[2], kc * 1000)}</span>
                                </span>
                            </span>
                        );
                        idx += cs + ci + 1;
                        continue;
                    }
                }
            }

            // SUP
            if (rem.startsWith('[SUP]')) {
                const end = findMatchingClose(rem, '[SUP]', '[/SUP]');
                if (end !== -1) {
                    results.push(<sup key={kc++} className="text-sm">{parseText(rem.slice(5, end), kc * 1000)}</sup>);
                    idx += end + 6;
                    continue;
                }
            }

            // SUB
            if (rem.startsWith('[SUB]')) {
                const end = findMatchingClose(rem, '[SUB]', '[/SUB]');
                if (end !== -1) {
                    results.push(<sub key={kc++} className="text-sm">{parseText(rem.slice(5, end), kc * 1000)}</sub>);
                    idx += end + 6;
                    continue;
                }
            }

            // BOLD **
            if (rem.startsWith('**')) {
                const end = findDelim(rem, '**', 2);
                if (end !== -1) {
                    results.push(<strong key={kc++}>{parseText(rem.slice(2, end), kc * 1000)}</strong>);
                    idx += end + 2;
                    continue;
                }
            }

            // UNDERLINE __
            if (rem.startsWith('__')) {
                const end = findDelim(rem, '__', 2);
                if (end !== -1) {
                    results.push(<u key={kc++}>{parseText(rem.slice(2, end), kc * 1000)}</u>);
                    idx += end + 2;
                    continue;
                }
            }

            // ITALIC *
            if (rem.startsWith('*') && !rem.startsWith('**')) {
                const end = findDelim(rem, '*', 1);
                if (end !== -1) {
                    results.push(<em key={kc++}>{parseText(rem.slice(1, end), kc * 1000)}</em>);
                    idx += end + 1;
                    continue;
                }
            }

            // LINES
            const linesM = rem.match(/^\[LINES:([\d.]+)\]/);
            if (linesM) {
                results.push(renderLines(parseFloat(linesM[1]), kc++, answerLines, onRemoveLines));
                idx += linesM[0].length;
                continue;
            }

            // SPACE
            // [SPACE:id:50mm]; older [SPACE:id] tokens have no height and use the 20mm default.
            const spaceM = rem.match(/^\[SPACE:([\d.]+)(?::([\d.]+)mm)?\]/);
            if (spaceM) {
                results.push(renderSpace(parseFloat(spaceM[1]), kc++, spaceM[2] ? parseFloat(spaceM[2]) : DEFAULT_SPACE_MM));
                idx += spaceM[0].length;
                continue;
            }

            // GRAPH
            const graphM = rem.match(/^\[GRAPH:([\d.]+):([\d.]+)x([\d.]+)cm\]/);
            if (graphM) {
                const gd = parseGraphToken(graphM[0]);
                if (gd) {
                    results.push(renderGraphBlock(gd.id, gd.widthCm, gd.heightCm, kc++));
                    idx += graphM[0].length;
                    continue;
                }
            }

            // IMAGE
            const imgNew = rem.match(/^\[IMAGE:([\d.]+):(\d+)x(\d+)px\]/);
            const imgOld = rem.match(/^\[IMAGE:([\d.]+):(\d+)px\]/);
            if (imgNew || imgOld) {
                const m = imgNew || imgOld;
                results.push(renderImage(m, kc++, images, imagePositions, onRemoveImage, context));
                idx += m[0].length;
                continue;
            }

            // plain text
            let plain = '';
            while (idx < str.length && !startsPattern(str.slice(idx))) {
                plain += str[idx++];
            }
            if (plain) {
                results.push(<span key={kc++}>{plain}</span>);
            } else {
                // A malformed token must still consume input. Otherwise the
                // parser stays at the same index and blocks the main thread.
                results.push(<span key={kc++}>{str[idx]}</span>);
                idx++;
            }
        }
        return results;
    };

    const findMatchingClose = (str, open, close) => {
        let depth = 1, i = open.length;
        while (i < str.length && depth > 0) {
            if (str.slice(i).startsWith(open)) { depth++; i += open.length; }
            else if (str.slice(i).startsWith(close)) { depth--; if (depth === 0) return i; i += close.length; }
            else i++;
        }
        return -1;
    };

    const findDelim = (str, delim, offset) => {
        let i = offset;
        while (i < str.length) {
            if (str.slice(i).startsWith(delim)) return i;
            i++;
        }
        return -1;
    };

    const parseTable = (inner, key) => {
        try {
            const parts = splitByDelim(inner);
            const dm = parts[0].match(/(\d+)x(\d+)/);
            if (!dm) return <span key={key}>{`[TABLE:${inner}]`}</span>;
            const rows = +dm[1], cols = +dm[2];
            let cells = [];
            if (parts[1]) {
                let cur = '', d = 0;
                for (const ch of parts[1]) {
                    if (ch === '[') { d++; cur += ch; }
                    else if (ch === ']') { d--; cur += ch; }
                    else if (ch === '|' && d === 0) { cells.push(cur); cur = ''; }
                    else cur += ch;
                }
                if (cur) cells.push(cur);
            }
            const wi = parts.findIndex(p => p === 'W');
            const hi = parts.findIndex(p => p === 'H');
            const mi = parts.findIndex(p => p === 'M');
            const colWidths = wi !== -1 ? splitByDelim(parts[wi + 1] || '', ',').map(w => +w || 60) : Array(cols).fill(60);
            const rowHeights = hi !== -1 ? splitByDelim(parts[hi + 1] || '', ',').map(h => +h || 30) : Array(rows).fill(30);
            let merged = {};
            if (mi !== -1) {
                splitByDelim(parts[mi + 1] || '', ';').forEach(m => {
                    const [r, c, cs, rs] = splitByDelim(m, ',').map(Number);
                    if (!merged[r]) merged[r] = {};
                    merged[r][c] = { colspan: cs, rowspan: rs };
                });
            }
            const isMerged = (r, c) => {
                for (let rr = 0; rr <= r; rr++) for (let cc = 0; cc <= c; cc++) {
                    const cell = merged[rr]?.[cc];
                    if (cell && (cell.colspan > 1 || cell.rowspan > 1)) {
                        if (r >= rr && r <= rr + (cell.rowspan || 1) - 1 && c >= cc && c <= cc + (cell.colspan || 1) - 1) {
                            if (rr === r && cc === c) return false;
                            return true;
                        }
                    }
                }
                return false;
            };
            return (
                <table key={key} style={{ border: '1px solid #000', borderCollapse: 'collapse', margin: '8px 0', display: 'inline-table' }}>
                    <tbody>
                        {[...Array(rows)].map((_, r) => (
                            <tr key={r}>
                                {[...Array(cols)].map((_, c) => {
                                    if (isMerged(r, c)) return null;
                                    const ci = r * cols + c;
                                    const mi2 = merged[r]?.[c] || { colspan: 1, rowspan: 1 };
                                    return (
                                        <td key={c} colSpan={mi2.colspan} rowSpan={mi2.rowspan}
                                            style={{ border: '1px solid #000', padding: 8, width: colWidths[c], height: rowHeights[r], minWidth: 60, minHeight: 30, whiteSpace: 'pre-wrap' }}>
                                            {parseText((cells[ci] || '').replace(/\\n/g, '\n'), key * 10000 + ci * 100)}
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
            );
        } catch { return <span key={key}>{`[TABLE:${inner}]`}</span>; }
    };

    const parseMatrix = (inner, key) => {
        try {
            const parts = splitByDelim(inner);
            const dm = parts[0].match(/(\d+)x(\d+)/);
            if (!dm) return <span key={key}>{`[MATRIX:${inner}]`}</span>;
            const rows = +dm[1], cols = +dm[2];
            let cells = [];
            if (parts[1]) {
                let cur = '', d = 0;
                for (const ch of parts[1]) {
                    if (ch === '[') { d++; cur += ch; }
                    else if (ch === ']') { d--; cur += ch; }
                    else if (ch === '|' && d === 0) { cells.push(cur); cur = ''; }
                    else cur += ch;
                }
                if (cur) cells.push(cur);
            }
            return (
                <span key={key} style={{ display: 'inline-flex', alignItems: 'center', verticalAlign: 'middle', margin: '0 3px', lineHeight: 1.25 }}>
                    <span style={{ alignSelf: 'stretch', display: 'flex' }}><BracketGlyph opening shape="square" /></span>
                    <table style={{ borderCollapse: 'collapse', margin: '2px 1px' }}>
                        <tbody>
                            {[...Array(rows)].map((_, r) => (
                                <tr key={r}>
                                    {[...Array(cols)].map((_, c) => (
                                        <td key={c} style={{ padding: '0 5px', textAlign: 'center', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>
                                            {parseText(cells[r * cols + c] || '', key * 10000 + (r * cols + c) * 100)}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <span style={{ alignSelf: 'stretch', display: 'flex' }}><BracketGlyph opening={false} shape="square" /></span>
                </span>
            );
        } catch { return <span key={key}>{`[MATRIX:${inner}]`}</span>; }
    };

    const renderLines = (lineId, key, lines, onRemove) => {
        const cfg = lines.find(l => l.id === lineId);
        if (!cfg) return (
            <div key={key} className="my-2 p-3 bg-yellow-50 border-2 border-dashed border-yellow-400 rounded text-xs text-yellow-800">
                Answer Lines (config missing — ID: {lineId.toFixed(0)})
            </div>
        );
        const full = Math.floor(cfg.numberOfLines);
        const half = cfg.numberOfLines % 1 !== 0;
        return (
            <div key={key} className="my-2 relative group" style={{ maxWidth: 700 }}>
                {[...Array(full)].map((_, i) => (
                    <div key={i} style={{ height: cfg.lineHeight, borderBottom: `2px ${cfg.lineStyle} rgba(0,0,0,${cfg.opacity})`, width: '100%' }} />
                ))}
                {half && <div style={{ height: cfg.lineHeight / 2, borderBottom: `2px ${cfg.lineStyle} rgba(0,0,0,${cfg.opacity})`, width: '100%' }} />}
                {onRemove && (
                    <button type="button" onClick={() => onRemove(lineId)}
                        className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full w-6 h-6 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-xs z-10">
                        ✕
                    </button>
                )}
            </div>
        );
    };

    // Height is real millimetres, so the blank area keeps its size when printed on paper.
    const renderSpace = (spaceId, key, heightMm = DEFAULT_SPACE_MM) => (
        <div key={key} style={{ height: `${Math.min(300, Math.max(5, heightMm))}mm`, width: '100%', background: 'white' }} />
    );

    const renderImage = (match, key, imgs, positions, onRemove, ctx) => {
        const isNew = match[0].match(/\[IMAGE:([\d.]+):(\d+)x(\d+)px\]/);
        const id = parseFloat(isNew ? isNew[1] : match[1]);
        const w = parseInt(isNew ? isNew[2] : match[2]);
        const h = isNew ? parseInt(isNew[3]) : null;
        const img = imgs.find(i => Math.abs(i.id - id) < 0.001);
        const pos = positions[id];

        if (!img) return (
            <div key={key} className="my-2 p-4 bg-red-50 border-2 border-dashed border-red-300 rounded inline-block">
                <p className="text-sm text-red-800 font-medium">Image Not Found (ID: {id.toFixed(0)})</p>
            </div>
        );

        return (
            <span key={key}
                className={pos ? 'absolute z-10' : 'inline-block align-middle my-2 mx-1'}
                style={pos ? { left: pos.x, top: pos.y } : {}}>
                <span className="relative inline-block group">
                    <img src={img.url} alt={img.name || 'image'}
                        style={{ width: w, height: h || 'auto', maxWidth: ctx === 'similar' ? 200 : '100%', display: 'block' }}
                        className="rounded shadow-sm select-none" />
                    {onRemove && (
                        <button type="button" onClick={() => onRemove(id)}
                            className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full w-6 h-6 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-xs z-10">
                            ✕
                        </button>
                    )}
                </span>
            </span>
        );
    };

    return parseText(text, 0);
}