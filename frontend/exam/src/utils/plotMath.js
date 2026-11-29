// Helpers for the graph-paper editor: a safe equation parser (no eval) and generators that turn data into
// drawing objects (see PlotSvg.js for the object format). All coordinates are millimetres from the top-left.

// ---- equation parser -----------------------------------------------------------------------------------------
const FUNCTIONS = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs,
    ln: Math.log, log: Math.log10, exp: Math.exp, floor: Math.floor, ceil: Math.ceil, sign: Math.sign,
};
const TRIG = new Set(['sin', 'cos', 'tan']);
const INVERSE_TRIG = new Set(['asin', 'acos', 'atan']);
const CONSTANTS = { pi: Math.PI, e: Math.E };

const normalise = source => source
    .replace(/\s+/g, '')
    .replace(/[−–]/g, '-').replace(/[×·⋅]/g, '*').replace(/÷/g, '/').replace(/π/g, 'pi').replace(/√/g, 'sqrt')
    .replace(/²/g, '^2').replace(/³/g, '^3')
    .toLowerCase();

function tokenize(text) {
    const tokens = [];
    let i = 0;
    while (i < text.length) {
        const ch = text[i];
        if (/[0-9.]/.test(ch)) {
            let j = i;
            while (j < text.length && /[0-9.]/.test(text[j])) j += 1;
            tokens.push({ type: 'num', value: parseFloat(text.slice(i, j)) });
            i = j;
        } else if (/[a-z]/.test(ch)) {
            let j = i;
            while (j < text.length && /[a-z]/.test(text[j])) j += 1;
            tokens.push({ type: 'id', value: text.slice(i, j) });
            i = j;
        } else if ('+-*/^(),'.includes(ch)) {
            tokens.push({ type: 'op', value: ch });
            i += 1;
        } else {
            throw new Error(`Unexpected "${ch}"`);
        }
    }
    return tokens;
}

// Splits identifiers such as "xsin" or "2xy" into known pieces so implicit multiplication works.
function splitIdentifier(word) {
    if (FUNCTIONS[word] || CONSTANTS[word] || word === 'x') return [word];
    const parts = [];
    let rest = word;
    while (rest) {
        const names = [...Object.keys(FUNCTIONS), ...Object.keys(CONSTANTS), 'x'].sort((a, b) => b.length - a.length);
        const hit = names.find(name => rest.startsWith(name));
        if (!hit) throw new Error(`Unknown name "${word}"`);
        parts.push(hit);
        rest = rest.slice(hit.length);
    }
    return parts;
}

