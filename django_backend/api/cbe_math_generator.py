"""
CBE Core Mathematics (Grade 10) paper generator.

Paper shape (75 marks, 35 questions, learner works through 4 "tasks"):

  * Section A - 20 multiple-choice questions, worth 15 marks IN TOTAL. MCQs show no marks on the
    paper: each task's MCQs share whatever is left of the task total after the task's Section B
    questions have been chosen.
  * Section B - 15 structured questions, 60 marks in total, each showing its own marks (3+).
  * Tasks 1-4 are worth 10 / 15 / 29 / 21 marks. Each task is built from ONE topic.
  * Every task has at least 4 MCQs and 6-12 questions in all; heavier tasks tend to get more
    questions. At least one Section B question carries 6+ marks and Section B marks vary.

Selection is deliberately random but fair:
  * with more than 4 topics selected, the 4 used are drawn by weighted random sampling (less-used
    topics and topics NOT used in the last few papers are favoured, but none is ever excluded);
  * the topic -> task assignment is also randomised (bigger pools tend to land on heavier tasks);
  * every question in a topic pool can be picked - less-used questions are only favoured, never
    required - and Section B is found with a randomised subset-sum search so exact task marks hold.

Everything that touches the database lives in CBEMathematicsGenerator.load_data(); the maths
(plan building and subset search) are plain functions so they can be tested on their own.
"""

import itertools
import math
import random
import time
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Sequence

from django.utils import timezone

from .models import GeneratedPaper, Paper, Question, Subject, Topic

PAPER_TYPE = 'CBE_CORE_MATH_G10'
ALGORITHM = 'cbe_task_based_v1'


# ----------------------------------------------------------------------------------------------
# Blueprint
# ----------------------------------------------------------------------------------------------

@dataclass(frozen=True)
class CBEMathBlueprint:
    grade: int = 10
    code_prefix: str = 'CM10'
    task_marks: Sequence[int] = (10, 15, 29, 21)
    section_a_questions: int = 20
    section_a_marks: int = 15
    section_b_questions: int = 15
    section_b_marks: int = 60
    min_a_per_task: int = 4          # MCQs
    min_questions_per_task: int = 6  # A + B
    max_questions_per_task: int = 12
    min_b_per_task: int = 1
    b_min_question_marks: int = 3    # Section B questions are 3+ marks
    b_max_question_marks: int = 12
    high_mark_threshold: int = 6     # at least one Section B question with this many marks or more
    min_distinct_b_marks: int = 3
    min_topics: int = 4
    max_attempts: int = 400
    recent_papers_considered: int = 3
    interleave_tasks: bool = True    # mix tasks inside each section (as on the real paper)

    @property
    def total_marks(self) -> int:
        return self.section_a_marks + self.section_b_marks

    @property
    def total_questions(self) -> int:
        return self.section_a_questions + self.section_b_questions

    @property
    def task_count(self) -> int:
        return len(self.task_marks)


G10_BLUEPRINT = CBEMathBlueprint()


# ----------------------------------------------------------------------------------------------
# Pure helpers (no database)
# ----------------------------------------------------------------------------------------------

def weighted_sample(items: Sequence, weights: Sequence[float], k: int, rng: random.Random) -> list:
    """Weighted sampling without replacement (Efraimidis-Spirakis). Every item with weight > 0 can win."""
    keyed = []
    for item, w in zip(items, weights):
        w = max(float(w), 1e-9)
        keyed.append((rng.random() ** (1.0 / w), item))
    keyed.sort(key=lambda pair: pair[0], reverse=True)
    return [item for _, item in keyed[:k]]


def random_partition(total: int, lows: Sequence[int], highs: Sequence[int],
                     weights: Sequence[float], rng: random.Random) -> Optional[List[int]]:
    """Split ``total`` into len(lows) integers within [low, high], randomly biased by ``weights``."""
    values = list(lows)
    remaining = total - sum(values)
    if remaining < 0 or sum(highs) < total:
        return None
    while remaining > 0:
        open_idx = [i for i in range(len(values)) if values[i] < highs[i]]
        if not open_idx:
            return None
        pick = weighted_sample(open_idx, [weights[i] for i in open_idx], 1, rng)[0]
        values[pick] += 1
        remaining -= 1
    return values


