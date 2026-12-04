from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient
from api.models import *

class SubjectToCbeConversionTests(TestCase):
    def setUp(self):
        self.u = User.objects.create_user(phone_number='254700000001', password='x', full_name='A', role='admin') if hasattr(User.objects,'create_user') else None
        self.c = APIClient(); self.c.force_authenticate(self.u)

    def test_convert(self):
        s = Subject.objects.create(name='Bio', created_by=self.u)
        p1 = Paper.objects.create(subject=s, name='Paper 1', created_by=self.u)
        p2 = Paper.objects.create(subject=s, name='Paper 2', created_by=self.u)
        t1 = Topic.objects.create(paper=p1, name='Cells'); t2 = Topic.objects.create(paper=p2, name='cells'); t3 = Topic.objects.create(paper=p2, name='Genetics')
        s1 = Section.objects.create(paper=p1, name='A'); s2 = Section.objects.create(paper=p2, name='B')
        def q(p,t,sec=None):
            return Question.objects.create(subject=s, paper=p, topic=t, section=sec, question_text='q', marks=1, created_by=self.u)
        q1=q(p1,t1,s1); q2=q(p2,t2,s2); q3=q(p2,t3)
        gp = GeneratedPaper.objects.create(paper=p2, unique_code='X1', generated_by=self.u, question_ids=[str(q2.id)], selected_topics=[], total_marks=1, total_questions=1, mark_distribution={}, topic_distribution={}, question_type_distribution={}) if True else None
        url=reverse('subject-convert-to-cbe', args=[s.id]); detail=reverse('subject-detail', args=[s.id])
        r=self.c.get(url); 
        self.assertEqual(self.c.post(url,{}).status_code,400)
        # plain PATCH can't convert
        self.assertEqual(self.c.patch(detail,{'curriculum':'CBE'},format='json').status_code,400)
        r=self.c.post(url,{'confirm':True},format='json'); 
        self.assertEqual(r.status_code,200)
        s.refresh_from_db(); self.assertEqual(s.curriculum,'CBE')
        self.assertEqual(s.papers.count(),1)
        cp=s.papers.get(); self.assertEqual(cp.name,'CBE Topics')
        self.assertEqual(sorted(t.name for t in cp.topics.all()),['Cells','Genetics'])
        self.assertEqual(sorted(x.name for x in cp.sections.all()),['A','B'])
        self.assertEqual(Question.objects.filter(subject=s,paper=cp).count(),3)
        for qq in (q1,q2,q3):
            qq.refresh_from_db(); self.assertEqual(qq.topic.paper_id, cp.id)
        q2.refresh_from_db(); self.assertEqual(q2.topic.name,'Cells'); self.assertEqual(q2.section.paper_id,cp.id)
        gp.refresh_from_db(); self.assertEqual(gp.paper_id,cp.id)
        # already CBE / no reverse
        self.assertEqual(self.c.post(url,{'confirm':True},format='json').status_code,400)
        self.assertEqual(self.c.patch(detail,{'curriculum':'844'},format='json').status_code,400)
        # CBE patch w/ legacy papers payload collapses
        r=self.c.patch(detail,{'curriculum':'CBE','papers':[{'name':'X','topics':['Cells','Genetics','New'],'sections':['A','B']}]},format='json')
        self.assertEqual(r.status_code,200); self.assertEqual(s.papers.count(),1)
        self.assertEqual(s.papers.get().topics.count(),3)
        self.assertEqual(Question.objects.filter(subject=s).count(),3)
        # non-staff blocked
        u2=User.objects.create_user(phone_number='254700000002', password='x', full_name='B', role='user')
        c2=APIClient(); c2.force_authenticate(u2)
        s2=Subject.objects.create(name='Chem', created_by=self.u)
        self.assertEqual(c2.post(reverse('subject-convert-to-cbe', args=[s2.id]),{'confirm':True},format='json').status_code,403)