export function compileExpression(source, degrees = false) {
    let text = normalise(source.replace(/^\s*y\s*=/i, ''));
    if (!text) throw new Error('Enter an equation');
    const raw = tokenize(text);
    const tokens = [];
    raw.forEach(token => {
        if (token.type === 'id') splitIdentifier(token.value).forEach(name => tokens.push({ type: 'id', value: name }));
        else tokens.push(token);
    });
    let pos = 0;
    const peek = () => tokens[pos];
    const eat = value => { if (peek() && peek().type === 'op' && peek().value === value) { pos += 1; return true; } return false; };
    const toRad = value => (degrees ? (value * Math.PI) / 180 : value);
    const fromRad = value => (degrees ? (value * 180) / Math.PI : value);

    const parseExpr = () => {
        let left = parseTerm();
        for (;;) {
            if (eat('+')) { const l = left; const r = parseTerm(); left = x => l(x) + r(x); }
            else if (eat('-')) { const l = left; const r = parseTerm(); left = x => l(x) - r(x); }
            else return left;
        }
    };
    const startsFactor = () => {
        const token = peek();
        return token && (token.type === 'num' || token.type === 'id' || (token.type === 'op' && token.value === '('));
    };
    const parseTerm = () => {
        let left = parseUnary();
        for (;;) {
            if (eat('*')) { const l = left; const r = parseUnary(); left = x => l(x) * r(x); }
            else if (eat('/')) { const l = left; const r = parseUnary(); left = x => l(x) / r(x); }
            else if (startsFactor()) { const l = left; const r = parsePower(); left = x => l(x) * r(x); }
            else return left;
        }
    };
    const parseUnary = () => {
        if (eat('-')) { const inner = parseUnary(); return x => -inner(x); }
        if (eat('+')) return parseUnary();
        return parsePower();
    };
    const parsePower = () => {
        const base = parsePrimary();
        if (eat('^')) { const exponent = parseUnary(); return x => Math.pow(base(x), exponent(x)); }
        return base;
    };
    const parsePrimary = () => {
        const token = peek();
        if (!token) throw new Error('Incomplete equation');
        if (token.type === 'num') { pos += 1; return () => token.value; }
        if (token.type === 'op' && token.value === '(') {
            pos += 1;
            const inner = parseExpr();
            if (!eat(')')) throw new Error('Missing )');
            return inner;
        }
        if (token.type === 'id') {
            pos += 1;
            if (token.value === 'x') return x => x;
            if (token.value in CONSTANTS) return () => CONSTANTS[token.value];
            const fn = FUNCTIONS[token.value];
            if (!fn) throw new Error(`Unknown function ${token.value}`);
            const argument = eat('(') ? (() => { const a = parseExpr(); if (!eat(')')) throw new Error('Missing )'); return a; })() : parsePower();
            if (TRIG.has(token.value)) return x => fn(toRad(argument(x)));
            if (INVERSE_TRIG.has(token.value)) return x => fromRad(fn(argument(x)));
            return x => fn(argument(x));
        }
        throw new Error(`Unexpected "${token.value}"`);
    };

    const evaluate = parseExpr();
    if (pos < tokens.length) throw new Error(`Unexpected "${tokens[pos].value}"`);
    return evaluate;
}

// ---- helpers --------------------------------------------------------------------------------------------------------
export const formatNumber = value => {
    const rounded = Math.round(value * 1e6) / 1e6;
    return String(Object.is(rounded, -0) ? 0 : rounded);
};

export function niceStep(range, targetTicks = 6) {
    if (!(range > 0)) return 1;
    const raw = range / targetTicks;
    const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
    const normalised = raw / magnitude;
    const nice = normalised < 1.5 ? 1 : normalised < 3.5 ? 2 : normalised < 7.5 ? 5 : 10;
    return nice * magnitude;
}

const stepsBetween = (min, max, step) => {
    const values = [];
    const first = Math.ceil(min / step - 1e-9);
    const last = Math.floor(max / step + 1e-9);
    for (let k = first; k <= last && values.length < 400; k += 1) values.push(Math.round(k * step * 1e9) / 1e9);
    return values;
};

export const toRadians = degrees => (degrees * Math.PI) / 180;
export const toDegrees = radians => (radians * 180) / Math.PI;

// ---- generators ------------------------------------------------------------------------------------------------------
// A coordinate system maps data units to paper millimetres: X = ox + x*sx, Y = oy - y*sy (oy measured from the top).
export const mapPoint = (cs, x, y) => [cs.ox + x * cs.sx, cs.oy - y * cs.sy];

export function generateAxes(cs, options) {
    const { xmin, xmax, ymin, ymax, xstep, ystep, xlabel = 'x', ylabel = 'y', numbers = true, ticks = true } = options;
    const objects = [];
    const [x0, y0] = mapPoint(cs, 0, 0);
    objects.push({ t: 'l', a: mapPoint(cs, xmin, 0), b: mapPoint(cs, xmax, 0), ar: 1, w: 0.5 });
    objects.push({ t: 'l', a: mapPoint(cs, 0, ymin), b: mapPoint(cs, 0, ymax), ar: 1, w: 0.5 });
    if (ticks) {
        stepsBetween(xmin, xmax, xstep).forEach(value => {
            if (Math.abs(value) < 1e-9) return;
            const [px] = mapPoint(cs, value, 0);
            objects.push({ t: 'l', a: [px, y0 - 1], b: [px, y0 + 1], w: 0.4 });
            if (numbers) objects.push({ t: 't', x: px, y: y0 + 4, s: formatNumber(value), z: 3 });
        });
        stepsBetween(ymin, ymax, ystep).forEach(value => {
            if (Math.abs(value) < 1e-9) return;
            const [, py] = mapPoint(cs, 0, value);
            objects.push({ t: 'l', a: [x0 - 1, py], b: [x0 + 1, py], w: 0.4 });
            if (numbers) objects.push({ t: 't', x: x0 - 2, y: py, s: formatNumber(value), z: 3, an: 'e' });
        });
        if (numbers) objects.push({ t: 't', x: x0 - 2, y: y0 + 4, s: '0', z: 3, an: 'e' });
    }
    if (xlabel) objects.push({ t: 't', x: mapPoint(cs, xmax, 0)[0] + 3, y: y0 + 4.5, s: xlabel, z: 4, i: 1, an: 's' });
    if (ylabel) objects.push({ t: 't', x: x0 + 4, y: mapPoint(cs, 0, ymax)[1] - 1, s: ylabel, z: 4, i: 1, an: 's' });
    return objects;
}

