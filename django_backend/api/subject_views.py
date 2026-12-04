"""
Subject Management Views for Examination System
Equivalent to Node.js subjects routes
"""

import logging
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from django.db import transaction
from django.db.models import Prefetch
from django.core.exceptions import ValidationError

from .models import Subject, Paper, Section, Topic, Question, GeneratedPaper
from .serializers import (
    SubjectSerializer, SubjectCreateSerializer, PaperSerializer,
    SectionSerializer, TopicSerializer, CBE_DEFAULT_PAPER_NAME
)
from .utils import success_response, error_response

logger = logging.getLogger(__name__)


def _subject_queryset_for_user(request, visible_only=False):
    """Return the full hierarchy for staff and rollout-visible content for users."""
    is_staff_user = (
        not visible_only
        and getattr(request.user, 'role', 'user') in ('admin', 'editor')
    )
    topic_queryset = Topic.objects.all()
    paper_queryset = Paper.objects.all().prefetch_related(
        'sections',
        Prefetch('topics', queryset=topic_queryset),
    )
    queryset = Subject.objects.all()

    if not is_staff_user:
        topic_queryset = Topic.objects.filter(is_active=True, is_rollout_enabled=True)
        paper_queryset = Paper.objects.filter(
            is_active=True,
            is_rollout_enabled=True,
        ).prefetch_related(
            'sections',
            Prefetch('topics', queryset=topic_queryset),
        )
        queryset = queryset.filter(is_active=True, is_rollout_enabled=True)

    return queryset.prefetch_related(Prefetch('papers', queryset=paper_queryset))


def _is_staff_user(request):
    return getattr(request.user, 'role', 'user') in ('admin', 'editor')


@api_view(['PATCH'])
@permission_classes([IsAuthenticated])
def subject_rollout(request):
    """Update rollout visibility for a subject and its papers/topics."""
    if getattr(request.user, 'role', 'user') not in ('admin', 'editor'):
        return error_response('Only admin users can update rollout visibility',
                              status=status.HTTP_403_FORBIDDEN)

    subject_id = request.data.get('subject_id')
    if not subject_id:
        return error_response('subject_id is required', status=status.HTTP_400_BAD_REQUEST)

    try:
        with transaction.atomic():
            subject = Subject.objects.get(id=subject_id)
            subject_visible = bool(request.data.get('is_rollout_enabled', True))
            subject.is_rollout_enabled = subject_visible
            subject.save(update_fields=['is_rollout_enabled', 'updated_at'])

            for paper_state in request.data.get('papers', []):
                paper = Paper.objects.get(id=paper_state.get('id'), subject=subject)
                paper_visible = bool(paper_state.get('is_rollout_enabled', True))
                paper.is_rollout_enabled = paper_visible
                paper.save(update_fields=['is_rollout_enabled', 'updated_at'])

                if not paper_visible or not subject_visible:
                    paper.topics.update(is_rollout_enabled=False)
                else:
                    topic_states = paper_state.get('topics', [])
                    for topic_state in topic_states:
                        Topic.objects.filter(
                            id=topic_state.get('id'),
                            paper=paper,
                        ).update(
                            is_rollout_enabled=bool(
                                topic_state.get('is_rollout_enabled', True)
                            )
                        )
    except Subject.DoesNotExist:
        return error_response('Subject not found', status=status.HTTP_404_NOT_FOUND)
    except (Paper.DoesNotExist, Topic.DoesNotExist, ValidationError, TypeError, ValueError, AttributeError):
        return error_response('Invalid rollout hierarchy', status=status.HTTP_400_BAD_REQUEST)

    updated_subject = _subject_queryset_for_user(request).get(id=subject.id)
    return success_response(
        'Rollout visibility updated successfully',
        SubjectSerializer(updated_subject).data,
    )



# ==================== 8-4-4 -> CBE CONVERSION ====================

def _norm(name):
    return (name or '').strip().lower()


