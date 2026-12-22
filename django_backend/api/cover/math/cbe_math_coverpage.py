from html import escape

from api.cover.format_time import format_time_allocation

DEFAULT_INSTRUCTIONS = [
    'Write your name, your assessment number and your school\'s name in the spaces provided.',
    'Attempt <b>ALL</b> questions in Sections A and B.',
    'In Section A, circle the correct response.',
    'In Section B, write your responses in the spaces provided below each question.',
    'Additional space for answers and rough work is provided at the end of this booklet.',
    'Use <b>blue</b> or <b>black</b> ink only.',
    'All responses must be written in English.',
    'For \u03c0, use either the calculator value or 3.142.',
    'Non-programmable calculators may be used.',
]

ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii']


def _numbers_for_tasks(question_ids, metadata):
    """Question numbers per task, derived from the paper's final question order."""
    task_map = (metadata or {}).get('question_task_map', {}) or {}
    numbers = {}
    for position, qid in enumerate(question_ids or [], start=1):
        task = task_map.get(str(qid))
        if task is not None:
            numbers.setdefault(int(task), []).append(position)
    return numbers


class CBEMathematicsG10Coverpage:
    """Cover page for CBE Core Mathematics (Grade 10): instructions + task grid."""

    @staticmethod
    def generate_default_coverpage_data(generated_paper, paper):
        metadata = getattr(generated_paper, 'metadata', {}) or {}
        numbers = _numbers_for_tasks(generated_paper.question_ids, metadata)
        tasks = []
        for t in metadata.get('tasks', []):
            tasks.append({
                'task': t.get('task'),
                'topic_name': t.get('topic_name', ''),
                'max_score': t.get('max_score', 0),
                'question_numbers': numbers.get(int(t.get('task', 0)), []),
            })
        grade = metadata.get('grade', 10)
        try:
            time_allocation = format_time_allocation(paper.time_allocation)
        except Exception:
            time_allocation = ''
        return {
            'school_name': 'EXAMINATION CENTRE',
            'school_logo': '/exam.png',
            'logo_position': 'center',
            'class_name': f'GRADE {grade}',
            'grade': grade,
            'exam_title': 'END TERM ASSESSMENT 2026',
            'paper_name': 'CORE MATHEMATICS',
            'paper_type': metadata.get('paper_type', 'CBE_CORE_MATH_G10'),
            'time_allocation': time_allocation,
            'total_marks': generated_paper.total_marks or sum(t['max_score'] for t in tasks),
            'total_questions': generated_paper.total_questions,
            'section_a_questions': metadata.get('section_a_questions', 20),
            'section_a_marks': metadata.get('section_a_marks', 15),
            'section_b_questions': metadata.get('section_b_questions', 15),
            'section_b_marks': metadata.get('section_b_marks', 60),
            'tasks': tasks,
            'instructions': list(DEFAULT_INSTRUCTIONS),
            'candidate_name_field': True,
            'candidate_number_field': True,
            'date_field': False,
        }

    @staticmethod
    def _grid_rows(data):
        rows = ''
        total = 0
        for t in data.get('tasks', []):
            nums = ', '.join(str(n) for n in t.get('question_numbers', []))
            total += int(t.get('max_score') or 0)
            rows += (
                '<tr>'
                f'<td class="task-cell"><b>Task {escape(str(t.get("task", "")))} - {escape(t.get("topic_name", ""))}</b>'
                f'<br><span class="qns">(Qns {escape(nums)})</span></td>'
                f'<td class="num"><b>{escape(str(t.get("max_score", "")))}</b></td>'
                '<td class="score"></td>'
                '</tr>'
            )
        grand = data.get('total_marks') or total
        rows += (
            '<tr class="total-row"><td class="task-cell"><b>Total</b></td>'
            f'<td class="num"><b>{escape(str(grand))}</b></td><td class="score"></td></tr>'
        )
        return rows

    @staticmethod
    def generate_html(data):
        school = escape(str(data.get('school_name', 'EXAMINATION CENTRE')))
        exam_title = escape(str(data.get('exam_title', '')))
        paper_name = escape(str(data.get('paper_name', 'CORE MATHEMATICS')))
        class_name = escape(str(data.get('class_name', '')))
        time_allocation = escape(str(data.get('time_allocation', '')))
        total_marks = escape(str(data.get('total_marks', '')))
        logo = data.get('school_logo')
        logo_html = (f'<img src="{escape(str(logo))}" alt="" class="logo" '
                     'onerror="this.style.display=\'none\'">') if logo else ''

        instructions = data.get('instructions') or DEFAULT_INSTRUCTIONS
        items = ''
        for i, text in enumerate(instructions):
            label = ROMAN[i] if i < len(ROMAN) else str(i + 1)
            # instruction text may carry <b> tags from the defaults; anything else is escaped
            safe = escape(str(text)).replace('&lt;b&gt;', '<b>').replace('&lt;/b&gt;', '</b>')
            items += f'<li><span class="roman">({label})</span><span>{safe}</span></li>'

        grid_rows = CBEMathematicsG10Coverpage._grid_rows(data)

        return f"""
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{paper_name} - Coverpage</title>
<style>
  @page {{ size: A4; margin: 15mm; }}
  * {{ box-sizing: border-box; }}
  body {{ font-family: 'Times New Roman', Times, serif; font-size: 12pt; color: #000; background: #fff; margin: 0; }}
  .cover {{ width: 100%; padding: 4mm 2mm; }}
  .title-block {{ text-align: center; margin-bottom: 8mm; }}
  .logo {{ max-height: 24mm; margin-bottom: 2mm; }}
  .title-block h1 {{ font-size: 17pt; margin: 0 0 2mm; text-transform: uppercase; }}
  .title-block h2 {{ font-size: 14pt; margin: 0 0 1mm; text-transform: uppercase; }}
  .title-block .meta {{ font-size: 11.5pt; margin-top: 2mm; }}
  .fields {{ width: 100%; border-collapse: collapse; margin-bottom: 6mm; }}
  .fields td {{ padding: 3mm 0 0; font-weight: bold; white-space: nowrap; vertical-align: bottom; height: 11mm; }}
  .fields td:nth-child(odd) {{ padding-right: 2mm; }}
  .fields .line {{ border-bottom: 1.5px solid #000; width: 38%; }}
  .fields .gap {{ width: 4%; }}
  .two-col {{ display: flex; gap: 6mm; align-items: flex-start; border-top: 1.5px solid #000; padding-top: 4mm; }}
  .instructions {{ flex: 1 1 48%; }}
  .instructions h3 {{ margin: 0 0 3mm; font-size: 12.5pt; }}
  .instructions ul {{ list-style: none; padding: 0; margin: 0; }}
  .instructions li {{ margin-bottom: 2.6mm; line-height: 1.35; font-size: 11.5pt; display: flex; gap: 2mm; }}
  .instructions li > span:last-child {{ flex: 1; }}
  .roman {{ display: inline-block; min-width: 11mm; }}
  .grid {{ flex: 1 1 52%; }}
  .grid table {{ width: 100%; border-collapse: collapse; }}
  .grid th, .grid td {{ border: 1.5px solid #000; padding: 2.2mm 2.5mm; vertical-align: top; font-size: 11pt; }}
  .grid .teacher {{ text-align: center; font-weight: bold; }}
  .grid th {{ text-align: center; }}
  .grid .num {{ text-align: center; width: 20%; }}
  .grid .score {{ width: 24%; }}
  .grid .qns {{ font-size: 10pt; }}
  .grid .total-row td {{ font-size: 11.5pt; }}
  @media print {{ .cover {{ page-break-after: always; }} }}
</style>
</head>
<body>
<div class="cover">
  <div class="title-block">
    {logo_html}
    <h1>{school}</h1>
    <h2>{exam_title}</h2>
    <h2>{class_name} {paper_name}</h2>
    <div class="meta">Time: {time_allocation} &nbsp;|&nbsp; Total marks: {total_marks}</div>
  </div>

  <table class="fields">
    <tr><td>Name:</td><td class="line"></td><td class="gap"></td><td>Assessment No.:</td><td class="line"></td></tr>
    <tr><td>School Name:</td><td class="line"></td><td class="gap"></td><td>Signature:</td><td class="line"></td></tr>
  </table>

  <div class="two-col">
    <div class="instructions">
      <h3>Instructions</h3>
      <ul>{items}</ul>
    </div>
    <div class="grid">
      <table>
        <tr><td colspan="3" class="teacher">For Teacher's Use Only</td></tr>
        <tr><th>&nbsp;</th><th>Max.<br>Score</th><th>Learner's<br>score</th></tr>
        {grid_rows}
      </table>
    </div>
  </div>
</div>
</body>
</html>
"""