export function generateCurve(cs, fn, options) {
    const { x1, x2, ymin, ymax, steps = 300, color = '#1d4ed8', label = '' } = options;
    const segments = [];
    let current = [];
    const flush = () => { if (current.length > 1) segments.push(current); current = []; };
    let previous = null;
    for (let i = 0; i <= steps; i += 1) {
        const x = x1 + ((x2 - x1) * i) / steps;
        const y = fn(x);
        const valid = Number.isFinite(y);
        const inside = valid && y >= ymin - 1e-9 && y <= ymax + 1e-9;
        if (previous && valid && previous.valid && (inside !== previous.inside)) {
            const limit = inside ? (previous.y > ymax ? ymax : ymin) : (y > ymax ? ymax : ymin);
            const t = (limit - previous.y) / (y - previous.y);
            if (Number.isFinite(t) && t >= 0 && t <= 1) {
                const edgeX = previous.x + t * (x - previous.x);
                if (inside) { flush(); current.push(mapPoint(cs, edgeX, limit)); }
                else { current.push(mapPoint(cs, edgeX, limit)); flush(); }
            }
        }
        if (inside) current.push(mapPoint(cs, x, y)); else if (!valid) flush();
        previous = { x, y, valid, inside };
        if (valid && Math.abs(y) > 1e6) { flush(); previous = null; }
    }
    flush();
    const objects = segments.map(points => ({ t: 'p', pts: points.map(point => [Math.round(point[0] * 10) / 10, Math.round(point[1] * 10) / 10]), k: color, w: 0.5 }));
    if (label && segments.length) {
        const last = segments[segments.length - 1];
        const end = last[last.length - 1];
        objects.push({ t: 't', x: end[0] + 1.5, y: end[1] - 2, s: label, z: 3.5, an: 's', k: color, i: 1 });
    }
    return objects;
}

export function generateLineGraph(cs, points, options = {}) {
    const { markers = true, color = '#dc2626' } = options;
    const mapped = points.map(([x, y]) => mapPoint(cs, x, y));
    const objects = [{ t: 'p', pts: mapped, k: color, w: 0.5 }];
    if (markers) mapped.forEach(([x, y]) => objects.push({ t: 'm', x, y, k: color, w: 0.4 }));
    return objects;
}

// Axes + y scale for charts drawn inside a paper rectangle: area = { x, y (bottom-left from the top), w, h } in mm.
const chartAxes = (area, yMax, yStep, xTitle, yTitle) => {
    const objects = [];
    const bottom = area.y;
    const top = area.y - area.h;
    objects.push({ t: 'l', a: [area.x, bottom], b: [area.x + area.w + 4, bottom], ar: 1, w: 0.5 });
    objects.push({ t: 'l', a: [area.x, bottom], b: [area.x, top - 4], ar: 1, w: 0.5 });
    stepsBetween(0, yMax, yStep).forEach(value => {
        const py = bottom - (value / yMax) * area.h;
        objects.push({ t: 'l', a: [area.x - 1, py], b: [area.x + 1, py], w: 0.4 });
        objects.push({ t: 't', x: area.x - 2, y: py, s: formatNumber(value), z: 3, an: 'e' });
    });
    if (yTitle) objects.push({ t: 't', x: area.x - 12, y: top + area.h / 2, s: yTitle, z: 3.5, rot: 90, i: 1 });
    if (xTitle) objects.push({ t: 't', x: area.x + area.w / 2, y: bottom + 12, s: xTitle, z: 3.5, i: 1 });
    return objects;
};