def _cbe_conversion_summary(subject):
    """Describe what converting this subject to CBE would do (no changes made)."""
    papers = list(subject.papers.all())
    topic_names, section_names = set(), set()
    topic_total = section_total = 0
    for paper in papers:
        for t in paper.topics.all():
            topic_total += 1
            topic_names.add(_norm(t.name))
        for sec in paper.sections.all():
            section_total += 1
            section_names.add(_norm(sec.name))
    return {
        'subject_id': str(subject.id),
        'subject_name': subject.name,
        'curriculum': subject.curriculum,
        'papers': len(papers),
        'paper_names': [p.name for p in papers],
        'topics_before': topic_total,
        'topics_after': len(topic_names),
        'sections_before': section_total,
        'sections_after': len(section_names),
        'questions': Question.objects.filter(subject=subject).count(),
        'generated_papers': GeneratedPaper.objects.filter(paper__subject=subject).count(),
    }


def convert_subject_to_cbe_service(subject, user=None):
    """Irreversibly convert an 8-4-4 subject to CBE (must run inside a transaction).

    All papers are merged into one container paper so that nothing is lost:
      * topics/sections with the same name (case-insensitive) are merged, the rest are moved
      * every question is re-pointed to the container paper and merged topic/section
      * generated-paper history is re-pointed to the container paper
    Only papers that are verifiably empty afterwards are removed.
    """
    papers = list(subject.papers.order_by('created_at', 'name'))
    if not papers:
        container = Paper.objects.create(
            subject=subject, name=CBE_DEFAULT_PAPER_NAME, created_by=user
        )
        papers = [container]
    container, others = papers[0], papers[1:]

    topic_by_key = {_norm(t.name): t for t in container.topics.all()}
    section_by_key = {_norm(x.name): x for x in container.sections.all()}
    next_order = max([x.order for x in section_by_key.values()] or [-1]) + 1

    for paper in others:
        for topic in list(paper.topics.all()):
            target = topic_by_key.get(_norm(topic.name))
            if target is None:
                topic.paper = container
                topic.save(update_fields=['paper', 'updated_at'])
                topic_by_key[_norm(topic.name)] = topic
            else:
                Question.objects.filter(topic=topic).update(topic=target, paper=container)
                if topic.is_active and not target.is_active:
                    target.is_active = True
                    target.save(update_fields=['is_active', 'updated_at'])
        for section in list(paper.sections.all()):
            target = section_by_key.get(_norm(section.name))
            if target is None:
                section.paper = container
                section.order = next_order
                next_order += 1
                section.save(update_fields=['paper', 'order', 'updated_at'])
                section_by_key[_norm(section.name)] = section
            else:
                Question.objects.filter(section=section).update(section=target)
        Question.objects.filter(paper=paper).update(paper=container)
        GeneratedPaper.objects.filter(paper=paper).update(paper=container)

    # Remove the merged papers, but only once they are proven to hold nothing of value.
    for paper in others:
        if (Question.objects.filter(paper=paper).exists()
                or GeneratedPaper.objects.filter(paper=paper).exists()
                or Question.objects.filter(topic__paper=paper).exists()):
            raise ValidationError(f'Paper "{paper.name}" still has data after merging; conversion aborted.')
    container.is_active = any(p.is_active for p in papers)
    container.is_rollout_enabled = any(p.is_rollout_enabled for p in papers)
    for paper in others:
        paper.delete()
    container.name = CBE_DEFAULT_PAPER_NAME
    container.save()

    subject.curriculum = Subject.CURRICULUM_CBE
    subject.save(update_fields=['curriculum', 'updated_at'])
    return subject


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def subject_convert_to_cbe(request, subject_id):
    """
    GET  /api/subjects/<id>/convert-to-cbe  - preview what the conversion will do
    POST /api/subjects/<id>/convert-to-cbe  - perform it (body: {"confirm": true}); NOT reversible
    """
    if not _is_staff_user(request):
        return error_response('Only admin or editor users can convert a subject to CBE',
                              status=status.HTTP_403_FORBIDDEN)
    try:
        with transaction.atomic():
            subject = Subject.objects.select_for_update().get(id=subject_id)
            if subject.curriculum == Subject.CURRICULUM_CBE:
                return error_response('This subject is already CBE',
                                      status=status.HTTP_400_BAD_REQUEST)

            summary = _cbe_conversion_summary(subject)
            if request.method == 'GET':
                return success_response('Conversion preview', summary)

            if request.data.get('confirm') is not True:
                return error_response('Confirmation required: send {"confirm": true}',
                                      status=status.HTTP_400_BAD_REQUEST)

            logger.warning(f"[SUBJECT] Converting '{subject.name}' to CBE by {request.user.phone_number}: {summary}")
            convert_subject_to_cbe_service(subject, user=request.user)
    except Subject.DoesNotExist:
        return error_response('Subject not found', status=status.HTTP_404_NOT_FOUND)
    except ValidationError as exc:
        return error_response(str(exc.messages[0] if hasattr(exc, 'messages') else exc),
                              status=status.HTTP_409_CONFLICT)

    converted = _subject_queryset_for_user(request).get(id=subject_id)
    return success_response('Subject converted to CBE', {
        'subject': SubjectSerializer(converted).data,
        'summary': summary,
    })


