"""Full-paper HTML for CBE Core Mathematics (Grade 10): cover page, Section A (MCQ) and Section B."""

import re
from html import escape

from .cover.math.cbe_math_coverpage import CBEMathematicsG10Coverpage
from .process_text import _process_question_text

ROMAN_UPPER = ['A', 'B', 'C', 'D', 'E', 'F']


def _split_cover(cover_html):
    """Pull <style> blocks and the <body> out of a full cover document so we can embed it."""
    styles = '\n'.join(re.findall(r'<style[^>]*>(.*?)</style>', cover_html, flags=re.S))
    m = re.search(r'<body[^>]*>(.*)</body>', cover_html, flags=re.S)
    return styles, (m.group(1) if m else cover_html)


def _options_html(options):
    """Render MCQ options when they are stored as structured data (list or {label: text})."""
    if not options:
        return ''
    pairs = []
    if isinstance(options, dict):
        pairs = [(str(k), str(v)) for k, v in options.items()]
    elif isinstance(options, (list, tuple)):
        for i, opt in enumerate(options):
            if isinstance(opt, dict):
                label = opt.get('label') or opt.get('key') or (ROMAN_UPPER[i] if i < 6 else str(i + 1))
                pairs.append((str(label), str(opt.get('text') or opt.get('value') or '')))
            else:
                pairs.append((ROMAN_UPPER[i] if i < 6 else str(i + 1), str(opt)))
    if not pairs:
        return ''
    rows = ''.join(
        f'<div class="mcq-option"><span class="mcq-letter">{escape(label)}.</span> '
        f'{_process_question_text(text)}</div>' for label, text in pairs)
    return f'<div class="mcq-options">{rows}</div>'


def generate_cbe_math_html(coverpage_data, questions, paper_data=None, coverpage_class=None):
    coverpage_class = coverpage_class or CBEMathematicsG10Coverpage
    cover_styles, cover_body = _split_cover(coverpage_class.generate_html(coverpage_data))

    try:
        section_a_count = int(coverpage_data.get('section_a_questions', 20))
    except (TypeError, ValueError):
        section_a_count = 20
    section_a_marks = coverpage_data.get('section_a_marks', 15)
    section_b_marks = coverpage_data.get('section_b_marks', 60)

    html_a, html_b = '', ''
    for q in questions:
        number = q.get('number')
        text = _process_question_text(
            q.get('text', ''), q.get('question_inline_images', []),
            q.get('question_answer_lines', []), q.get('question_image_positions'))
        if number <= section_a_count:
            html_a += (
                '<div class="question mcq">'
                f'<div class="q-line"><span class="q-number">{number}.</span>'
                f'<div class="q-body">{text}{_options_html(q.get("options"))}</div></div>'
                '</div>')
        else:
            marks = q.get('marks', '')
            label = f'({marks} mark{"s" if marks != 1 else ""})'
            html_b += (
                '<div class="question structured">'
                f'<div class="q-line"><span class="q-number">{number}.</span>'
                f'<div class="q-body">{text}</div>'
                f'<span class="q-marks">{label}</span></div>'
                '<div class="work-space"></div>'
                '</div>')

    extra_pages = ''.join(
        '<div class="extra-page">'
        '<h3>Additional space for answers and rough work</h3>'
        + ''.join('<div class="rule"></div>' for _ in range(30)) + '</div>'
        for _ in range(2))

    paper_name = escape(str(coverpage_data.get('paper_name', 'CORE MATHEMATICS')))
    return f"""
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{paper_name} - Full Preview</title>
<style>
{cover_styles}
  .section-heading {{ text-align: center; font-weight: bold; font-size: 13pt; margin: 6mm 0 3mm;
                      text-transform: uppercase; border-bottom: 1.5px solid #000; padding-bottom: 2mm; }}
  .section-note {{ font-style: italic; margin-bottom: 4mm; font-size: 11pt; }}
  .question {{ margin-bottom: 5mm; page-break-inside: avoid; }}
  .q-line {{ display: flex; gap: 3mm; align-items: flex-start; }}
  .q-number {{ min-width: 9mm; font-weight: bold; }}
  .q-body {{ flex: 1; line-height: 1.5; }}
  .q-marks {{ font-weight: bold; white-space: nowrap; }}
  .mcq-options {{ margin-top: 2mm; }}
  .mcq-option {{ margin: 1mm 0 1mm 4mm; }}
  .mcq-letter {{ font-weight: bold; display: inline-block; min-width: 6mm; }}
  .work-space {{ height: 28mm; }}
  .extra-page {{ page-break-before: always; }}
  .extra-page h3 {{ text-align: center; margin: 0 0 6mm; }}
  .extra-page .rule {{ border-bottom: 1px dotted #000; height: 8.5mm; }}
  .paper-body {{ padding: 0 2mm; }}
  .cover-wrap {{ page-break-after: always; }}
</style>
</head>
<body>
  <div class="cover-wrap">{cover_body}</div>
  <div class="paper-body">
    <div class="section-heading">Section A ({section_a_marks} marks)</div>
    <div class="section-note">Answer ALL questions. Circle the correct response.</div>
    {html_a}
    <div class="section-heading" style="page-break-before: always;">Section B ({section_b_marks} marks)</div>
    <div class="section-note">Answer ALL questions. Write your responses in the spaces provided below each question.</div>
    {html_b}
    {extra_pages}
  </div>
</body>
</html>
"""
