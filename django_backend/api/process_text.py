import json
import math
import re
from html import escape
from urllib.parse import unquote


def _balanced_body(depth=8):
    """Regex for text whose [ ] pairs are balanced, nested up to ``depth`` levels (Python's re has no recursion)."""
    body = r'[^\[\]]'
    for _ in range(depth):
        body = r'(?:[^\[\]]|\[' + body + r'*\])'
    return body


_BALANCED = _balanced_body()
FRAC_TOKEN_PATTERN = r'\[FRAC:' + _BALANCED + r'+\]'
MIX_TOKEN_PATTERN = r'\[MIX:' + _BALANCED + r'+\]'
ROOT_TOKEN_PATTERN = r'\[ROOT:' + _BALANCED + r'+\]'
SUM_TOKEN_PATTERN = r'\[SUM:' + _BALANCED + r'+\]'


def split_top_level(text, separator=':'):
    """Split on ``separator`` only outside nested [...] tokens."""
    pieces, current, depth = [], '', 0
    for char in text:
        if char == '[':
            depth += 1
        elif char == ']':
            depth -= 1
        if char == separator and depth == 0:
            pieces.append(current)
            current = ''
        else:
            current += char
    pieces.append(current)
    return pieces


_FRACTION_STYLE = 'display:inline-block; vertical-align:middle; text-align:center; line-height:1; padding:0 2px;'


def _fraction_html(numerator_html, denominator_html):
    return (
        f'<span style="{_FRACTION_STYLE}">'
        f'<span style="display:block; font-size:0.85em; padding:0 2px 1px;">{numerator_html}</span>'
        f'<span style="display:block; border-top:1px solid; padding:1px 2px 0; font-size:0.85em;">{denominator_html}</span></span>'
    )


def render_frac_token(part, render_inner=None):
    """Render [FRAC:num:den]. Numerator and denominator go through ``render_inner``, so nested fractions,
    roots, brackets and scripts all display. Returns None when malformed."""
    pieces = split_top_level(part[6:-1])
    if len(pieces) != 2:
        return None
    fmt = render_inner or escape
    return _fraction_html(fmt(pieces[0]), fmt(pieces[1]))


def render_mix_token(part, render_inner=None):
    """Render [MIX:whole:num:den] (a mixed number). Returns None when malformed."""
    pieces = split_top_level(part[5:-1])
    if len(pieces) != 3:
        return None
    fmt = render_inner or escape
    return (
        '<span style="display:inline-flex; align-items:center; vertical-align:middle; gap:4px;">'
        f'<span style="font-size:0.95em;">{fmt(pieces[0])}</span>{_fraction_html(fmt(pieces[1]), fmt(pieces[2]))}</span>'
    )


def _root_html(radicand_html, degree_html=''):
    """Radical sign drawn as an inline SVG check-mark that stretches with the content and joins the top bar."""
    degree = (
        '<span style="align-self:flex-start; font-size:0.6em; line-height:1; margin-right:-0.3em; '
        f'position:relative; top:0.2em;">{degree_html}</span>'
        if degree_html else ''
    )
    return (
        '<span style="display:inline-flex; align-items:stretch; vertical-align:middle; margin:0 2px;">'
        f'{degree}'
        '<span style="position:relative; flex:none; width:0.85em; margin-top:1px; min-height:1.1em;">'
        '<svg viewBox="0 0 12 100" preserveAspectRatio="none" aria-hidden="true" '
        'style="position:absolute; top:0; left:0; width:100%; height:100%; overflow:visible;">'
        '<polyline points="0,66 2.5,62 5.5,97 12,0" fill="none" stroke="#111" stroke-width="1.6" '
        'stroke-linejoin="miter" stroke-linecap="butt" vector-effect="non-scaling-stroke"/></svg></span>'
        f'<span style="border-top:2px solid #111; padding:1px 3px 0; min-width:0.8em;">{radicand_html}</span></span>'
    )


def render_root_token(part, render_inner=None):
    """Render [ROOT:encodedDegree|radicand] (blank degree = square root).

    The radicand may contain nested tokens, so it is formatted with ``render_inner``.
    """
    inner = part[6:-1]
    separator = inner.find('|')
    degree = unquote(inner[:separator]) if separator >= 0 else ''
    radicand = inner[separator + 1:] if separator >= 0 else inner
    fmt = render_inner or escape
    return _root_html(fmt(radicand), fmt(degree.strip()) if degree.strip() else '')


def render_sum_token(part, render_inner=None):
    """Render [SUM:encUpper|encLower|body]: a large sigma with limits above/below, followed by the summed expression."""
    inner = part[5:-1]
    first = inner.find('|')
    second = inner.find('|', first + 1) if first >= 0 else -1
    if first < 0 or second < 0:
        return escape(part)
    upper = unquote(inner[:first]).strip()
    lower = unquote(inner[first + 1:second]).strip()
    body = inner[second + 1:]
    fmt = render_inner or escape
    limit = 'font-size:0.7em; line-height:1.1; min-height:1.1em; white-space:nowrap;'
    return (
        '<span style="display:inline-flex; align-items:center; vertical-align:middle; gap:3px; margin:0 2px;">'
        '<span style="display:inline-flex; flex-direction:column; align-items:center; justify-content:center; text-align:center;">'
        f'<span style="{limit}">{fmt(upper) if upper else "&nbsp;"}</span>'
        '<span style="font-size:1.9em; line-height:1; font-family:\'Times New Roman\', serif;">&#8721;</span>'
        f'<span style="{limit}">{fmt(lower) if lower else "&nbsp;"}</span></span>'
        f'<span>{fmt(body)}</span></span>'
    )


_TREE = {
    'colW': 120, 'rowH': 50, 'margin': 24, 'header': 28, 'resultW': 130,
    'vRow': 84, 'vCol': 112, 'vTop': 24, 'vLeft': 130, 'vResultH': 34,
    'shorten': 12, 'edgeOffsetH': 17, 'edgeOffsetV': 18,
}


def _r1(value):
    return math.floor(value * 10 + 0.5) / 10


def _num(value):
    text = f'{value:.1f}'
    return text[:-2] if text.endswith('.0') else text