# ==================== COMBINED VIEWS FOR REST API ====================

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def subjects_list_create(request):
    """
    List all subjects (GET) or create new subject (POST)
    GET /api/subjects
    POST /api/subjects
    """
    if request.method == 'GET':
        # List subjects
        active = request.query_params.get('active')
        visible_only = request.query_params.get('visible_only', '').lower() == 'true'
        logger.info(f"[SUBJECT] Fetching all subjects, active filter: {active}")
        
        queryset = _subject_queryset_for_user(request, visible_only=visible_only)
        if active is not None:
            queryset = queryset.filter(is_active=(active.lower() == 'true'))
        
        subjects = queryset.order_by('name')
        
        logger.info(f"[SUBJECT] Found {subjects.count()} subjects")
        serializer = SubjectSerializer(subjects, many=True)
        
        return success_response(
            'Subjects retrieved successfully',
            serializer.data
        )
    
    elif request.method == 'POST':
        # Create subject
        logger.info(f"[SUBJECT] Creating subject by user {request.user.phone_number}")
        
        serializer = SubjectCreateSerializer(
            data=request.data,
            context={'request': request}
        )
        
        if not serializer.is_valid():
            return error_response('Validation error', serializer.errors, status.HTTP_400_BAD_REQUEST)
        
        name = serializer.validated_data['name']
        if Subject.objects.filter(name=name).exists():
            return error_response(
                'Subject already exists',
                status=status.HTTP_400_BAD_REQUEST
            )
        
        with transaction.atomic():
            subject = serializer.save()
        
        complete_subject = _subject_queryset_for_user(request).get(id=subject.id)
        
        logger.info(f"[SUBJECT] Subject created successfully: {subject.name}")
        
        return success_response(
            'Subject created successfully',
            SubjectSerializer(complete_subject).data,
            status=status.HTTP_201_CREATED
        )


@api_view(['GET', 'PUT', 'PATCH', 'DELETE'])
@permission_classes([IsAuthenticated])
def subject_detail(request, subject_id):
    """
    Get, update, or delete a specific subject
    GET /api/subjects/<id>
    PUT /api/subjects/<id> - Full replacement
    PATCH /api/subjects/<id> - Partial update
    DELETE /api/subjects/<id>
    """
    try:
        subject = _subject_queryset_for_user(request).get(id=subject_id)
    except Subject.DoesNotExist:
        return error_response(
            'Subject not found',
            status=status.HTTP_404_NOT_FOUND
        )
    
    if request.method == 'GET':
        serializer = SubjectSerializer(subject)
        return success_response(
            'Subject retrieved successfully',
            serializer.data
        )
    
    elif request.method in ['PUT', 'PATCH']:
        serializer = SubjectCreateSerializer(
            subject,
            data=request.data,
            partial=True,
            context={'request': request}
        )
        
        if not serializer.is_valid():
            return error_response('Validation error', serializer.errors, status.HTTP_400_BAD_REQUEST)
        
        with transaction.atomic():
            serializer.save()
        
        # Fetch updated subject with all relations
        updated_subject = Subject.objects.prefetch_related(
            'papers__sections',
            'papers__topics'
        ).get(id=subject.id)
        
        return success_response(
            'Subject updated successfully',
            SubjectSerializer(updated_subject).data
        )
    
    elif request.method == 'DELETE':
        # Hard delete - actually remove from database
        subject.delete()
        
        return success_response('Subject deleted successfully')