class CBEMathematicsG10MarkingSchemeCoverpage:
    """Title block for the CBE Core Mathematics marking scheme (sits on top of the two-column answers)."""

    @staticmethod
    def generate_default_coverpage_data(generated_paper, paper):
        data = CBEMathematicsG10Coverpage.generate_default_coverpage_data(generated_paper, paper)
        data['paper_name'] = f"{data.get('class_name', '')} {data.get('paper_name', '')}".strip()
        return data

    @staticmethod
    def generate_html(data):
        school = escape(str(data.get('school_name', 'EXAMINATION CENTRE')))
        exam_title = escape(str(data.get('exam_title', '')))
        paper_name = escape(str(data.get('paper_name', 'CORE MATHEMATICS')))
        total_marks = escape(str(data.get('total_marks', '')))
        logo = data.get('school_logo')
        logo_html = (f'<img src="{escape(str(logo))}" alt="" class="ms-logo" '
                     'onerror="this.style.display=\'none\'">') if logo else ''
        return f"""
<div class="ms-title">
  {logo_html}
  <h1>{school}</h1>
  <h2>{exam_title}</h2>
  <h2>{paper_name}</h2>
  <h2 class="ms-label">MARKING SCHEME</h2>
  <div class="ms-meta">Total marks: {total_marks} &nbsp;|&nbsp; Confidential: for examiners only</div>
</div>
"""