def pick_subset_with_sum(marks: Sequence[int], weights: Sequence[float], count: int, target: int,
                         rng: random.Random) -> Optional[List[int]]:
    """
    Pick ``count`` items whose marks add up to exactly ``target``; return their indexes (or None).

    Items are visited in a weighted-random order and a reachability table (one bitmask of
    achievable sums per item/count) guarantees we never walk into a dead end, so a solution is found
    whenever one exists, and a different one each time.
    """
    n = len(marks)
    if count <= 0 or count > n or target <= 0:
        return None
    order = weighted_sample(list(range(n)), weights, n, rng)
    ms = [marks[i] for i in order]
    ws = [max(weights[i], 1e-9) for i in order]
    full = (1 << (target + 1)) - 1

    # reach[i][c] = bitmask of sums reachable using exactly c items among positions i..n-1
    reach = [[0] * (count + 1) for _ in range(n + 1)]
    reach[n][0] = 1
    for i in range(n - 1, -1, -1):
        m = ms[i]
        for c in range(count + 1):
            mask = reach[i + 1][c]
            if c > 0:
                mask |= (reach[i + 1][c - 1] << m)
            reach[i][c] = mask & full
    if not (reach[0][count] >> target) & 1:
        return None

    chosen: List[int] = []
    need_c, need_s = count, target
    suffix_weight = [0.0] * (n + 1)
    for i in range(n - 1, -1, -1):
        suffix_weight[i] = suffix_weight[i + 1] + ws[i]
    for i in range(n):
        if need_c == 0:
            break
        can_skip = (reach[i + 1][need_c] >> need_s) & 1
        can_take = need_c > 0 and ms[i] <= need_s and (reach[i + 1][need_c - 1] >> (need_s - ms[i])) & 1
        if can_take and can_skip:
            remaining_items = n - i
            mean_w = suffix_weight[i] / remaining_items
            p = (need_c / remaining_items) * (ws[i] / mean_w)
            take = rng.random() < min(0.95, max(0.05, p))
        else:
            take = bool(can_take)
        if take:
            chosen.append(order[i])
            need_c -= 1
            need_s -= ms[i]
    return chosen if need_c == 0 and need_s == 0 else None


def question_weight(times_used: int, last_used, now) -> float:
    """Fresher questions are favoured, but every active question keeps a real chance."""
    w = 1.0 / (1.0 + (times_used or 0))
    if last_used is not None:
        try:
            days = (now - last_used).total_seconds() / 86400.0
            if days < 30:
                w *= 0.5 + 0.5 * (days / 30.0)
        except Exception:
            pass
    return max(w, 0.02)


# ----------------------------------------------------------------------------------------------
# Data containers
# ----------------------------------------------------------------------------------------------

@dataclass
class TopicPool:
    topic: Topic
    mcq: List[Question] = field(default_factory=list)
    section_b: List[Question] = field(default_factory=list)
    weights: Dict[str, float] = field(default_factory=dict)

    @property
    def id(self) -> str:
        return str(self.topic.id)

    @property
    def name(self) -> str:
        return self.topic.name

    @property
    def b_total_marks(self) -> int:
        return sum(q.marks for q in self.section_b)

    @property
    def capacity(self) -> float:
        """How deep the pool is - used to give bigger pools to heavier tasks."""
        return len(self.mcq) + len(self.section_b) + 0.5 * self.b_total_marks / 4.0

    def freshness(self) -> float:
        qs = self.mcq + self.section_b
        if not qs:
            return 0.0
        return sum(self.weights[str(q.id)] for q in qs) / len(qs)


class CBEGenerationError(Exception):
    """Raised when a valid paper cannot be built (message is shown to the user)."""

    def __init__(self, message: str, issues: Optional[List[str]] = None):
        super().__init__(message)
        self.issues = issues or [message]


# ----------------------------------------------------------------------------------------------
# Generator
# ----------------------------------------------------------------------------------------------