# ==================== INDIVIDUAL VIEW FUNCTIONS (kept for reference) ====================

@api_view(['POST'])
@permission_classes([IsAuthenticated])
@transaction.atomic
def create_subject(request):
    """
    Create new subject with papers, sections, and topics
    POST /api/subjects
    """
    logger.info(f"[SUBJECT] Creating subject by user {request.user.phone_number}")
    
    serializer = SubjectCreateSerializer(
        data=request.data,
        context={'request': request}
    )
    
    if not serializer.is_valid():
        return error_response('Validation error', serializer.errors, status.HTTP_400_BAD_REQUEST)
    
    # Check if subject already exists
    name = serializer.validated_data['name']
    if Subject.objects.filter(name=name).exists():
        return error_response(
            'Subject already exists',
            status=status.HTTP_400_BAD_REQUEST
        )
    
    # Create subject
    subject = serializer.save()
    
    # Fetch complete subject with relations
    complete_subject = Subject.objects.prefetch_related(
        'papers__sections',
        'papers__topics'
    ).get(id=subject.id)
    
    logger.info(f"[SUBJECT] Subject created successfully: {subject.name}")
    
    return success_response(
        'Subject created successfully',
        SubjectSerializer(complete_subject).data,
        status=status.HTTP_201_CREATED
    )


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_subjects(request):
    """
    Get all subjects with papers
    GET /api/subjects
    """
    active = request.query_params.get('active')
    
    logger.info(f"[SUBJECT] Fetching all subjects, active filter: {active}")
    
    # Build query
    queryset = Subject.objects.all()
    if active is not None:
        queryset = queryset.filter(is_active=(active.lower() == 'true'))
    
    # Prefetch related data
    subjects = queryset.prefetch_related(
        'papers__sections',
        'papers__topics'
    ).order_by('name')
    
    # Filter papers by active status if specified
    if active is not None:
        for subject in subjects:
            subject.papers.set(
                subject.papers.filter(is_active=(active.lower() == 'true'))
            )
    
    logger.info(f"[SUBJECT] Found {subjects.count()} subjects")
    
    serializer = SubjectSerializer(subjects, many=True)
    
    return success_response(
        'Subjects retrieved successfully',
        serializer.data
    )


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_subject(request, subject_id):
    """
    Get single subject with all details
    GET /api/subjects/:id
    """
    try:
        subject = Subject.objects.prefetch_related(
            'papers__sections',
            'papers__topics'
        ).get(id=subject_id)
    except Subject.DoesNotExist:
        return error_response(
            'Subject not found',
            status=status.HTTP_404_NOT_FOUND
        )
    
    serializer = SubjectSerializer(subject)
    
    return success_response(
        'Subject retrieved successfully',
        serializer.data
    )


@api_view(['PUT'])
@permission_classes([IsAuthenticated])
def update_subject(request, subject_id):
    """
    Update subject
    PUT /api/subjects/:id
    """
    try:
        subject = Subject.objects.get(id=subject_id)
    except Subject.DoesNotExist:
        return error_response(
            'Subject not found',
            status=status.HTTP_404_NOT_FOUND
        )
    
    # Update fields
    name = request.data.get('name')
    description = request.data.get('description')
    is_active = request.data.get('isActive')
    
    if name:
        subject.name = name
    if description is not None:
        subject.description = description
    if is_active is not None:
        subject.is_active = is_active
    
    subject.save()
    
    serializer = SubjectSerializer(subject)
    
    return success_response(
        'Subject updated successfully',
        serializer.data
    )


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_subject(request, subject_id):
    """
    Delete subject (soft delete - set isActive to false)
    DELETE /api/subjects/:id
    """
    try:
        subject = Subject.objects.get(id=subject_id)
    except Subject.DoesNotExist:
        return error_response(
            'Subject not found',
            status=status.HTTP_404_NOT_FOUND
        )
    
    # Soft delete
    subject.is_active = False
    subject.save()
    
    return success_response('Subject deleted successfully')


