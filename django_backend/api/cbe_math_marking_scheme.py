"""
Marking scheme for CBE Core Mathematics (Grade 10).

Page 1 carries the exam title block, then two columns: the left column is the Section A answer
table (question number | answer, e.g. "1 | D") and the right column starts the Section B answers,
which carry on column after column (and page after page) from there.
"""

import re
from html import escape

from .cover.math.cbe_math_coverpage import CBEMathematicsG10MarkingSchemeCoverpage
from .marking_scheme_template import _process_answer_text

_LETTER = re.compile(r'^\s*\(?\s*([A-Ha-h])\s*\)?(?:[\s.:)\-]|$)')


def mcq_answer_letter(item):
    """Best-effort single answer letter for an MCQ (correct_answer, then answer text, then options)."""
    for raw in (item.get('correct_answer'), item.get('answer')):
        if not raw:
            continue
        m = _LETTER.match(str(raw))
        if m:
            return m.group(1).upper()
    options = item.get('options')
    answer = str(item.get('correct_answer') or item.get('answer') or '').strip().lower()
    if options and answer:
        pairs = options.items() if isinstance(options, dict) else [
            (chr(65 + i), (o.get('text') if isinstance(o, dict) else o)) for i, o in enumerate(options)]
        for label, text in pairs:
            if str(text).strip().lower() == answer:
                return str(label).upper()
    fallback = str(item.get('correct_answer') or item.get('answer') or '').strip()
    return escape(fallback[:12]) if fallback else '-'


def generate_cbe_math_marking_scheme_html(coverpage_data, items, coverpage_class=None):
    coverpage_class = coverpage_class or CBEMathematicsG10MarkingSchemeCoverpage
    try:
        section_a_count = int(coverpage_data.get('section_a_questions', 20))
    except (TypeError, ValueError):
        section_a_count = 20
    section_a_marks = coverpage_data.get('section_a_marks', 15)
    section_b_marks = coverpage_data.get('section_b_marks', 60)

    rows_a, blocks_b = '', ''
    for item in items:
        number = item.get('number')
        if number <= section_a_count:
            letter = mcq_answer_letter(item)   # a letter, or an already-escaped fallback
            rows_a += f'<tr><td class="qn">{number}</td><td class="ans">{letter}</td></tr>'
        else:
            answer = _process_answer_text(
                item.get('answer', ''), item.get('answer_inline_images', []),
                item.get('answer_answer_lines', []))
            marks = item.get('marks')
            marks_html = f'<span class="b-marks">[{marks}]</span>' if marks else ''
            blocks_b += (f'<div class="b-item"><span class="b-num">{number}.</span>'
                         f'<div class="b-text">{answer}</div>{marks_html}</div>')

    title_html = coverpage_class.generate_html(coverpage_data)
    paper_name = escape(str(coverpage_data.get('paper_name', 'CORE MATHEMATICS')))
    return f"""
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Marking Scheme - {paper_name}</title>
<style>
  @page {{ size: A4; margin: 14mm; }}
  * {{ box-sizing: border-box; }}
  body {{ font-family: 'Times New Roman', Times, serif; font-size: 11.5pt; color: #000; margin: 0; background: #f0f0f0; }}
  .sheet {{ width: 210mm; margin: 8mm auto; padding: 14mm; background: #fff; box-shadow: 0 0 8px rgba(0,0,0,.15); }}
  @media print {{ body {{ background: #fff; }} .sheet {{ width: auto; margin: 0; padding: 0; box-shadow: none; }} }}

  .ms-title {{ text-align: center; border-bottom: 1.5px solid #000; padding-bottom: 3mm; margin-bottom: 4mm; }}
  .ms-logo {{ max-height: 18mm; margin-bottom: 1mm; }}
  .ms-title h1 {{ font-size: 15pt; margin: 0 0 1mm; text-transform: uppercase; }}
  .ms-title h2 {{ font-size: 12.5pt; margin: 0 0 .5mm; text-transform: uppercase; }}
  .ms-title .ms-label {{ letter-spacing: 1px; margin-top: 1mm; }}
  .ms-meta {{ font-size: 10pt; margin-top: 1.5mm; }}

  .columns {{ column-count: 2; column-gap: 9mm; column-rule: 1px solid #999; }}
  .col-heading {{ font-weight: bold; text-transform: uppercase; font-size: 11.5pt; margin: 0 0 2mm;
                  border-bottom: 1px solid #000; padding-bottom: 1mm; break-after: avoid; }}
  .section-b-start {{ break-before: column; }}

  table.keys {{ width: 100%; border-collapse: collapse; }}
  table.keys th, table.keys td {{ border: 1px solid #000; padding: 1.6mm 2mm; text-align: center; font-size: 11.5pt; }}
  table.keys th {{ background: #eee; }}
  table.keys td.ans {{ font-weight: bold; font-size: 12.5pt; }}
  table.keys tr {{ break-inside: avoid; }}

  .b-item {{ display: flex; gap: 2mm; align-items: flex-start; margin-bottom: 3mm; break-inside: avoid; line-height: 1.4; }}
  .b-num {{ min-width: 8mm; font-weight: bold; }}
  .b-text {{ flex: 1; white-space: pre-wrap; }}
  .b-marks {{ font-weight: bold; white-space: nowrap; }}
  .answer-image {{ max-width: 100%; }}
</style>
</head>
<body>
<div class="sheet">
  {title_html}
  <div class="columns">
    <div class="col-a">
      <div class="col-heading">Section A ({section_a_marks} marks)</div>
      <table class="keys">
        <thead><tr><th>Question</th><th>Answer</th></tr></thead>
        <tbody>{rows_a}</tbody>
      </table>
    </div>
    <div class="section-b-start col-heading">Section B ({section_b_marks} marks)</div>
    {blocks_b}
  </div>
</div>
</body>
</html>
"""
