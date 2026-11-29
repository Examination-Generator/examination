import React from 'react';

// Tree diagram token: [TREE:encodeURIComponent(JSON)]
//   JSON = { o: 'h' | 'v', t: [level titles], n: { l: rootLabel, c: [ { e: edgeLabel, l: nodeLabel, r: resultLabel, c: [children] } ] } }
// Labels may contain any other token (for example [FRAC:3:12]). The layout below is mirrored exactly in
// django_backend/api/process_text.py (render_tree_token) so the editor, printed papers and statistics match.

const L = {
    colW: 120, rowH: 50, margin: 24, header: 28, resultW: 130, // horizontal tree
    vRow: 84, vCol: 112, vTop: 24, vLeft: 130, vResultH: 34,    // vertical tree
    shorten: 12, edgeOffsetH: 17, edgeOffsetV: 18,
};
const r1 = value => Math.round(value * 10) / 10;

export function decodeTree(encoded) {
    try {
        const data = JSON.parse(decodeURIComponent(encoded));
        return data && typeof data === 'object' && data.n ? data : null;
    } catch {
        return null;
    }
}

export function layoutTree(data) {
    const horizontal = data.o !== 'v';
    const root = data.n || {};
    const titles = (data.t || []).map(title => title || '');
    const hasTitles = titles.some(Boolean);

    let maxDepth = 0;
    let leafCount = 0;
    let hasResult = false;
    const measure = (node, depth) => {
        maxDepth = Math.max(maxDepth, depth);
        const children = node.c || [];
        if (!children.length) leafCount += 1;
        if (node.r) hasResult = true;
        children.forEach(child => measure(child, depth + 1));
    };
    measure(root, 0);
    leafCount = Math.max(1, leafCount);

    // First pass: depth and position (in leaf units) of every node.
    let leafIndex = 0;
    const place = (node, depth) => {
        const children = (node.c || []).map(child => place(child, depth + 1));
        const pos = children.length ? (children[0].pos + children[children.length - 1].pos) / 2 : (leafIndex++) + 0.5;
        return { node, depth, pos, children };
    };
    const tree = place(root, 0);

    const top = horizontal ? (hasTitles ? L.header : 8) : L.vTop;
    const left = horizontal ? L.margin : (hasTitles ? L.vLeft : 12);
    const toXY = item => (horizontal
        ? { x: r1(left + item.depth * L.colW), y: r1(top + item.pos * L.rowH) }
        : { x: r1(left + item.pos * L.vCol), y: r1(top + item.depth * L.vRow) });

    const nodes = [];
    const edges = [];
    const walk = (item, parentPoint, parentHasLabel) => {
        const point = toXY(item);
        const label = item.node.l || '';
        nodes.push({ x: point.x, y: point.y, label, result: item.node.r || '' });
        if (parentPoint) {
            const dx = point.x - parentPoint.x;
            const dy = point.y - parentPoint.y;
            const length = Math.sqrt(dx * dx + dy * dy) || 1;
            const ux = dx / length;
            const uy = dy / length;
            const startShift = parentHasLabel ? L.shorten : 0;
            const endShift = label ? L.shorten : 0;
            // The edge label sits beside the middle of the line: above it (horizontal) or to its left (vertical).
            let nx = -uy;
            let ny = ux;
            // Label goes on the outer side of its branch: above an upward branch, below a downward one (left/right when vertical).
            const wantNegative = horizontal ? dy <= 0 : dx <= 0;
            if (wantNegative ? (horizontal ? ny : nx) > 0 : (horizontal ? ny : nx) < 0) { nx = -nx; ny = -ny; }
            const offset = horizontal ? L.edgeOffsetH : L.edgeOffsetV;
            edges.push({
                x1: r1(parentPoint.x + ux * startShift), y1: r1(parentPoint.y + uy * startShift),
                x2: r1(point.x - ux * endShift), y2: r1(point.y - uy * endShift),
                lx: r1((parentPoint.x + point.x) / 2 + nx * offset), ly: r1((parentPoint.y + point.y) / 2 + ny * offset),
                label: item.node.e || '',
            });
        }
        item.children.forEach(child => walk(child, point, !!label));
    };
    walk(tree, null, false);

    const titleItems = titles.map((text, index) => {
        if (!text) return null;
        const depth = index + 1;
        return horizontal
            ? { text, x: r1(left + depth * L.colW), y: 14 }
            : { text, x: 8, y: r1(top + depth * L.vRow) };
    }).filter(Boolean);

    const width = horizontal ? r1(left + maxDepth * L.colW + (hasResult ? L.resultW : L.margin)) : r1(left + leafCount * L.vCol + 12);
    const height = horizontal ? r1(top + leafCount * L.rowH + 8) : r1(top + maxDepth * L.vRow + (hasResult ? L.vResultH : 24));
    return { horizontal, width, height, nodes, edges, titles: titleItems };
}

const center = { position: 'absolute', transform: 'translate(-50%, -50%)', whiteSpace: 'nowrap', lineHeight: 1.1 };

export default function TreeDiagram({ data, renderLabel }) {
    const layout = layoutTree(data);
    const { horizontal } = layout;
    return (
        <span style={{ display: 'inline-block', position: 'relative', width: layout.width, height: layout.height, verticalAlign: 'middle', margin: '4px 0', maxWidth: 'none' }}>
            <svg width={layout.width} height={layout.height} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }} aria-hidden="true">
                {layout.edges.map((edge, index) => (
                    <line key={index} x1={edge.x1} y1={edge.y1} x2={edge.x2} y2={edge.y2} stroke="#111" strokeWidth="1.2" />
                ))}
            </svg>
            {layout.titles.map((title, index) => (
                <span key={`t${index}`} style={horizontal
                    ? { position: 'absolute', left: title.x, top: title.y, transform: 'translateY(-50%)', whiteSpace: 'nowrap', fontSize: '0.85em', fontWeight: 600, lineHeight: 1.1 }
                    : { position: 'absolute', left: title.x, top: title.y, transform: 'translateY(-50%)', width: 112, fontSize: '0.85em', fontWeight: 600, lineHeight: 1.2 }}>
                    {renderLabel(title.text)}
                </span>
            ))}
            {layout.edges.filter(edge => edge.label).map((edge, index) => (
                <span key={`e${index}`} style={{ ...center, left: edge.lx, top: edge.ly, fontSize: '0.85em' }}>{renderLabel(edge.label)}</span>
            ))}
            {layout.nodes.filter(node => node.label).map((node, index) => (
                <span key={`n${index}`} style={{ ...center, left: node.x, top: node.y }}>{renderLabel(node.label)}</span>
            ))}
            {layout.nodes.filter(node => node.result).map((node, index) => (
                <span key={`r${index}`} style={horizontal
                    ? { position: 'absolute', left: node.x + 18, top: node.y, transform: 'translateY(-50%)', whiteSpace: 'nowrap', lineHeight: 1.1 }
                    : { ...center, left: node.x, top: node.y + 18 + 4 }}>
                    {renderLabel(node.result)}
                </span>
            ))}
        </span>
    );
}