class CBEMathematicsGenerator:
    blueprint = G10_BLUEPRINT

    def __init__(self, paper_id: str, selected_topic_ids: List[str], user=None,
                 rng: Optional[random.Random] = None):
        self.paper_id = str(paper_id)
        self.selected_topic_ids = [str(t) for t in selected_topic_ids]
        self.user = user
        self.rng = rng or random.Random()
        self.paper: Optional[Paper] = None
        self.subject: Optional[Subject] = None
        self.pools: List[TopicPool] = []
        self.recent_task_topics: List[List[str]] = []
        self.attempts = 0
        self.result: Optional[dict] = None

    # ------------------------------------------------------------------ data
    def load_data(self):
        bp = self.blueprint
        self.paper = Paper.objects.select_related('subject').get(id=self.paper_id, is_active=True)
        self.subject = self.paper.subject
        if self.subject.curriculum != Subject.CURRICULUM_CBE:
            raise CBEGenerationError('This generator is only for CBE subjects.')

        topics = list(Topic.objects.filter(
            id__in=self.selected_topic_ids, paper__subject=self.subject, is_active=True))
        if not topics:
            raise CBEGenerationError('None of the selected topics were found.')

        now = timezone.now()
        questions = Question.objects.filter(
            subject=self.subject, topic__in=topics, is_active=True)
        by_topic: Dict[str, TopicPool] = {str(t.id): TopicPool(topic=t) for t in topics}
        for q in questions:
            pool = by_topic.get(str(q.topic_id))
            if pool is None:
                continue
            pool.weights[str(q.id)] = question_weight(q.times_used, q.last_used, now)
            if q.is_mcq:
                pool.mcq.append(q)
            elif q.marks >= bp.b_min_question_marks:
                pool.section_b.append(q)
        self.pools = sorted(by_topic.values(), key=lambda p: p.name)

        # Topics used by the most recent papers of this subject (to keep papers varied).
        recent = GeneratedPaper.objects.filter(
            paper=self.paper, metadata__paper_type=PAPER_TYPE
        ).order_by('-created_at')[:bp.recent_papers_considered]
        self.recent_task_topics = [
            [t.get('topic_id') for t in (gp.metadata or {}).get('tasks', [])] for gp in recent
        ]

    # ----------------------------------------------------------- pool report
    def pool_report(self) -> dict:
        """Describe each selected topic and whether it can fill a task (used for guidance)."""
        bp = self.blueprint
        topics = []
        for pool in self.pools:
            reasons = []
            if len(pool.mcq) < bp.min_a_per_task:
                reasons.append(f'needs at least {bp.min_a_per_task} MCQs (has {len(pool.mcq)})')
            if len(pool.section_b) < 2:
                reasons.append(f'needs at least 2 Section B questions of {bp.b_min_question_marks}+ marks '
                               f'(has {len(pool.section_b)})')
            topics.append({
                'id': pool.id, 'name': pool.name,
                'mcq_count': len(pool.mcq),
                'section_b_count': len(pool.section_b),
                'section_b_marks': pool.b_total_marks,
                'eligible': not reasons,
                'reasons': reasons,
            })
        return {'topics': topics, 'eligible_count': sum(1 for t in topics if t['eligible'])}

    # --------------------------------------------------------------- planning
    def _build_plan(self) -> Optional[List[dict]]:
        """Random per-task plan: MCQ count, Section B count, MCQ mark share and Section B marks."""
        bp, rng = self.blueprint, self.rng
        n = bp.task_count
        marks = list(bp.task_marks)
        weights = [float(m) for m in marks]

        a_counts = random_partition(
            bp.section_a_questions, [bp.min_a_per_task] * n,
            [bp.max_questions_per_task - bp.min_b_per_task] * n, weights, rng)
        if a_counts is None:
            return None
        b_lows = [max(bp.min_b_per_task, bp.min_questions_per_task - a) for a in a_counts]
        b_highs = [min(bp.max_questions_per_task - a, (marks[i] - 1) // bp.b_min_question_marks)
                   for i, a in enumerate(a_counts)]
        b_counts = random_partition(bp.section_b_questions, b_lows, b_highs, weights, rng)
        if b_counts is None:
            return None
        # MCQ share per task (sums to section_a_marks); Section B marks = task marks - share.
        share_lows = [max(1, marks[i] - b_counts[i] * bp.b_max_question_marks) for i in range(n)]
        share_highs = [marks[i] - b_counts[i] * bp.b_min_question_marks for i in range(n)]
        shares = random_partition(bp.section_a_marks, share_lows, share_highs, weights, rng)
        if shares is None:
            return None
        return [{
            'task': i + 1, 'max_score': marks[i],
            'a_count': a_counts[i], 'b_count': b_counts[i],
            'section_a_share': shares[i], 'section_b_marks': marks[i] - shares[i],
        } for i in range(n)]

    # ---------------------------------------------------------- topic choice
    def _choose_topics(self, eligible: List[TopicPool]) -> List[TopicPool]:
        bp, rng = self.blueprint, self.rng
        if len(eligible) <= bp.task_count:
            return list(eligible)
        weights = []
        for pool in eligible:
            w = 0.25 + pool.freshness()                 # fresher topics are favoured
            for age, topic_ids in enumerate(self.recent_task_topics):
                if pool.id in topic_ids:
                    w *= (0.35, 0.6, 0.8)[min(age, 2)]  # used recently -> less likely again
            weights.append(w)
        chosen = weighted_sample(eligible, weights, bp.task_count, rng)
        # never repeat the previous paper's exact topic set when there is any alternative
        if self.recent_task_topics and {p.id for p in chosen} == set(self.recent_task_topics[0]) \
                and self.attempts % 4 != 3:
            return self._choose_topics(eligible)
        return chosen

    def _assign_topics(self, chosen: List[TopicPool]) -> List[TopicPool]:
        """Give deeper pools to heavier tasks, with enough randomness that it is not fixed."""
        bp, rng = self.blueprint, self.rng
        best, best_score = None, -math.inf
        for perm in itertools.permutations(chosen):
            fit = sum(bp.task_marks[i] * math.log(1.0 + perm[i].capacity) for i in range(bp.task_count))
            gumbel = -math.log(-math.log(max(rng.random(), 1e-12)))
            score = fit / 25.0 + gumbel
            if score > best_score:
                best, best_score = list(perm), score
        return best

    # -------------------------------------------------------------- selection
    def _fill_task(self, pool: TopicPool, plan: dict) -> Optional[dict]:
        bp, rng = self.blueprint, self.rng
        if len(pool.mcq) < plan['a_count'] or len(pool.section_b) < plan['b_count']:
            return None
        b_pool = pool.section_b
        idx = pick_subset_with_sum(
            [q.marks for q in b_pool], [pool.weights[str(q.id)] for q in b_pool],
            plan['b_count'], plan['section_b_marks'], rng)
        if idx is None:
            return None
        mcqs = weighted_sample(pool.mcq, [pool.weights[str(q.id)] for q in pool.mcq], plan['a_count'], rng)
        return {'mcq': mcqs, 'section_b': [b_pool[i] for i in idx]}

    def _paper_level_ok(self, filled: List[dict]) -> bool:
        bp = self.blueprint
        b_marks = [q.marks for f in filled for q in f['section_b']]
        return (any(m >= bp.high_mark_threshold for m in b_marks)
                and len(set(b_marks)) >= bp.min_distinct_b_marks)

    def _select(self) -> dict:
        bp = self.blueprint
        eligible = [p for p in self.pools
                    if len(p.mcq) >= bp.min_a_per_task and len(p.section_b) >= 2]
        if len(eligible) < bp.min_topics:
            raise CBEGenerationError(
                f'Select at least {bp.min_topics} topics that each have {bp.min_a_per_task}+ MCQs and '
                f'2+ Section B questions ({len(eligible)} of the selected topics qualify).')

        for self.attempts in range(1, bp.max_attempts + 1):
            plan = self._build_plan()
            if plan is None:
                continue
            chosen = self._choose_topics(eligible)
            if len(chosen) < bp.task_count:
                continue
            ordered = self._assign_topics(chosen)
            filled = []
            for pool, task_plan in zip(ordered, plan):
                f = self._fill_task(pool, task_plan)
                if f is None:
                    break
                filled.append(f)
            if len(filled) == bp.task_count and self._paper_level_ok(filled):
                return {'plan': plan, 'pools': ordered, 'filled': filled}

        raise CBEGenerationError(
            'Could not build a valid paper from the selected topics. Select more topics, or add more '
            f'Section B questions (3+ marks, at least one of {bp.high_mark_threshold}+ marks) and '
            'multiple-choice questions.')

    # ------------------------------------------------------------- assembling
    def generate_selection(self) -> dict:
        """Run the selection and return the paper layout (no database writes)."""
        bp, rng = self.blueprint, self.rng
        started = time.time()
        sel = self._select()

        section_a, section_b, task_of = [], [], {}
        for task_no, (pool, f) in enumerate(zip(sel['pools'], sel['filled']), start=1):
            for q in f['mcq']:
                section_a.append(q)
                task_of[str(q.id)] = task_no
            for q in f['section_b']:
                section_b.append(q)
                task_of[str(q.id)] = task_no
        if bp.interleave_tasks:
            rng.shuffle(section_a)
            rng.shuffle(section_b)
        ordered = section_a + section_b

        tasks = []
        for task_no, (pool, plan) in enumerate(zip(sel['pools'], sel['plan']), start=1):
            ids = [str(q.id) for q in ordered if task_of[str(q.id)] == task_no]
            tasks.append({
                'task': task_no,
                'topic_id': pool.id,
                'topic_name': pool.name,
                'max_score': plan['max_score'],
                'section_a_count': plan['a_count'],
                'section_b_count': plan['b_count'],
                'section_a_share': plan['section_a_share'],
                'section_b_marks': plan['section_b_marks'],
                'question_ids': ids,
            })

        b_marks = sorted(q.marks for q in section_b)
        return {
            'questions': ordered,
            'question_ids': [str(q.id) for q in ordered],
            'tasks': tasks,
            'question_task_map': task_of,
            'section_a_count': len(section_a),
            'section_b_count': len(section_b),
            'section_b_marks_list': b_marks,
            'attempts': self.attempts,
            'seconds': round(time.time() - started, 3),
        }

    def check_pool(self) -> dict:
        """Guidance for the UI: can a paper be generated from the selected topics right now?"""
        bp = self.blueprint
        report = self.pool_report()
        issues = []
        if len(self.pools) < bp.min_topics:
            issues.append(f'Select at least {bp.min_topics} topics (one per task). You selected {len(self.pools)}.')
        for t in report['topics']:
            if not t['eligible']:
                issues.append(f"{t['name']}: " + '; '.join(t['reasons']))
        can_generate = False
        if report['eligible_count'] >= bp.min_topics:
            try:
                self.generate_selection()
                can_generate = True
            except CBEGenerationError as exc:
                issues.append(str(exc))
        extra = len(self.pools) - bp.min_topics
        if can_generate and extra > 0:
            note = (f'{len(self.pools)} topics selected: {bp.task_count} of them will be picked for the '
                    f'tasks each time you generate, so every paper differs.')
        elif can_generate:
            note = 'One topic is used for each task. Select more topics for more variety between papers.'
        else:
            note = f'Select at least {bp.min_topics} topics; each task uses one topic.'
        return {
            'can_generate': can_generate,
            'min_topics_required': bp.min_topics,
            'selected_topic_count': len(self.pools),
            'eligible_topic_count': report['eligible_count'],
            'topics': report['topics'],
            'issues': issues,
            'message': note,
        }

    # -------------------------------------------------------------- persisting
    def generate(self) -> GeneratedPaper:
        """Select questions and save the GeneratedPaper (and update question usage)."""
        from datetime import datetime
        from django.db import transaction
        from django.db.models import F

        bp = self.blueprint
        sel = self.generate_selection()
        year = datetime.now().year

        with transaction.atomic():
            count = GeneratedPaper.objects.filter(paper=self.paper, created_at__year=year).count()
            code = f'{bp.code_prefix}-{year}-{count + 1:03d}'
            while GeneratedPaper.objects.filter(unique_code=code).exists():
                count += 1
                code = f'{bp.code_prefix}-{year}-{count + 1:03d}'

            b_marks = sel['section_b_marks_list']
            mark_distribution = {'MCQ': sel['section_a_count']}
            for m in b_marks:
                mark_distribution[str(m)] = mark_distribution.get(str(m), 0) + 1

            gp = GeneratedPaper.objects.create(
                paper=self.paper,
                unique_code=code,
                status='draft',
                question_ids=sel['question_ids'],
                selected_topics=self.selected_topic_ids,
                total_marks=bp.total_marks,
                total_questions=len(sel['question_ids']),
                mark_distribution=mark_distribution,
                topic_distribution={t['topic_name']: t['max_score'] for t in sel['tasks']},
                question_type_distribution={
                    'mcq': sel['section_a_count'], 'structured': sel['section_b_count']},
                generation_attempts=sel['attempts'],
                backtracking_count=0,
                generation_time_seconds=sel['seconds'],
                generated_by=self.user,
                validation_passed=True,
                validation_report={},
                metadata={
                    'paper_type': PAPER_TYPE,
                    'generation_algorithm': ALGORITHM,
                    'grade': bp.grade,
                    'section_a_questions': sel['section_a_count'],
                    'section_a_marks': bp.section_a_marks,
                    'section_b_questions': sel['section_b_count'],
                    'section_b_marks': bp.section_b_marks,
                    'tasks': sel['tasks'],
                    'question_task_map': sel['question_task_map'],
                },
            )
            Question.objects.filter(id__in=sel['question_ids']).update(
                times_used=F('times_used') + 1, last_used=timezone.now())

        self.result = sel
        return gp


# ----------------------------------------------------------------------------------------------
# Registry: which CBE subjects have a dedicated generator (paper-by-paper roll-out)
# ----------------------------------------------------------------------------------------------

def resolve_cbe_generator(subject: Subject):
    """Return the generator class for a CBE subject, or None while it is not implemented yet."""
    import re
    name = (subject.name or '').upper()
    if 'MATH' in name:
        grade = re.search(r'(?:GRADE|GR\.?|G)\s*(\d{1,2})', name)
        if grade is None or int(grade.group(1)) == 10:
            return CBEMathematicsGenerator
    return None