def render_tree_token(part, render_inner=None):
    """Render [TREE:encodedJson] as absolutely positioned labels over an SVG of lines.

    The layout mirrors frontend/exam/src/utils/TreeDiagram.js so every output looks the same.
    """
    fmt = render_inner or escape
    try:
        data = json.loads(unquote(part[6:-1]))
        root = data['n']
    except (ValueError, KeyError, TypeError):
        return escape(part)
    L = _TREE
    horizontal = data.get('o') != 'v'
    titles = [t or '' for t in (data.get('t') or [])]
    has_titles = any(titles)

    stats = {'depth': 0, 'leaves': 0, 'result': False}

    def measure(node, depth):
        stats['depth'] = max(stats['depth'], depth)
        children = node.get('c') or []
        if not children:
            stats['leaves'] += 1
        if node.get('r'):
            stats['result'] = True
        for child in children:
            measure(child, depth + 1)

    measure(root, 0)
    leaves = max(1, stats['leaves'])
    counter = {'leaf': 0}

    def place(node, depth):
        children = [place(child, depth + 1) for child in (node.get('c') or [])]
        if children:
            pos = (children[0]['pos'] + children[-1]['pos']) / 2
        else:
            pos = counter['leaf'] + 0.5
            counter['leaf'] += 1
        return {'node': node, 'depth': depth, 'pos': pos, 'children': children}

    tree = place(root, 0)
    top = (L['header'] if has_titles else 8) if horizontal else L['vTop']
    left = L['margin'] if horizontal else (L['vLeft'] if has_titles else 12)

    def to_xy(item):
        if horizontal:
            return _r1(left + item['depth'] * L['colW']), _r1(top + item['pos'] * L['rowH'])
        return _r1(left + item['pos'] * L['vCol']), _r1(top + item['depth'] * L['vRow'])

    nodes, edges = [], []

    def walk(item, parent_point, parent_has_label):
        x, y = to_xy(item)
        label = item['node'].get('l') or ''
        nodes.append((x, y, label, item['node'].get('r') or ''))
        if parent_point:
            dx, dy = x - parent_point[0], y - parent_point[1]
            length = math.sqrt(dx * dx + dy * dy) or 1
            ux, uy = dx / length, dy / length
            start = L['shorten'] if parent_has_label else 0
            end = L['shorten'] if label else 0
            nx, ny = -uy, ux
            want_negative = (dy <= 0) if horizontal else (dx <= 0)
            component = ny if horizontal else nx
            if (component > 0) if want_negative else (component < 0):
                nx, ny = -nx, -ny
            offset = L['edgeOffsetH'] if horizontal else L['edgeOffsetV']
            edges.append({
                'x1': _r1(parent_point[0] + ux * start), 'y1': _r1(parent_point[1] + uy * start),
                'x2': _r1(x - ux * end), 'y2': _r1(y - uy * end),
                'lx': _r1((parent_point[0] + x) / 2 + nx * offset), 'ly': _r1((parent_point[1] + y) / 2 + ny * offset),
                'label': item['node'].get('e') or '',
            })
        for child in item['children']:
            walk(child, (x, y), bool(label))

    walk(tree, None, False)

    if horizontal:
        width = _r1(left + stats['depth'] * L['colW'] + (L['resultW'] if stats['result'] else L['margin']))
        height = _r1(top + leaves * L['rowH'] + 8)
    else:
        width = _r1(left + leaves * L['vCol'] + 12)
        height = _r1(top + stats['depth'] * L['vRow'] + (L['vResultH'] if stats['result'] else 24))

    center = 'position:absolute; transform:translate(-50%,-50%); white-space:nowrap; line-height:1.1;'
    out = [
        f'<span style="display:inline-block; position:relative; width:{_num(width)}px; height:{_num(height)}px; vertical-align:middle; margin:4px 0;">',
        f'<svg width="{_num(width)}" height="{_num(height)}" style="position:absolute; left:0; top:0; overflow:visible;" aria-hidden="true">',
    ]
    for e in edges:
        out.append(f'<line x1="{_num(e["x1"])}" y1="{_num(e["y1"])}" x2="{_num(e["x2"])}" y2="{_num(e["y2"])}" stroke="#111" stroke-width="1.2"/>')
    out.append('</svg>')
    for index, text in enumerate(titles):
        if not text:
            continue
        depth = index + 1
        if horizontal:
            out.append(f'<span style="position:absolute; left:{_num(_r1(left + depth * L["colW"] - 24))}px; top:14px; transform:translateY(-50%); white-space:nowrap; font-size:0.85em; font-weight:600; line-height:1.1;">{fmt(text)}</span>')
        else:
            out.append(f'<span style="position:absolute; left:8px; top:{_num(_r1(top + depth * L["vRow"]))}px; transform:translateY(-50%); width:112px; font-size:0.85em; font-weight:600; line-height:1.2;">{fmt(text)}</span>')
    for e in edges:
        if e['label']:
            out.append(f'<span style="{center} left:{_num(e["lx"])}px; top:{_num(e["ly"])}px; font-size:0.85em;">{fmt(e["label"])}</span>')
    for x, y, label, _result in nodes:
        if label:
            out.append(f'<span style="{center} left:{_num(x)}px; top:{_num(y)}px;">{fmt(label)}</span>')
    for x, y, _label, result in nodes:
        if not result:
            continue
        if horizontal:
            out.append(f'<span style="position:absolute; left:{_num(x + 18)}px; top:{_num(y)}px; transform:translateY(-50%); white-space:nowrap; line-height:1.1;">{fmt(result)}</span>')
        else:
            out.append(f'<span style="{center} left:{_num(x)}px; top:{_num(y + 22)}px;">{fmt(result)}</span>')
    out.append('</span>')
    return ''.join(out)