export function generateBarChart(area, bars, options = {}) {
    const { xTitle = '', yTitle = '', color = '#93c5fd', showValues = true } = options;
    const maxValue = Math.max(1, ...bars.map(bar => bar.value));
    const step = niceStep(maxValue, 5);
    const yMax = Math.ceil(maxValue / step) * step;
    const objects = chartAxes(area, yMax, step, xTitle, yTitle);
    const slot = area.w / bars.length;
    const barWidth = slot * 0.6;
    bars.forEach((bar, index) => {
        const height = (bar.value / yMax) * area.h;
        const x = area.x + slot * index + (slot - barWidth) / 2;
        objects.push({ t: 'r', x, y: area.y - height, wd: barWidth, ht: height, f: color, w: 0.4 });
        objects.push({ t: 't', x: x + barWidth / 2, y: area.y + 4, s: bar.label, z: 3 });
        if (showValues) objects.push({ t: 't', x: x + barWidth / 2, y: area.y - height - 2.5, s: formatNumber(bar.value), z: 3 });
    });
    return objects;
}

export function generateHistogram(area, classes, options = {}) {
    const { xTitle = '', yTitle = '', color = '#fcd34d', density = false } = options;
    const low = Math.min(...classes.map(item => item.lo));
    const high = Math.max(...classes.map(item => item.hi));
    const heights = classes.map(item => (density ? item.f / (item.hi - item.lo) : item.f));
    const maxValue = Math.max(1e-9, ...heights);
    const step = niceStep(maxValue, 5);
    const yMax = Math.ceil(maxValue / step - 1e-9) * step;
    const objects = chartAxes(area, yMax, step, xTitle, yTitle || (density ? 'Frequency density' : 'Frequency'));
    const scaleX = value => area.x + ((value - low) / (high - low)) * area.w;
    classes.forEach((item, index) => {
        const height = (heights[index] / yMax) * area.h;
        objects.push({ t: 'r', x: scaleX(item.lo), y: area.y - height, wd: scaleX(item.hi) - scaleX(item.lo), ht: height, f: color, w: 0.4 });
    });
    const boundaries = [...new Set(classes.flatMap(item => [item.lo, item.hi]))].sort((a, b) => a - b);
    boundaries.forEach(value => {
        const px = scaleX(value);
        objects.push({ t: 'l', a: [px, area.y - 1], b: [px, area.y + 1], w: 0.4 });
        objects.push({ t: 't', x: px, y: area.y + 4, s: formatNumber(value), z: 3 });
    });
    return objects;
}

// Angle marked with two rays, an arc and its size. Angles are degrees anticlockwise from east; y is the paper y (down).
export function generateAngle(vertex, length, startAngle, size, color = '#111') {
    const point = angle => [vertex[0] + length * Math.cos(toRadians(angle)), vertex[1] - length * Math.sin(toRadians(angle))];
    const mid = startAngle + size / 2;
    const arcRadius = Math.max(4, Math.min(length * 0.4, 14));
    const labelAt = [vertex[0] + (arcRadius + 5) * Math.cos(toRadians(mid)), vertex[1] - (arcRadius + 5) * Math.sin(toRadians(mid))];
    return [
        { t: 'l', a: vertex, b: point(startAngle), k: color },
        { t: 'l', a: vertex, b: point(startAngle + size), k: color },
        { t: 'a', x: vertex[0], y: vertex[1], r: arcRadius, s: startAngle, e: startAngle + size, k: color },
        { t: 't', x: labelAt[0], y: labelAt[1], s: `${formatNumber(Math.round(size * 100) / 100)}°`, z: 3.5, k: color },
    ];
}
