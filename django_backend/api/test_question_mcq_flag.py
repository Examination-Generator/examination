from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from api.models import User, Subject, Paper, Topic, Question


class QuestionMcqFlagTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            phone_number='254700000011', password='x', full_name='Editor', role='admin')
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.subject = Subject.objects.create(name='Geo', created_by=self.user)
        self.paper = Paper.objects.create(subject=self.subject, name='Paper 1', created_by=self.user)
        self.topic = Topic.objects.create(paper=self.paper, name='Maps')

    def _payload(self, **extra):
        data = {
            'subject': str(self.subject.id), 'paper': str(self.paper.id), 'topic': str(self.topic.id),
            'question_text': 'Pick one', 'answer_text': 'B', 'marks': 1, 'question_type': 'multiple_choice',
        }
        data.update(extra)
        return data

    def test_create_read_update_and_filter(self):
        # create an MCQ and a normal question
        r = self.client.post(reverse('questions-list-create'), self._payload(is_mcq=True), format='json')
        self.assertIn(r.status_code, (200, 201), r.content)
        self.client.post(reverse('questions-list-create'), self._payload(question_text='Plain'), format='json')

        mcq = Question.objects.get(question_text='Pick one')
        plain = Question.objects.get(question_text='Plain')
        self.assertTrue(mcq.is_mcq)
        self.assertFalse(plain.is_mcq)

        # flags are returned when reading a question (needed so the edit form can load them)
        detail = self.client.get(reverse('question-detail', args=[mcq.id])).json()['data']
        self.assertTrue(detail['is_mcq'])
        self.assertIn('is_map', detail)

        # server-side filter
        res = self.client.get(reverse('questions-paginated'), {'type': 'mcq'}).json()
        texts = [q['question_text'] for q in res['data']['questions']]
        self.assertEqual(texts, ['Pick one'])

        # editing keeps the flag when the form sends it back, and can clear it
        body = self._payload(is_mcq=True, marks=2)
        self.assertEqual(self.client.put(reverse('question-detail', args=[mcq.id]), body, format='json').status_code, 200)
        mcq.refresh_from_db(); self.assertTrue(mcq.is_mcq); self.assertEqual(mcq.marks, 2)
        body['is_mcq'] = False
        self.client.put(reverse('question-detail', args=[mcq.id]), body, format='json')
        mcq.refresh_from_db(); self.assertFalse(mcq.is_mcq)
