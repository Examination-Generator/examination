"""
Paper-by-paper generation for CBE subjects.

POST /api/papers/cbe/validate  - can a paper be built from these topics? (+ guidance for the user)
POST /api/papers/cbe/generate  - build and save the paper

Body: { "paper_id": "<the subject's container paper id>", "topic_ids": ["..."] }

The generator is looked up from the subject (see cbe_math_generator.resolve_cbe_generator), so adding
another CBE subject means adding a generator and registering it - nothing else changes.
"""
import logging

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .cbe_math_generator import CBEGenerationError, resolve_cbe_generator
from .models import Paper, Subject

logger = logging.getLogger(__name__)


def _load_generator(request):
    """Return (generator, error_response)."""
    paper_id = request.data.get('paper_id')
    topic_ids = request.data.get('topic_ids') or request.data.get('selected_topics') or []
    if not paper_id or not topic_ids:
        return None, Response({'success': False, 'message': 'Missing paper_id or topic_ids'},
                              status=status.HTTP_400_BAD_REQUEST)
    try:
        paper = Paper.objects.select_related('subject').get(id=paper_id, is_active=True)
    except (Paper.DoesNotExist, ValueError):
        return None, Response({'success': False, 'message': 'Paper not found'},
                              status=status.HTTP_404_NOT_FOUND)
    if paper.subject.curriculum != Subject.CURRICULUM_CBE:
        return None, Response({'success': False, 'message': 'This endpoint is only for CBE subjects'},
                              status=status.HTTP_400_BAD_REQUEST)
    generator_class = resolve_cbe_generator(paper.subject)
    if generator_class is None:
        return None, Response({
            'success': False,
            'message': f'Paper generation for the CBE subject "{paper.subject.name}" is not available yet.'
        }, status=status.HTTP_400_BAD_REQUEST)
    generator = generator_class(
        paper_id=str(paper.id), selected_topic_ids=[str(t) for t in topic_ids], user=request.user)
    generator.load_data()
    return generator, None


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def validate_cbe_paper_pool(request):
    try:
        generator, error = _load_generator(request)
        if error:
            return error
        return Response(generator.check_pool())
    except CBEGenerationError as exc:
        return Response({'can_generate': False, 'issues': exc.issues, 'message': str(exc)})
    except Exception as exc:
        logger.error(f'[CBE VALIDATE] {exc}', exc_info=True)
        return Response({'can_generate': False, 'issues': [str(exc)], 'message': str(exc)},
                        status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def generate_cbe_paper(request):
    try:
        generator, error = _load_generator(request)
        if error:
            return error
        gp = generator.generate()
        result = generator.result
        return Response({
            'success': True,
            'message': 'Paper generated successfully',
            'generated_paper': {
                'id': str(gp.id),
                'unique_code': gp.unique_code,
                'status': gp.status,
                'total_marks': gp.total_marks,
                'total_questions': gp.total_questions,
                'mark_distribution': gp.mark_distribution,
                'topic_distribution': gp.topic_distribution,
                'validation_passed': gp.validation_passed,
                'validation_report': gp.validation_report,
                'generation_time_seconds': gp.generation_time_seconds,
                'generation_attempts': gp.generation_attempts,
                'created_at': gp.created_at,
            },
            'tasks': [{k: v for k, v in t.items() if k != 'question_ids'} for t in result['tasks']],
            'statistics': {
                'total_marks': gp.total_marks,
                'total_questions': gp.total_questions,
                'section_a_questions': result['section_a_count'],
                'section_b_questions': result['section_b_count'],
                'generation_attempts': gp.generation_attempts,
                'generation_time_seconds': gp.generation_time_seconds,
            },
        }, status=status.HTTP_201_CREATED)
    except CBEGenerationError as exc:
        return Response({'success': False, 'message': str(exc), 'issues': exc.issues},
                        status=status.HTTP_400_BAD_REQUEST)
    except Exception as exc:
        logger.error(f'[CBE GENERATE] {exc}', exc_info=True)
        return Response({'success': False, 'message': f'Generation error: {exc}'},
                        status=status.HTTP_400_BAD_REQUEST)