def _plot_num(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return '0'
    text = f'{number:.2f}'.rstrip('0').rstrip('.')
    return text or '0'


def _plot_color(value, default='#111'):
    """Only accept plain colour values so stored data can never inject markup."""
    text = str(value or default)
    return text if re.fullmatch(r'#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}', text) else default


def _plot_arrow(a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = math.sqrt(dx * dx + dy * dy) or 1
    ux, uy = dx / length, dy / length
    bx, by = b[0] - ux * 2.6, b[1] - uy * 2.6
    pts = [(b[0], b[1]), (bx - uy * 0.9, by + ux * 0.9), (bx + uy * 0.9, by - ux * 0.9)]
    return ' '.join(f'{_plot_num(px)},{_plot_num(py)}' for px, py in pts)


def _plot_arc_path(x, y, r, start, end):
    sweep = ((end - start) % 360 + 360) % 360
    rad = math.radians
    sx, sy = x + r * math.cos(rad(start)), y - r * math.sin(rad(start))
    ex, ey = x + r * math.cos(rad(start + sweep)), y - r * math.sin(rad(start + sweep))
    large = 1 if sweep > 180 else 0
    return f'M {_plot_num(sx)} {_plot_num(sy)} A {_plot_num(r)} {_plot_num(r)} 0 {large} 0 {_plot_num(ex)} {_plot_num(ey)}'


def _plot_smooth_path(pts, closed):
    n = len(pts)
    if n < 2:
        return ''

    def at(i):
        return pts[i % n] if closed else pts[max(0, min(n - 1, i))]

    d = f'M {_plot_num(pts[0][0])} {_plot_num(pts[0][1])}'
    for i in range(n if closed else n - 1):
        p0, p1, p2, p3 = at(i - 1), at(i), at(i + 1), at(i + 2)
        c1 = (p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)
        d += f' C {_plot_num(c1[0])} {_plot_num(c1[1])} {_plot_num(c2[0])} {_plot_num(c2[1])} {_plot_num(p2[0])} {_plot_num(p2[1])}'
    return d + (' Z' if closed else '')


def _plot_quad_path(a, b, bend):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = math.sqrt(dx * dx + dy * dy) or 1
    cx = (a[0] + b[0]) / 2 + (-dy / length) * bend * 2
    cy = (a[1] + b[1]) / 2 + (dx / length) * bend * 2
    return f'M {_plot_num(a[0])} {_plot_num(a[1])} Q {_plot_num(cx)} {_plot_num(cy)} {_plot_num(b[0])} {_plot_num(b[1])}'


def _plot_object_svg(o):
    kind = o.get('t')
    stroke = _plot_color(o.get('k'))
    width = _plot_num(o.get('w') or 0.4)
    dash = ' stroke-dasharray="2 1.4"' if o.get('d') else ''
    common = f'stroke="{stroke}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round"{dash}'
    fill = _plot_color(o.get('f'), 'none') if o.get('f') else 'none'
    if kind == 'l':
        a, b = o['a'], o['b']
        out = f'<line x1="{_plot_num(a[0])}" y1="{_plot_num(a[1])}" x2="{_plot_num(b[0])}" y2="{_plot_num(b[1])}" {common}/>'
        if o.get('ar'):
            out += f'<polygon points="{_plot_arrow(a, b)}" fill="{stroke}" stroke="none"/>'
        if o.get('ar') == 2:
            out += f'<polygon points="{_plot_arrow(b, a)}" fill="{stroke}" stroke="none"/>'
        return out
    if kind == 'p' and o.get('sm') and len(o.get('pts', [])) > 1:
        closed = bool(o.get('cl'))
        return f'<path d="{_plot_smooth_path(o["pts"], closed)}" fill="{fill if closed else "none"}" {common}/>'
    if kind == 'q':
        return f'<path d="{_plot_quad_path(o["a"], o["b"], float(o.get("bend") or 0))}" fill="none" {common}/>'
    if kind == 'p':
        points = ' '.join(f'{_plot_num(p[0])},{_plot_num(p[1])}' for p in o.get('pts', []))
        tag = 'polygon' if o.get('cl') else 'polyline'
        return f'<{tag} points="{points}" fill="{fill}" {common}/>'
    if kind == 'r':
        return f'<rect x="{_plot_num(o["x"])}" y="{_plot_num(o["y"])}" width="{_plot_num(o["wd"])}" height="{_plot_num(o["ht"])}" fill="{fill}" {common}/>'
    if kind == 'c':
        return f'<circle cx="{_plot_num(o["x"])}" cy="{_plot_num(o["y"])}" r="{_plot_num(o["r"])}" fill="{fill}" {common}/>'
    if kind == 'a':
        return f'<path d="{_plot_arc_path(o["x"], o["y"], o["r"], o["s"], o["e"])}" fill="none" {common}/>'
    if kind == 'm':
        x, y, s = o['x'], o['y'], 1.3
        return (
            f'<line x1="{_plot_num(x - s)}" y1="{_plot_num(y - s)}" x2="{_plot_num(x + s)}" y2="{_plot_num(y + s)}" {common}/>'
            f'<line x1="{_plot_num(x - s)}" y1="{_plot_num(y + s)}" x2="{_plot_num(x + s)}" y2="{_plot_num(y - s)}" {common}/>'
        )
    if kind == 't':
        anchor = {'s': 'start', 'e': 'end'}.get(o.get('an'), 'middle')
        rotate = f' transform="rotate({_plot_num(-o["rot"])} {_plot_num(o["x"])} {_plot_num(o["y"])})"' if o.get('rot') else ''
        style = ' font-style="italic"' if o.get('i') else ''
        style += ' font-weight="bold"' if o.get('b') else ''
        return (
            f'<text x="{_plot_num(o["x"])}" y="{_plot_num(o["y"])}" dy="0.35em" font-size="{_plot_num(o.get("z") or 3.5)}" '
            f'font-family="\'Times New Roman\', Times, serif" fill="{stroke}" stroke="#ffffff" stroke-width="0.9" paint-order="stroke" stroke-linejoin="round" text-anchor="{anchor}"{style}{rotate}>{escape(str(o.get("s", "")))}</text>'
        )
    return ''


def render_plot_token(part):
    """Render [PLOT:WxHcm:encodedJson] (graph paper with drawn objects) as one SVG; mirrors frontend PlotSvg.js."""
    match = re.match(r'^\[PLOT:([\d.]+)x([\d.]+)cm:([^\]]*)\]$', part)
    if not match:
        return escape(part)
    try:
        data = json.loads(unquote(match.group(3)))
        objects = data.get('o') or []
        grid = data.get('g') != 0
        width_cm = min(21, max(1, float(match.group(1))))
        height_cm = min(30, max(1, float(match.group(2))))
    except (ValueError, TypeError, AttributeError):
        return escape(part)
    width_mm = max(10, int(round(width_cm * 10)))
    height_mm = max(10, int(round(height_cm * 10)))
    lines = []
    if grid:
        def style(index):
            if index % 10 == 0:
                return '#15803d', 0.45
            if index % 5 == 0:
                return '#16a34a', 0.28
            return '#86efac', 0.18
        for x in range(width_mm + 1):
            colour, w = style(x)
            lines.append(f'<line x1="{x}" y1="0" x2="{x}" y2="{height_mm}" stroke="{colour}" stroke-width="{w}"/>')
        for y in range(height_mm + 1):
            colour, w = style(y)
            lines.append(f'<line x1="0" y1="{y}" x2="{width_mm}" y2="{y}" stroke="{colour}" stroke-width="{w}"/>')
    border = '#15803d' if grid else '#9ca3af'
    drawn = []
    for obj in objects:
        try:
            drawn.append(_plot_object_svg(obj))
        except (KeyError, TypeError, ValueError, IndexError):
            continue
    return (
        '<span style="display:inline-block; margin:8px 4px; vertical-align:middle;">'
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{_plot_num(width_cm)}cm" height="{_plot_num(height_cm)}cm" '
        f'viewBox="0 0 {width_mm} {height_mm}" preserveAspectRatio="none" '
        f'style="display:block; background:#fff; border:2px solid {border}; box-sizing:border-box; print-color-adjust:exact; -webkit-print-color-adjust:exact;">'
        f'<rect x="0" y="0" width="{width_mm}" height="{height_mm}" fill="#ffffff"/>'
        + ''.join(lines)
        + f'<rect x="0" y="0" width="{width_mm}" height="{height_mm}" fill="none" stroke="{border}" stroke-width="0.5"/>'
        + ''.join(drawn)
        + '</svg></span>'
    )


def render_sqrt_token(part, render_inner=None):
    """Render the older [SQRT:encodedEquation] token as a root with no degree."""
    fmt = render_inner or escape
    return _root_html(fmt(unquote(part[6:-1])))


def render_roots_in_html(content):
    """Render [ROOT:degree|..] and [SQRT:..] tokens left inside already-formatted fraction parts."""
    if not content:
        return content
    content = re.sub(
        r'\[ROOT:[^\]]*\]',
        lambda match: render_root_token(match.group(0), lambda value: value),
        content,
    )
    return re.sub(r'\[SQRT:(.*?)\]', lambda match: render_sqrt_token(match.group(0)), content)


def render_formula_token(part, render_inner=None):
    """Render [FORMULA:supBefore|subBefore|main|supAfter|subAfter|squareRoot|degree].

    Every field is formatted with ``render_inner`` so roots, fractions and
    sup/sub inside the scripts display. Returns None when malformed.
    """
    values = part[9:-1].split('|')
    if len(values) not in (5, 6, 7):
        return None
    fmt = render_inner or escape
    sup_before, sub_before, main, sup_after, sub_after = [fmt(unquote(v)) for v in values[:5]]
    square_root = len(values) >= 6 and unquote(values[5]) == 'true'
    degree = unquote(values[6]).strip() if len(values) == 7 else ''
    main_html = _root_html(main, fmt(degree) if degree else '') if square_root else f'<span>{main}</span>'
    side_style = 'display:inline-block; vertical-align:middle; text-align:center; line-height:1; font-size:0.8em; margin:-0.35em 1px;'

    def side(sup_html, sub_html):
        if not (sup_html or sub_html):
            return ''
        return (
            f'<span style="{side_style}">'
            f'<span style="display:block; min-height:1em; line-height:1;">{sup_html}</span>'
            f'<span style="display:block; min-height:1em; line-height:1; margin-top:0.15em;">{sub_html}</span></span>'
        )

    # The scripts never enlarge the line (negative margins), so the main text stays on the surrounding baseline.
    return (
        '<span style="display:inline-block; white-space:nowrap; vertical-align:baseline;">'
        + side(sup_before, sub_before) + main_html + side(sup_after, sub_after) + '</span>'
    )


DEFAULT_SPACE_MM = 20
_SPACE_RE = re.compile(r'\[SPACE:([\d.]+)(?::([\d.]+)mm)?\]')
_COLUMNS_RE = re.compile(r'\[COLS:(\d+)(\|line)?\](.*?)\[/COLS\]', re.DOTALL)


def render_space_token(part):
    """Render [SPACE:id:50mm] as a blank block of exactly that many millimetres on paper.

    Older [SPACE:id] tokens carry no height and use the 20mm default.
    Returns None when the token is malformed.
    """
    match = _SPACE_RE.fullmatch(part)
    if not match:
        return None
    height = float(match.group(2)) if match.group(2) else DEFAULT_SPACE_MM
    height = max(5.0, min(300.0, height))
    height_text = f'{height:g}'
    return (
        f'<div class="working-space" style="width:100%; height:{height_text}mm; min-height:{height_text}mm; '
        'margin:0; background:white; border:none; break-inside:avoid; page-break-inside:avoid;"></div>'
    )


# One complete [COLS:n|line] ... [COL] ... [/COLS] block, used as a TOKEN in the main render pattern.
# It is deliberately not split off before formatting is parsed: that lets **bold**, *italic* and __underline__
# that start before the block and end after it wrap the columns too, e.g.  **Solution: ... [COLS:2]..[/COLS] ... **
COLUMNS_TOKEN_PATTERN = r'\[COLS:\d+(?:\|line)?\].*?\[/COLS\]'


def render_columns_block(part, render):
    """Render ONE complete [COLS:n|line] ... [COL] ... [/COLS] block as a grid of columns.

    ``render`` formats every individual column, so every other token (formulas, fractions, brackets,
    tables, images, bold...) still works in a column. Returns None when ``part`` is not a well-formed block,
    so the caller shows it as plain text instead of recursing on it.
    """
    match = _COLUMNS_RE.fullmatch(part)
    if not match:
        return None
    columns = [column.removeprefix('\n').removesuffix('\n') for column in match.group(3).split('[COL]')]
    columns += [''] * (int(match.group(1)) - len(columns))
    ruled = bool(match.group(2))
    cells = ''.join(
        '<div style="white-space:pre-wrap; overflow-wrap:anywhere; min-width:0;'
        + (' border-left:1px solid #111; padding-left:3mm; margin-left:-3mm;' if ruled and index else '')
        + f'">{render(column)}</div>'
        for index, column in enumerate(columns)
    )
    return (
        f'<div class="answer-columns" style="display:grid; grid-template-columns:repeat({len(columns)}, minmax(0, 1fr)); '
        f'column-gap:6mm; width:100%; align-items:start; margin:4px 0;">{cells}</div>'
    )


def render_with_columns(text, render):
    """Kept for older callers: render every column block in ``text`` and pass the text around them to ``render``.

    The renderers no longer call this (they treat the block as a token), so formatting can span a block.
    """
    if not _COLUMNS_RE.search(text):
        return escape(text)
    output = []
    position = 0
    for match in _COLUMNS_RE.finditer(text):
        if match.start() > position:
            output.append(render(text[position:match.start()]))
        output.append(render_columns_block(match.group(0), render))
        position = match.end()
    if position < len(text):
        output.append(render(text[position:]))
    return ''.join(output)


_BRACKET_PATHS = {
    'square': 'M9,1 L2,1 L2,99 L9,99',
    'rounded': 'M8,1 C1,28 1,72 8,99',
    'curly': 'M9,1 C5,1 5,6 5,16 L5,40 C5,46 3,50 1,50 C3,50 5,54 5,60 L5,84 C5,94 5,99 9,99',
}


def bracket_glyph_html(opening, shape, height=None):
    """Thin stroked bracket that stretches with its content (same drawing as the frontend).

    ``height`` None means "stretch to the content" (matrix, enclosing brackets)."""
    if height:
        ratio, low, high = (0.2, 10, 26) if shape == 'curly' else (0.1, 7, 14) if shape == 'square' else (0.14, 8, 20)
        width = round(min(high, max(low, height * ratio)))
    else:
        width = 11 if shape == 'curly' else 7 if shape == 'square' else 9
    min_height = f' min-height:{height}px;' if height else ''
    flip = '' if opening else ' transform:scaleX(-1);'
    path = _BRACKET_PATHS.get(shape, _BRACKET_PATHS['rounded'])
    return (
        f'<span style="position:relative; flex:none; display:block; width:{width}px;{min_height}">'
        '<svg viewBox="0 0 10 100" preserveAspectRatio="none" aria-hidden="true" '
        f'style="position:absolute; top:0; left:0; width:100%; height:100%; overflow:visible;{flip}">'
        f'<path d="{path}" fill="none" stroke="#111" stroke-width="1.3" stroke-linejoin="round" '
        'stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg></span>'
    )


def split_matrix_cells(data):
    """Split matrix cell data on '|' outside nested [...] tokens (so fractions, brackets etc. stay whole)."""
    cells, current, depth = [], '', 0
    for char in data:
        if char == '[':
            depth += 1
        elif char == ']':
            depth -= 1
        if char == '|' and depth == 0:
            cells.append(current)
            current = ''
        else:
            current += char
    cells.append(current)
    return cells


def build_matrix_html(rows, cols, cell_html):
    """Compact inline matrix, vertically centred on the text line. ``cell_html(index)`` returns a cell's HTML."""
    body = ''.join(
        '<tr>' + ''.join(
            f'<td style="padding:0 5px; text-align:center; vertical-align:middle; white-space:nowrap;">{cell_html(r * cols + c)}</td>'
            for c in range(cols)
        ) + '</tr>'
        for r in range(rows)
    )
    return (
        '<span style="display:inline-flex; align-items:center; vertical-align:middle; margin:0 3px; line-height:1.25;">'
        f'<span style="align-self:stretch; display:flex;">{bracket_glyph_html(True, "square")}</span>'
        f'<table style="border-collapse:collapse; margin:2px 1px;"><tbody>{body}</tbody></table>'
        f'<span style="align-self:stretch; display:flex;">{bracket_glyph_html(False, "square")}</span></span>'
    )


def render_bracket_token(part, render_inner=None):
    """Render a [BRACKET:side|shape|height|encodedText] token as HTML.

    side is opening, closing or both (an enclosing pair); height is a pixel size, or 0/auto to stretch
    to the content. Mirrors the frontend renderer (renderTextWithImages.js). ``render_inner`` formats the
    decoded text so nested formatting (fractions, roots, sup/sub...) renders too.
    Returns None when the token is malformed so callers can emit it unchanged.
    """
    try:
        side, shape, height_text, encoded_text = part[9:-1].split('|', 3)
        height = None if height_text in ('0', 'auto') else max(20, min(400, int(height_text)))
    except (ValueError, TypeError):
        return None
    decoded = unquote(encoded_text)
    inner = render_inner(decoded) if render_inner else escape(decoded)
    show_left = side in ('opening', 'both')
    show_right = side in ('closing', 'both')
    min_height = f' min-height:{height}px;' if height else ''
    return (
        f'<span style="display:inline-flex; align-items:stretch;{min_height} '
        'line-height:1.2; vertical-align:middle; margin:2px; padding:1px 0;">'
        f'{bracket_glyph_html(True, shape, height) if show_left else ""}'
        '<span style="display:inline-flex; align-items:center; text-align:left; padding:0 3px; '
        f'min-width:12px; white-space:pre-wrap; overflow-wrap:anywhere;">{inner}</span>'
        f'{bracket_glyph_html(False, shape, height) if show_right else ""}</span>'
    )


def _process_question_text(text, images=None, answer_lines=None, image_positions=None):
    """
    Process question text to render images, answer lines, tables, matrices, fractions, 
    superscript, subscript, and other formatting with support for nested formatting
    """
    if not text:
        return ""

    
    # Helper function to render nested formatting within fractions and other content
    def render_nested_format(content):
        """Process nested formatting like [SUP], [SUB], bold, italic, underline"""
        if not content:
            return content
        
        # Pattern to match nested formatting tags
        nested_pattern = r'(\[SUP\].*?\[/SUP\]|\[SUB\].*?\[/SUB\]|\*\*.*?\*\*|\*(?!\*)[^*]+?\*|__.*?__)'
        nested_parts = re.split(nested_pattern, content)
        
        nested_result = []
        for p in nested_parts:
            if not p:
                continue
            # Superscript
            if p.startswith('[SUP]') and p.endswith('[/SUP]'):
                nested_result.append(f'<sup style="font-size: 0.75em;">{p[5:-6]}</sup>')
            # Subscript
            elif p.startswith('[SUB]') and p.endswith('[/SUB]'):
                nested_result.append(f'<sub style="font-size: 0.75em;">{p[5:-6]}</sub>')
            # Bold
            elif p.startswith('**') and p.endswith('**') and len(p) > 4:
                nested_result.append(f'<strong>{p[2:-2]}</strong>')
            # Italic (single asterisk, not double)
            elif p.startswith('*') and p.endswith('*') and not p.startswith('**') and len(p) > 2:
                nested_result.append(f'<em>{p[1:-1]}</em>')
            # Underline (double underscore)
            elif p.startswith('__') and p.endswith('__') and len(p) > 4:
                nested_result.append(f'<u>{p[2:-2]}</u>')
            # Italic (single underscore)
            elif p.startswith('_') and p.endswith('_') and not p.startswith('__') and len(p) > 2:
                nested_result.append(f'<em>{p[1:-1]}</em>')
            else:
                nested_result.append(p)
        
        return ''.join(nested_result)

    def render_square_roots(content):
        return render_roots_in_html(content)

    # Create lookup dictionaries
    images_dict = {}
    if images:
        for img in images:
            images_dict[float(img.get('id', 0))] = img
    
    lines_dict = {}
    if answer_lines:
        for line in answer_lines:
            lines_dict[float(line.get('id', 0))] = line

    positions_dict = image_positions or {}
    
    # Enhanced pattern to include all formatting tags - using more specific patterns for fractions
    pattern = r'(\*\*.*?\*\*|\*.*?\*|__.*?__|\[SUP\].*?\[/SUP\]|\[SUB\].*?\[/SUB\]|\[FORMULA:[^\]]+\]|' + ROOT_TOKEN_PATTERN + r'|' + SUM_TOKEN_PATTERN + r'|\[TREE:[^\]]+\]|\[PLOT:[^\]]+\]|\[SQRT:[^\]]+\]|\[BRACKET:[^\]]+\]|' + FRAC_TOKEN_PATTERN + r'|' + MIX_TOKEN_PATTERN + r'|\[TABLE:(?:[^\[\]]|\[[^\]]+\])+\]|\[MATRIX:(?:[^\[\]]|\[[^\]]+\])+\]|\[GRAPH:[\d.]+:[\d.]+x[\d.]+cm\]|\[IMAGE:[\d.]+:(?:\d+x\d+|\d+)px\]|\[LINES:[\d.]+\]|\[SPACE:[\d.]+(?::[\d.]+mm)?\]|' + COLUMNS_TOKEN_PATTERN + r')'
    parts = re.split(pattern, text, flags=re.DOTALL)
    
    result = []

    def render_inner(inner_text):
        return _process_question_text(inner_text, images, answer_lines, image_positions)

    def build_graph_html(graph_id, width_cm, height_cm):
        # Browser print often omits background graphics; SVG line art prints reliably.
        width_mm = max(10, int(round(width_cm * 10)))
        height_mm = max(10, int(round(height_cm * 10)))
        svg_lines = []

        for x in range(width_mm + 1):
            if x % 10 == 0:
                stroke = '#15803d'
                stroke_width = 0.45
            elif x % 5 == 0:
                stroke = '#16a34a'
                stroke_width = 0.28
            else:
                stroke = '#86efac'
                stroke_width = 0.18
            svg_lines.append(
                f'<line x1="{x}" y1="0" x2="{x}" y2="{height_mm}" stroke="{stroke}" stroke-width="{stroke_width}" />'
            )

        for y in range(height_mm + 1):
            if y % 10 == 0:
                stroke = '#15803d'
                stroke_width = 0.45
            elif y % 5 == 0:
                stroke = '#16a34a'
                stroke_width = 0.28
            else:
                stroke = '#86efac'
                stroke_width = 0.18
            svg_lines.append(
                f'<line x1="0" y1="{y}" x2="{width_mm}" y2="{y}" stroke="{stroke}" stroke-width="{stroke_width}" />'
            )

        svg_content = ''.join(svg_lines)
        return (
            '<span style="display:inline-block; margin:8px 4px; vertical-align:middle;">'
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{width_cm}cm" height="{height_cm}cm" '
            f'viewBox="0 0 {width_mm} {height_mm}" preserveAspectRatio="none" '
            f'style="display:block; background:#fff; border:2px solid #15803d; border-radius:4px; box-sizing:border-box; print-color-adjust:exact; -webkit-print-color-adjust:exact;">'
            f'<rect x="0" y="0" width="{width_mm}" height="{height_mm}" fill="#ffffff" />'
            f'{svg_content}'
            f'<rect x="0" y="0" width="{width_mm}" height="{height_mm}" fill="none" stroke="#15803d" stroke-width="0.5" />'
            '</svg>'
            '</span>'
        )
    
    for part in parts:
        if not part:
            continue

        # Answer columns: [COLS:n|line] ... [COL] ... [/COLS]. A token like any other, so formatting that
        # wraps it (**bold** ... [COLS..]..[/COLS] ... **) applies to every column as well.
        if part.startswith('[COLS:') and part.endswith('[/COLS]'):
            columns_html = render_columns_block(part, render_inner)
            result.append(columns_html if columns_html is not None else escape(part))
            continue
        
        # Table: [TABLE:RxC:data] or [TABLE:RxC:data:W:widths:H:heights:M:merged]
        if part.startswith('[TABLE:') and part.endswith(']'):
            try:
                inner = part[7:-1]  # Remove [TABLE: and ]
                parts_list = inner.split(':')
                dimension_match = re.match(r'(\d+)x(\d+)', parts_list[0])
                if dimension_match:
                    rows = int(dimension_match.group(1))
                    cols = int(dimension_match.group(2))
                    cell_data = parts_list[1].split('|') if len(parts_list) > 1 else []
                    
                    # Parse optional widths, heights, and merged cells
                    col_widths = [60] * cols
                    row_heights = [30] * rows
                    merged_cells = {}
                    
                    # Look for width data (W:width1,width2,...)
                    try:
                        width_index = parts_list.index('W')
                        if width_index != -1 and len(parts_list) > width_index + 1:
                            col_widths = [int(w) or 60 for w in parts_list[width_index + 1].split(',')]
                    except (ValueError, IndexError):
                        pass
                    
                    # Look for height data (H:height1,height2,...)
                    try:
                        height_index = parts_list.index('H')
                        if height_index != -1 and len(parts_list) > height_index + 1:
                            row_heights = [int(h) or 30 for h in parts_list[height_index + 1].split(',')]
                    except (ValueError, IndexError):
                        pass
                    
                    # Look for merged cell data (M:r,c,colspan,rowspan;...)
                    try:
                        merge_index = parts_list.index('M')
                        if merge_index != -1 and len(parts_list) > merge_index + 1:
                            merge_data = parts_list[merge_index + 1].split(';')
                            for m in merge_data:
                                cell_info = m.split(',')
                                if len(cell_info) == 4:
                                    r, c, colspan, rowspan = map(int, cell_info)
                                    if r not in merged_cells:
                                        merged_cells[r] = {}
                                    merged_cells[r][c] = {'colspan': colspan, 'rowspan': rowspan}
                    except (ValueError, IndexError):
                        pass
                    
                    # Helper to check if cell should be skipped (part of merged cell)
                    def is_cell_merged(row_idx, col_idx):
                        for r in range(row_idx + 1):
                            for c in range(col_idx + 1):
                                if r in merged_cells and c in merged_cells[r]:
                                    cell = merged_cells[r][c]
                                    colspan = cell.get('colspan', 1)
                                    rowspan = cell.get('rowspan', 1)
                                    end_row = r + rowspan - 1
                                    end_col = c + colspan - 1
                                    
                                    if (row_idx >= r and row_idx <= end_row and 
                                        col_idx >= c and col_idx <= end_col):
                                        # This cell is within a merged cell's span
                                        if r == row_idx and c == col_idx:
                                            return False  # This is the origin cell
                                        return True  # This cell should be skipped
                        return False
                    
                    # Build HTML table
                    table_html = '<table style="border: 1px solid #000; border-collapse: collapse; margin: 8px 0; display: inline-table;"><tbody>'
                    
                    for row_idx in range(rows):
                        table_html += '<tr>'
                        for col_idx in range(cols):
                            # Skip cells that are part of a merged cell
                            if is_cell_merged(row_idx, col_idx):
                                continue
                            
                            cell_index = row_idx * cols + col_idx
                            cell_value = cell_data[cell_index] if cell_index < len(cell_data) else ''
                            # Process nested formatting in table cells
                            cell_html = render_nested_format(cell_value.replace('\\n', '\n')) if cell_value else '&nbsp;'
                            width = col_widths[col_idx] if col_idx < len(col_widths) else 60
                            height = row_heights[row_idx] if row_idx < len(row_heights) else 30
                            
                            # Check if this cell is the origin of a merged cell
                            merge_info = merged_cells.get(row_idx, {}).get(col_idx, {'colspan': 1, 'rowspan': 1})
                            colspan = merge_info.get('colspan', 1)
                            rowspan = merge_info.get('rowspan', 1)
                            
                            colspan_attr = f' colspan="{colspan}"' if colspan > 1 else ''
                            rowspan_attr = f' rowspan="{rowspan}"' if rowspan > 1 else ''
                            
                            table_html += f'<td{colspan_attr}{rowspan_attr} style="border: 1px solid #000; padding: 8px; width: {width}px; height: {height}px; min-width: 60px; min-height: 30px; white-space: pre-wrap;">{cell_html}</td>'
                        table_html += '</tr>'
                    
                    table_html += '</tbody></table>'
                    result.append(table_html)
                    continue
            except Exception:
                result.append(part)
                continue
        
        # Matrix: [MATRIX:RxC:data] - with support for nested formatting in cells
        if part.startswith('[MATRIX:') and part.endswith(']'):
            try:
                inner = part[8:-1]  # Remove [MATRIX: and ]
                parts_list = inner.split(':', 1)
                dimension_match = re.match(r'(\d+)x(\d+)', parts_list[0])
                if dimension_match:
                    rows = int(dimension_match.group(1))
                    cols = int(dimension_match.group(2))
                    cell_data = split_matrix_cells(parts_list[1]) if len(parts_list) > 1 else []
                    
                    # Build HTML matrix with brackets
                    matrix_html = build_matrix_html(rows, cols, lambda i: (render_inner(cell_data[i]) if i < len(cell_data) and cell_data[i] else '&nbsp;'))
                    result.append(matrix_html)
                    continue
            except Exception:
                result.append(part)
                continue
        
        # Fraction: [FRAC:num:den] - numerator/denominator are fully rendered (nested fractions, roots, brackets...)
        if part.startswith('[FRAC:') and part.endswith(']'):
            frac_html = render_frac_token(part, render_inner)
            result.append(frac_html if frac_html is not None else part)
            continue

        # Mixed fraction: [MIX:whole:num:den]
        if part.startswith('[MIX:') and part.endswith(']'):
            mix_html = render_mix_token(part, render_inner)
            result.append(mix_html if mix_html is not None else part)
            continue

        # Superscript: [SUP]content[/SUP]
        if part.startswith('[SUP]') and part.endswith('[/SUP]'):
            content = part[5:-6]
            result.append(f'<sup style="font-size: 0.75em;">{render_inner(content)}</sup>')
            continue
            
        # Subscript: [SUB]content[/SUB]
        if part.startswith('[SUB]') and part.endswith('[/SUB]'):
            content = part[5:-6]
            result.append(f'<sub style="font-size: 0.75em;">{render_inner(content)}</sub>')
            continue

        # Formula, root and square-root tokens (nested tokens inside are rendered recursively)
        if part.startswith('[FORMULA:') and part.endswith(']'):
            formula_html = render_formula_token(part, render_inner)
            result.append(formula_html if formula_html is not None else part)
            continue

        if part.startswith('[ROOT:') and part.endswith(']'):
            result.append(render_root_token(part, render_inner))
            continue

        if part.startswith('[SUM:') and part.endswith(']'):
            result.append(render_sum_token(part, render_inner))
            continue

        if part.startswith('[TREE:') and part.endswith(']'):
            result.append(render_tree_token(part, render_inner))
            continue

        if part.startswith('[PLOT:') and part.endswith(']'):
            result.append(render_plot_token(part))
            continue

        if part.startswith('[SQRT:') and part.endswith(']'):
            result.append(render_sqrt_token(part, render_inner))
            continue

        if part.startswith('[BRACKET:') and part.endswith(']'):
            bracket_html = render_bracket_token(
                part, render_inner
            )
            result.append(bracket_html if bracket_html is not None else part)
            continue

        # Bold: **text**
        if part.startswith('**') and part.endswith('**') and len(part) > 4:
            content = part[2:-2]
            result.append(f'<strong>{render_inner(content)}</strong>')
            continue
            
        # Italic: *text* (not **)
        if part.startswith('*') and part.endswith('*') and not part.startswith('**') and len(part) > 2:
            content = part[1:-1]
            result.append(f'<em>{render_inner(content)}</em>')
            continue
            
        # Underline: __text__
        if part.startswith('__') and part.endswith('__') and len(part) > 4:
            content = part[2:-2]
            result.append(f'<u>{render_inner(content)}</u>')
            continue
            
        # Answer lines: [LINES:id]
        elif part.startswith('[LINES:') and part.endswith(']'):
            line_match = re.match(r'\[LINES:([\d.]+)\]', part)
            if line_match:
                line_id = float(line_match.group(1))
                line_config = lines_dict.get(line_id)
                
                if line_config:
                    num_lines = line_config.get('numberOfLines', 5)
                    line_height = line_config.get('lineHeight', 30)
                    line_style = line_config.get('lineStyle', 'dotted')
                    opacity = line_config.get('opacity', 0.5)
                    
                    full_lines = int(num_lines)
                    has_half_line = (num_lines % 1) != 0
                    
                    lines_html = '<div class="answer-lines">'
                    
                    # Full lines
                    for _ in range(full_lines):
                        lines_html += f'<div class="answer-line {line_style}" style="height: {line_height}px; border-bottom: 2px {line_style} rgba(0, 0, 0, {opacity});"></div>'
                    
                    # Half line if needed
                    if has_half_line:
                        half_height = line_height / 2
                        lines_html += f'<div class="answer-line {line_style}" style="height: {half_height}px; border-bottom: 2px {line_style} rgba(0, 0, 0, {opacity});"></div>'
                    
                    lines_html += '</div>'
                    result.append(lines_html)
                else:
                    result.append(f'<div style="margin: 10px 0; padding: 10px; background: #fff3cd; border: 1px solid #ffc107; border-radius: 4px; font-size: 11pt;"> Answer Lines (ID: {int(line_id)})</div>')
        
        # Working space: [SPACE:id:HEIGHTmm] (old [SPACE:id] = 20mm)
        elif part.startswith('[SPACE:') and part.endswith(']'):
            space_html = render_space_token(part)
            result.append(space_html if space_html is not None else part)


        # Graphs: [GRAPH:id:WxHcm]
        elif part.startswith('[GRAPH:') and part.endswith(']'):
            graph_match = re.match(r'\[GRAPH:([\d.]+):([\d.]+)x([\d.]+)cm\]', part)
            if graph_match:
                graph_id = float(graph_match.group(1))
                width_cm = float(graph_match.group(2))
                height_cm = float(graph_match.group(3))
                
                # Validate dimensions
                width_cm = max(1, width_cm)
                height_cm = max(1, height_cm)
                result.append(build_graph_html(graph_id, width_cm, height_cm))
        
        # Images: [IMAGE:id:WxH] or [IMAGE:id:Wpx]
        elif part.startswith('[IMAGE:') and part.endswith('px]'):
            image_match_new = re.match(r'\[IMAGE:([\d.]+):(\d+)x(\d+)px\]', part)
            image_match_old = re.match(r'\[IMAGE:([\d.]+):(\d+)px\]', part)
            
            if image_match_new or image_match_old:
                if image_match_new:
                    image_id = float(image_match_new.group(1))
                    image_width = int(image_match_new.group(2))
                    image_height = int(image_match_new.group(3))
                else:
                    image_id = float(image_match_old.group(1))
                    image_width = int(image_match_old.group(2))
                    image_height = None
                
                image = images_dict.get(image_id)
                
                if image and image.get('url'):
                    img_url = image['url']
                    img_alt = image.get('name', 'Question image')
                    
                    style = f"width: {image_width}px;"
                    if image_height:
                        style += f" height: {image_height}px;"
                    position = positions_dict.get(str(image_id)) or positions_dict.get(int(image_id))
                    if position:
                        try:
                            x = max(0, float(position.get('x', 0)))
                            y = max(0, float(position.get('y', 0)))
                            result.append(
                                f'<span style="position:absolute; left:{x}px; top:{y}px;">'
                                f'<img src="{img_url}" alt="{escape(str(img_alt))}" class="question-image" style="{style}" />'
                                '</span>'
                            )
                        except (TypeError, ValueError, AttributeError):
                            result.append(
                                f'<img src="{img_url}" alt="{escape(str(img_alt))}" class="question-image" '
                                f'style="{style} display:block; max-width:100%; margin:8px 0;" />'
                            )
                    else:
                        result.append(
                            f'<img src="{img_url}" alt="{escape(str(img_alt))}" class="question-image" '
                            f'style="{style} display:block; max-width:100%; margin:8px 0;" />'
                        )
                else:
                    result.append(f'<div style="margin: 10px 0; padding: 10px; background: #f8d7da; border: 1px solid #dc3545; border-radius: 4px; font-size: 11pt;">❌ Image Not Found (ID: {int(image_id)})</div>')
        
        # Regular text
        else:
            result.append(escape(part))
    
    return ''.join(result)
