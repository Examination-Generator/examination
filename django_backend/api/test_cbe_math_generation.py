import random
from collections import Counter

from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from api.models import User, Subject, Paper, Topic, Question, GeneratedPaper
from api.cbe_math_generator import G10_BLUEPRINT as BP


def make_pool(user, subject, paper, name, n_mcq=14, seed=0):
    rng = random.Random(seed)
    topic = Topic.objects.create(paper=paper, name=name)
    for i in range(n_mcq):
        Question.objects.create(subject=subject, paper=paper, topic=topic, is_mcq=True, marks=1,
                                question_text=f'{name} MCQ {i}', answer_text='A', created_by=user)
    for i in range(24):
        Question.objects.create(subject=subject, paper=paper, topic=topic, marks=rng.choice([3, 3, 4, 4, 5, 5, 6, 7, 8]),
                                question_text=f'{name} B {i}', answer_text='x', created_by=user)
    return topic


class CBEMathGenerationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(phone_number='254700000021', password='x', full_name='E', role='admin')
        self.client = APIClient(); self.client.force_authenticate(self.user)
        self.subject = Subject.objects.create(name='Core Mathematics', curriculum='CBE', created_by=self.user)
        self.paper = Paper.objects.create(subject=self.subject, name='CBE Topics', created_by=self.user)
        names = ['Numbers', 'Algebra', 'Geometry', 'Measurements', 'Statistics', 'Sets']
        self.topics = [make_pool(self.user, self.subject, self.paper, n, seed=i) for i, n in enumerate(names)]

    def post(self, name, topics):
        return self.client.post(reverse(name), {'paper_id': str(self.paper.id), 'topic_ids': [str(t.id) for t in topics]}, format='json')

    def check_paper(self, gp):
        qs = {str(q.id): q for q in Question.objects.filter(id__in=gp.question_ids)}
        ordered = [qs[i] for i in gp.question_ids]
        self.assertEqual(len(ordered), 35)
        a, b = ordered[:20], ordered[20:]
        self.assertTrue(all(q.is_mcq for q in a)); self.assertFalse(any(q.is_mcq for q in b))
        self.assertEqual(sum(q.marks for q in b), 60)
        self.assertTrue(all(q.marks >= 3 for q in b))
        self.assertTrue(any(q.marks >= BP.high_mark_threshold for q in b))
        self.assertGreaterEqual(len({q.marks for q in b}), BP.min_distinct_b_marks)
        tasks = gp.metadata['tasks']
        self.assertEqual([t['max_score'] for t in tasks], [10, 15, 29, 21])
        self.assertEqual(sum(t['section_a_share'] for t in tasks), 15)
        topics_used = []
        for t in tasks:
            tq = [qs[i] for i in t['question_ids']]
            n_a = sum(1 for q in tq if q.is_mcq)
            self.assertGreaterEqual(n_a, 4)
            self.assertTrue(6 <= len(tq) <= 12, len(tq))
            self.assertEqual(len({q.topic_id for q in tq}), 1)                 # one topic per task
            self.assertEqual(str(tq[0].topic_id), t['topic_id'])
            self.assertEqual(sum(q.marks for q in tq if not q.is_mcq) + t['section_a_share'], t['max_score'])
            topics_used.append(t['topic_id'])
        self.assertEqual(len(set(topics_used)), 4)
        return tuple(topics_used), set(gp.question_ids)

    def test_generation_rules_and_variety(self):
        topic_sets, task_assign, pools = Counter(), Counter(), []
        for _ in range(25):
            r = self.post('generate-cbe-paper', self.topics)
            self.assertEqual(r.status_code, 201, r.content)
            gp = GeneratedPaper.objects.get(id=r.json()['generated_paper']['id'])
            used, qids = self.check_paper(gp)
            topic_sets[frozenset(used)] += 1; task_assign[used] += 1; pools.append(qids)
        # all 6 topics get used over time, and the 4-topic sets / task assignments are not fixed
        all_used = {t for s in topic_sets for t in s}
        self.assertEqual(len(all_used), 6)
        self.assertGreater(len(topic_sets), 3)
        self.assertGreater(len(task_assign), 6)
        # consecutive papers never reuse the exact same topic set
        # (questions differ too)
        self.assertGreater(len({frozenset(p) for p in pools}), 20)
        # usage was recorded
        self.assertTrue(Question.objects.filter(times_used__gt=0).exists())

    def test_exactly_four_topics_still_works(self):
        r = self.post('generate-cbe-paper', self.topics[:4])
        self.assertEqual(r.status_code, 201, r.content)
        self.check_paper(GeneratedPaper.objects.get(id=r.json()['generated_paper']['id']))

    def test_guidance_when_fewer_than_four(self):
        r = self.post('validate-cbe-paper-pool', self.topics[:3]).json()
        self.assertFalse(r['can_generate']); self.assertEqual(r['min_topics_required'], 4)
        self.assertTrue(any('at least 4' in i for i in r['issues']))
        self.assertEqual(self.post('generate-cbe-paper', self.topics[:3]).status_code, 400)
        ok = self.post('validate-cbe-paper-pool', self.topics).json()
        self.assertTrue(ok['can_generate']); self.assertEqual(ok['eligible_topic_count'], 6)

    def test_thin_topic_is_reported_and_skipped(self):
        thin = Topic.objects.create(paper=self.paper, name='Thin')
        for i in range(2):
            Question.objects.create(subject=self.subject, paper=self.paper, topic=thin, is_mcq=True, marks=1,
                                    question_text='m', answer_text='A', created_by=self.user)
        r = self.post('validate-cbe-paper-pool', self.topics[:3] + [thin]).json()
        self.assertFalse(r['can_generate'])
        self.assertTrue(any(t['name'] == 'Thin' and not t['eligible'] for t in r['topics']))
        # with a thin topic among enough good ones, generation just ignores it
        r = self.post('generate-cbe-paper', self.topics + [thin])
        self.assertEqual(r.status_code, 201)
        self.assertNotIn(str(thin.id), [t['topic_id'] for t in GeneratedPaper.objects.get(id=r.json()['generated_paper']['id']).metadata['tasks']])

    def test_no_six_mark_questions_is_a_clear_failure(self):
        Question.objects.filter(marks__gte=6).update(marks=4)
        r = self.post('generate-cbe-paper', self.topics)
        self.assertEqual(r.status_code, 400)
        self.assertIn('6+', r.json()['message'])

    def test_844_subject_rejected(self):
        s = Subject.objects.create(name='Mathematics', created_by=self.user)
        p = Paper.objects.create(subject=s, name='Paper 1', created_by=self.user)
        t = Topic.objects.create(paper=p, name='x')
        r = self.client.post(reverse('generate-cbe-paper'), {'paper_id': str(p.id), 'topic_ids': [str(t.id)]}, format='json')
        self.assertEqual(r.status_code, 400)

    def test_cover_and_preview(self):
        r = self.post('generate-cbe-paper', self.topics)
        gid = r.json()['generated_paper']['id']
        cover = self.client.get(reverse('coverpage-data', args=[gid]), {'output': 'html'}).content.decode()
        for needle in ["For Teacher's Use Only", 'Max.', 'Task 1 -', 'Task 4 -', 'Total', '75', 'Assessment No.',
                       'circle the correct response', 'Instructions']:
            self.assertIn(needle, cover)
        gp = GeneratedPaper.objects.get(id=gid)
        # grid question numbers match the paper order
        first = gp.metadata['tasks'][0]
        nums = [i + 1 for i, q in enumerate(gp.question_ids) if q in first['question_ids']]
        self.assertIn('Qns ' + ', '.join(map(str, nums)), cover)
        html = self.client.get(reverse('preview-full-exam', args=[gid]), {'output': 'html'}).content.decode()
        self.assertIn('Section A (15 marks)', html); self.assertIn('Section B (60 marks)', html)
        self.assertIn('Additional space for answers', html)
        self.assertEqual(html.count('class="question mcq"'), 20)
        self.assertEqual(html.count('class="question structured"'), 15)