# ==================== PAPER ROUTES ====================

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def add_paper(request, subject_id):
    """
    Add paper to subject
    POST /api/subjects/:id/papers
    Expected payload:
    {
        "name": "Paper 1",
        "description": "Paper description",
        "duration_hours": 2,
        "duration_minutes": 30,
        "total_marks": 80,
        "time_allocation": 150
    }
    """
    try:
        subject = Subject.objects.get(id=subject_id)
    except Subject.DoesNotExist:
        return error_response(
            'Subject not found',
            status=status.HTTP_404_NOT_FOUND
        )
    
    name = request.data.get('name')
    description = request.data.get('description', '')
    duration_hours = request.data.get('duration_hours', 2)
    duration_minutes = request.data.get('duration_minutes', 0)
    total_marks = request.data.get('total_marks', 80)
    time_allocation = request.data.get('time_allocation', 120)
    
    if not name:
        return error_response(
            'Paper name is required',
            status=status.HTTP_400_BAD_REQUEST
        )
    
    # Create paper
    paper = Paper.objects.create(
        name=name,
        description=description,
        subject=subject,
        created_by=request.user,
        duration_hours=duration_hours,
        duration_minutes=duration_minutes,
        total_marks=total_marks,
        time_allocation=time_allocation
    )
    
    serializer = PaperSerializer(paper)
    
    return success_response(
        'Paper added successfully',
        serializer.data,
        status=status.HTTP_201_CREATED
    )


@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
def get_paper(request, subject_id, paper_id):
    """
    Get, update, or delete a single paper with sections and topics
    GET /api/subjects/:subjectId/papers/:paperId
    PUT /api/subjects/:subjectId/papers/:paperId
    DELETE /api/subjects/:subjectId/papers/:paperId
    """
    try:
        paper = Paper.objects.prefetch_related(
            'sections',
            'topics'
        ).get(id=paper_id, subject_id=subject_id)
    except Paper.DoesNotExist:
        return error_response(
            'Paper not found',
            status=status.HTTP_404_NOT_FOUND
        )
    
    if request.method == 'GET':
        if not _is_staff_user(request) and (
            not paper.subject.is_rollout_enabled or not paper.is_rollout_enabled
        ):
            return error_response('Paper not found', status=status.HTTP_404_NOT_FOUND)
        serializer = PaperSerializer(paper)
        return success_response(
            'Paper retrieved successfully',
            serializer.data
        )
    
    elif request.method == 'PUT':
        # Update paper fields (name, description, duration, marks, time)
        serializer = PaperSerializer(
            paper,
            data=request.data,
            partial=True
        )
        
        if not serializer.is_valid():
            return error_response(
                'Validation error',
                serializer.errors,
                status=status.HTTP_400_BAD_REQUEST
            )
        
        serializer.save()
        
        return success_response(
            'Paper updated successfully',
            serializer.data
        )
    
    elif request.method == 'DELETE':
        # Hard delete - actually remove from database
        paper.delete()
        
        return success_response('Paper deleted successfully')


# ==================== SECTION ROUTES ====================

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def add_section(request, subject_id, paper_id):
    """
    Add section to paper
    POST /api/subjects/:subjectId/papers/:paperId/sections
    """
    try:
        paper = Paper.objects.get(id=paper_id, subject_id=subject_id)
    except Paper.DoesNotExist:
        return error_response(
            'Paper not found',
            status=status.HTTP_404_NOT_FOUND
        )
    
    name = request.data.get('name')
    description = request.data.get('description', '')
    
    if not name:
        return error_response(
            'Section name is required',
            status=status.HTTP_400_BAD_REQUEST
        )
    
    # Get next order number
    order = Section.objects.filter(paper=paper).count()
    
    # Create section
    section = Section.objects.create(
        name=name,
        description=description,
        paper=paper,
        order=order,
        created_by=request.user
    )
    
    serializer = SectionSerializer(section)
    
    return success_response(
        'Section added successfully',
        serializer.data,
        status=status.HTTP_201_CREATED
    )