class CBEMathMarkingSchemeTests(CBEMathGenerationTests):
    """Reuses the fixtures above (the inherited tests are cheap and run again here)."""

    def test_marking_scheme_two_column_first_page(self):
        # give every MCQ a known answer
        for i, q in enumerate(Question.objects.filter(is_mcq=True)):
            q.answer_text = 'ABCD'[i % 4]; q.save()
        gid = self.post('generate-cbe-paper', self.topics).json()['generated_paper']['id']
        html = self.client.get(reverse('preview-full-exam', args=[gid]), {'view': 'marking_scheme', 'output': 'html'}).content.decode()
        for needle in ['MARKING SCHEME', 'Section A (15 marks)', 'Section B (60 marks)', 'section-b-start',
                       '<th>Question</th><th>Answer</th>']:
            self.assertIn(needle, html)
        self.assertEqual(html.count('class="qn"'), 20)          # 20 key rows, numbers 1-20
        self.assertEqual(html.count('class="b-item"'), 15)      # 15 Section B answers
        self.assertIn('<td class="qn">1</td><td class="ans">', html)
        self.assertIn('<td class="qn">20</td>', html)
        self.assertNotIn('<td class="qn">21</td>', html)

    def test_answer_letter_parsing(self):
        from api.cbe_math_marking_scheme import mcq_answer_letter as L
        self.assertEqual(L({'answer': 'D'}), 'D')
        self.assertEqual(L({'answer': 'b. 12 cm'}), 'B')
        self.assertEqual(L({'answer': 'x', 'correct_answer': '(c)'}), 'C')
        self.assertEqual(L({'answer': '12', 'options': {'A': '10', 'B': '12'}}), 'B')
        self.assertEqual(L({'answer': ''}), '-')