# ==================== TOPIC ROUTES ====================

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def add_topic(request, subject_id, paper_id):
    """
    Add topic to paper
    POST /api/subjects/:subjectId/papers/:paperId/topics
    """
    try:
        paper = Paper.objects.get(id=paper_id, subject_id=subject_id)
    except Paper.DoesNotExist:
        return error_response(
            'Paper not found',
            status=status.HTTP_404_NOT_FOUND
        )
    
    name = request.data.get('name')
    description = request.data.get('description', '')
    section_id = request.data.get('sectionId')
    
    if not name:
        return error_response(
            'Topic name is required',
            status=status.HTTP_400_BAD_REQUEST
        )
    
    # Verify section if provided
    section = None
    if section_id:
        try:
            section = Section.objects.get(id=section_id, paper=paper)
        except Section.DoesNotExist:
            return error_response(
                'Invalid section',
                status=status.HTTP_400_BAD_REQUEST
            )
    
    # Create topic
    topic = Topic.objects.create(
        name=name,
        description=description,
        paper=paper,
        created_by=request.user
    )
    
    serializer = TopicSerializer(topic)
    
    return success_response(
        'Topic added successfully',
        serializer.data,
        status=status.HTTP_201_CREATED
    )


@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
def topic_detail(request, topic_id):
    """
    Get, update, or delete a specific topic
    GET /api/subjects/topics/<topic_id>
    PUT /api/subjects/topics/<topic_id>
    DELETE /api/subjects/topics/<topic_id>
    """
    try:
        topic = Topic.objects.get(id=topic_id)
    except Topic.DoesNotExist:
        return error_response(
            'Topic not found',
            status=status.HTTP_404_NOT_FOUND
        )
    
    if request.method == 'GET':
        serializer = TopicSerializer(topic)
        return success_response(
            'Topic retrieved successfully',
            serializer.data
        )
    
    elif request.method == 'PUT':
        serializer = TopicSerializer(
            topic,
            data=request.data,
            partial=True
        )
        
        if not serializer.is_valid():
            return error_response(
                'Validation error',
                serializer.errors,
                status=status.HTTP_400_BAD_REQUEST
            )
        
        serializer.save()
        
        return success_response(
            'Topic updated successfully',
            serializer.data
        )
    
    elif request.method == 'DELETE':
        # Hard delete - actually remove from database
        topic.delete()
        
        return success_response('Topic deleted successfully')


@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
def section_detail(request, section_id):
    """
    Get, update, or delete a specific section
    GET /api/subjects/sections/<section_id>
    PUT /api/subjects/sections/<section_id>
    DELETE /api/subjects/sections/<section_id>
    """
    try:
        section = Section.objects.get(id=section_id)
    except Section.DoesNotExist:
        return error_response(
            'Section not found',
            status=status.HTTP_404_NOT_FOUND
        )
    
    if request.method == 'GET':
        serializer = SectionSerializer(section)
        return success_response(
            'Section retrieved successfully',
            serializer.data
        )
    
    elif request.method == 'PUT':
        serializer = SectionSerializer(
            section,
            data=request.data,
            partial=True
        )
        
        if not serializer.is_valid():
            return error_response(
                'Validation error',
                serializer.errors,
                status=status.HTTP_400_BAD_REQUEST
            )
        
        serializer.save()
        
        return success_response(
            'Section updated successfully',
            serializer.data
        )
    
    elif request.method == 'DELETE':
        # Hard delete - actually remove from database
        section.delete()
        
        return success_response('Section deleted successfully')


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_topics(request, subject_id, paper_id):
    """
    Get topics filtered by paper (and optionally by section)
    GET /api/subjects/:subjectId/papers/:paperId/topics
    """
    section_id = request.query_params.get('sectionId')
    if not _is_staff_user(request):
        if not Subject.objects.filter(
            id=subject_id,
            is_active=True,
            is_rollout_enabled=True,
        ).exists() or not Paper.objects.filter(
            id=paper_id,
            subject_id=subject_id,
            is_active=True,
            is_rollout_enabled=True,
        ).exists():
            return error_response('Paper not found', status=status.HTTP_404_NOT_FOUND)
    
    # Build query
    query = {
        'paper_id': paper_id,
        'is_active': True
    }
    if not _is_staff_user(request):
        query['is_rollout_enabled'] = True
    
    if section_id:
        query['section_id'] = section_id
    
    # Get topics
    topics = Topic.objects.filter(**query).order_by('name')
    
    serializer = TopicSerializer(topics, many=True)
    
    return success_response(
        'Topics retrieved successfully',
        serializer.data
    )
