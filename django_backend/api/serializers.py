"""
Django REST Framework Serializers for Examination System
"""

import logging
from rest_framework import serializers
from .models import User, OTPLog, Subject, Paper, Topic, Section, Question

logger = logging.getLogger(__name__)


# ==================== USER SERIALIZERS ====================

class UserSerializer(serializers.ModelSerializer):
    """Serializer for User model"""
    
    class Meta:
        model = User
        fields = ['id', 'phone_number', 'full_name', 'role', 'is_active', 
                  'otp_verified', 'last_login', 'created_at']
        read_only_fields = ['id', 'created_at', 'last_login']


class UserRegistrationSerializer(serializers.ModelSerializer):
    """Serializer for user registration"""
    password = serializers.CharField(write_only=True, min_length=4, max_length=4)
    phoneNumber = serializers.CharField(source='phone_number', required=False, write_only=True)
    fullName = serializers.CharField(source='full_name', required=False, write_only=True)
    
    class Meta:
        model = User
        fields = ['phone_number', 'full_name', 'phoneNumber', 'fullName', 'password', 'role']
        extra_kwargs = {
            'phone_number': {'required': False},
            'full_name': {'required': False},
            'role': {'required': False, 'default': 'user'}
        }
    
    def validate_password(self, value):
        """Validate that password is exactly 4 digits"""
        if len(value) != 4:
            raise serializers.ValidationError('Password must be exactly 4 digits')
        if not value.isdigit():
            raise serializers.ValidationError('Password must contain only digits')
        return value
    
    def validate(self, data):
        # Accept both camelCase and snake_case
        if 'phone_number' not in data and 'phoneNumber' not in data:
            raise serializers.ValidationError({'phoneNumber': 'Phone number is required'})
        if 'full_name' not in data and 'fullName' not in data:
            raise serializers.ValidationError({'fullName': 'Full name is required'})
        return data
    
    def create(self, validated_data):
        # Extract role if provided, default to 'user'
        role = validated_data.pop('role', 'user')
        
        user = User.objects.create_user(
            phone_number=validated_data.get('phone_number'),
            full_name=validated_data.get('full_name'),
            password=validated_data['password'],
            role=role
        )
        user.otp_verified = True
        user.save()
        return user


class UserLoginSerializer(serializers.Serializer):
    """Serializer for user login"""
    phoneNumber = serializers.CharField(required=False)
    phone_number = serializers.CharField(required=False)
    password = serializers.CharField(write_only=True, required=True)
    
    def validate(self, data):
        # Accept both phoneNumber (camelCase) and phone_number (snake_case)
        phone = data.get('phoneNumber') or data.get('phone_number')
        if not phone:
            raise serializers.ValidationError({'phoneNumber': 'Phone number is required'})
        data['phone_number'] = phone
        return data


# ==================== OTP SERIALIZERS ====================

class OTPSerializer(serializers.ModelSerializer):
    """Serializer for OTP logs"""
    
    class Meta:
        model = OTPLog
        fields = ['id', 'phone_number', 'purpose', 'status', 'expires_at', 
                  'verified_at', 'created_at']
        read_only_fields = ['id', 'created_at']


class SendOTPSerializer(serializers.Serializer):
    """Serializer for sending OTP"""
    phone_number = serializers.CharField(max_length=20, required=False)
    phoneNumber = serializers.CharField(max_length=20, required=False)
    purpose = serializers.ChoiceField(
        choices=['registration', 'login', 'password_reset'],
        default='registration'
    )
    
    def validate(self, data):
        # Accept both phoneNumber (camelCase) and phone_number (snake_case)
        phone = data.get('phoneNumber') or data.get('phone_number')
        if not phone:
            raise serializers.ValidationError({'phoneNumber': 'Phone number is required'})
        data['phone_number'] = phone
        return data


class VerifyOTPSerializer(serializers.Serializer):
    """Serializer for verifying OTP"""
    phone_number = serializers.CharField(max_length=20, required=False)
    phoneNumber = serializers.CharField(max_length=20, required=False)
    otp = serializers.CharField(max_length=6)
    
    def validate(self, data):
        # Accept both phoneNumber (camelCase) and phone_number (snake_case)
        phone = data.get('phoneNumber') or data.get('phone_number')
        if not phone:
            raise serializers.ValidationError({'phoneNumber': 'Phone number is required'})
        data['phone_number'] = phone
        return data


class ResetPasswordSerializer(serializers.Serializer):
    """Serializer for password reset"""
    phone_number = serializers.CharField(max_length=20, required=False)
    phoneNumber = serializers.CharField(max_length=20, required=False)
    otp = serializers.CharField(max_length=6)
    new_password = serializers.CharField(min_length=4, max_length=4, write_only=True, required=False)
    newPassword = serializers.CharField(min_length=4, max_length=4, write_only=True, required=False)
    
    def validate_new_password(self, value):
        """Validate that password is exactly 4 digits"""
        if value and len(value) == 4 and not value.isdigit():
            raise serializers.ValidationError('Password must contain only digits')
        return value
    
    def validate_newPassword(self, value):
        """Validate that password is exactly 4 digits"""
        if value and len(value) == 4 and not value.isdigit():
            raise serializers.ValidationError('Password must contain only digits')
        return value
    
    def validate(self, data):
        # Accept both phoneNumber (camelCase) and phone_number (snake_case)
        phone = data.get('phoneNumber') or data.get('phone_number')
        if not phone:
            raise serializers.ValidationError({'phoneNumber': 'Phone number is required'})
        data['phone_number'] = phone
        
        # Accept both newPassword (camelCase) and new_password (snake_case)
        new_pwd = data.get('newPassword') or data.get('new_password')
        if not new_pwd:
            raise serializers.ValidationError({'newPassword': 'New password is required'})
        if len(new_pwd) != 4:
            raise serializers.ValidationError({'newPassword': 'Password must be exactly 4 digits'})
        if not new_pwd.isdigit():
            raise serializers.ValidationError({'newPassword': 'Password must contain only digits'})
        data['new_password'] = new_pwd
        
        return data


# ==================== SUBJECT SERIALIZERS ====================

class SectionSerializer(serializers.ModelSerializer):
    """Serializer for Section model"""
    
    class Meta:
        model = Section
        fields = ['id', 'name', 'description', 'order', 'is_active', 
                  'paper', 'created_at']
        read_only_fields = ['id', 'created_at']


class TopicSerializer(serializers.ModelSerializer):
    """Serializer for Topic model"""
    
    class Meta:
        model = Topic
        fields = ['id', 'name', 'description', 'is_active', 'is_rollout_enabled', 'paper', 'created_at']
        read_only_fields = ['id', 'created_at']


class PaperSerializer(serializers.ModelSerializer):
    """Serializer for Paper model with sections and topics"""
    sections = SectionSerializer(many=True, read_only=True)
    topics = TopicSerializer(many=True, read_only=True)
    
    class Meta:
        model = Paper
        fields = ['id', 'name', 'description', 'is_active', 'subject', 
                  'sections', 'topics', 'time_allocation', 'total_marks',
                  'is_rollout_enabled',
                  'duration_hours', 'duration_minutes', 'created_at']
        read_only_fields = ['id', 'created_at']


CBE_DEFAULT_PAPER_NAME = 'CBE Topics'


class SubjectSerializer(serializers.ModelSerializer):
    """Serializer for Subject model with papers.

    CBE subjects have no papers from the user's point of view: their topics hang
    directly off the subject. Internally the topics live on one hidden container
    paper (so questions and paper generation keep working) and are also exposed
    flattened in `topics`.
    """
    papers = PaperSerializer(many=True, read_only=True)
    topics = serializers.SerializerMethodField()
    sections = serializers.SerializerMethodField()
    
    class Meta:
        model = Subject
        fields = ['id', 'name', 'description', 'curriculum', 'is_active', 'is_rollout_enabled', 'papers', 'topics', 'sections', 'created_at']
        read_only_fields = ['id', 'created_at']

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.curriculum == Subject.CURRICULUM_CBE:
            # CBE has no papers from the user's point of view; only the container is exposed.
            data['papers'] = [p for p in data['papers'] if p.get('is_active', True)][:1] or data['papers'][:1]
        return data

    def get_topics(self, obj):
        if obj.curriculum != Subject.CURRICULUM_CBE:
            return []
        papers = list(obj.papers.all())
        if not papers:
            return []
        return TopicSerializer(papers[0].topics.all(), many=True).data

    def get_sections(self, obj):
        if obj.curriculum != Subject.CURRICULUM_CBE:
            return []
        papers = list(obj.papers.all())
        if not papers:
            return []
        return SectionSerializer(papers[0].sections.all(), many=True).data


class SubjectCreateSerializer(serializers.ModelSerializer):
    """Serializer for creating subjects with papers, sections, and topics"""
    papers = serializers.ListField(
        child=serializers.DictField(),
        required=False,
        allow_empty=True
    )
    # CBE only: sections given directly on the subject (no papers).
    sections = serializers.ListField(
        child=serializers.JSONField(),
        required=False,
        allow_empty=True,
        write_only=True
    )
    # CBE only: topics given directly on the subject (no papers).
    topics = serializers.ListField(
        child=serializers.JSONField(),
        required=False,
        allow_empty=True,
        write_only=True
    )
    # CBE only: exam duration given directly on the subject (no papers).
    duration_hours = serializers.IntegerField(required=False, min_value=0, max_value=24, write_only=True)
    duration_minutes = serializers.IntegerField(required=False, min_value=0, max_value=59, write_only=True)
    
    class Meta:
        model = Subject
        fields = ['name', 'description', 'curriculum', 'papers', 'topics', 'sections',
                  'duration_hours', 'duration_minutes']
        extra_kwargs = {
            # Mandatory when a subject is created; optional on partial updates (PATCH).
            'curriculum': {'required': True},
        }
    
    def validate(self, attrs):
        """CBE subjects take topics directly; map them onto the hidden container paper."""
        topics = attrs.pop('topics', None)
        sections = attrs.pop('sections', None)
        duration_hours = attrs.pop('duration_hours', None)
        duration_minutes = attrs.pop('duration_minutes', None)
        instance = self.instance
        curriculum = attrs.get('curriculum') or (instance.curriculum if instance else None)

        # The curriculum of an existing subject can never be changed through a plain update.
        # 8-4-4 -> CBE goes through the dedicated, confirmed conversion endpoint
        # (it merges papers safely) and CBE -> 8-4-4 is not allowed at all.
        if instance and 'curriculum' in attrs and attrs['curriculum'] != instance.curriculum:
            if instance.curriculum == Subject.CURRICULUM_CBE:
                raise serializers.ValidationError({
                    'curriculum': 'A CBE subject cannot be changed back to 8-4-4.'
                })
            raise serializers.ValidationError({
                'curriculum': 'Use "Convert to CBE" to move an 8-4-4 subject to CBE.'
            })

        if curriculum == Subject.CURRICULUM_CBE:
            # CBE subjects have a single hidden container paper. If a client sends a papers
            # list (older edit screens), collapse it onto that container instead of letting it
            # create or delete papers.
            sent_papers = attrs.pop('papers', None)
            if sent_papers and topics is None and sections is None:
                first = sent_papers[0] if isinstance(sent_papers[0], dict) else {}
                topics = first.get('topics')
                sections = first.get('sections')
                if duration_hours is None:
                    duration_hours = first.get('duration_hours', first.get('durationHours'))
                if duration_minutes is None:
                    duration_minutes = first.get('duration_minutes', first.get('durationMinutes'))

            existing_papers = list(instance.papers.all()) if instance else []
            container = existing_papers[0] if existing_papers else None
            container_name = container.name if container else CBE_DEFAULT_PAPER_NAME

            if topics is not None:
                topic_list = [
                    (t.get('name') if isinstance(t, dict) else t) or '' for t in topics
                ]
                topic_list = [t.strip() for t in topic_list if isinstance(t, str) and t.strip()]
            elif container is not None:
                topic_list = [t.name for t in container.topics.all()]
            else:
                topic_list = []

            def _names(items):
                names = [(i.get('name') if isinstance(i, dict) else i) or '' for i in items]
                return [n.strip() for n in names if isinstance(n, str) and n.strip()]

            if sections is not None:
                section_list = _names(sections)
            elif container is not None:
                section_list = [x.name for x in container.sections.all()]
            else:
                section_list = []

            # Create the container on creation, on a switch to CBE, or whenever topics are sent.
            if topics is not None or sections is not None or instance is None or container is None \
                    or instance.curriculum != Subject.CURRICULUM_CBE:
                container_paper = {
                    'name': container_name,
                    'topics': topic_list,
                    'sections': section_list,
                }
                if duration_hours is not None:
                    container_paper['duration_hours'] = duration_hours
                if duration_minutes is not None:
                    container_paper['duration_minutes'] = duration_minutes
                attrs['papers'] = [container_paper]
        return attrs

    def create(self, validated_data):
        papers_data = validated_data.pop('papers', [])
        user = self.context['request'].user
        
        # Create subject
        subject = Subject.objects.create(
            created_by=user,
            **validated_data
        )
        
        # Create papers with sections and topics
        for paper_data in papers_data:
            sections_data = paper_data.pop('sections', [])
            topics_data = paper_data.pop('topics', [])
            
            # Extract duration fields if provided
            duration_hours = paper_data.pop('duration_hours', 2)
            duration_minutes = paper_data.pop('duration_minutes', 0)
            
            paper = Paper.objects.create(
                subject=subject,
                created_by=user,
                name=paper_data.get('name'),
                description=paper_data.get('description', ''),
                duration_hours=duration_hours,
                duration_minutes=duration_minutes
            )
            
            # Create sections
            for i, section_name in enumerate(sections_data):
                if section_name and section_name.strip():
                    Section.objects.create(
                        paper=paper,
                        name=section_name.strip(),
                        order=i,
                        created_by=user
                    )
            
            # Create topics
            for topic_name in topics_data:
                if topic_name and topic_name.strip():
                    Topic.objects.create(
                        paper=paper,
                        name=topic_name.strip(),
                        created_by=user
                    )
        
        return subject
    
    def update(self, instance, validated_data):
        """Handle partial/full update of subject with papers, sections, and topics
        
        This method supports incremental updates:
        - Add new papers to existing subject
        - Update existing papers
        - Add topics/sections to existing or new papers
        """
        papers_data = validated_data.pop('papers', None)
        user = self.context['request'].user
        
        logger.info(f"[SUBJECT UPDATE] Updating subject ID={instance.id}, name={instance.name}")
        
        # Update subject basic fields (only if provided)
        if 'name' in validated_data:
            old_name = instance.name
            instance.name = validated_data['name']
            logger.info(f"[SUBJECT UPDATE] Name changed: '{old_name}' -> '{instance.name}'")
        if 'description' in validated_data:
            instance.description = validated_data['description']
        if 'curriculum' in validated_data:
            instance.curriculum = validated_data['curriculum']
        instance.save()
        
        # Only update papers if papers data is explicitly provided
        if papers_data is not None:
            logger.info(f"[SUBJECT UPDATE] Processing {len(papers_data)} paper(s)")
            
            # Get existing papers mapped by name for easier lookup
            existing_papers = {paper.name: paper for paper in instance.papers.all()}
            updated_paper_names = set()
            
            # Process each paper in the request
            for paper_data in papers_data:
                paper_name = paper_data.get('name', '').strip()
                if not paper_name:
                    continue
                    
                sections_data = paper_data.pop('sections', [])
                topics_data = paper_data.pop('topics', [])
                
                # Check if paper exists
                if paper_name in existing_papers:
                    # UPDATE existing paper
                    logger.info(f"[SUBJECT UPDATE] Updating existing paper: '{paper_name}'")
                    paper = existing_papers[paper_name]
                    updated_paper_names.add(paper_name)
                    
                    # Update paper fields if provided
                    if 'description' in paper_data:
                        paper.description = paper_data.get('description', '')
                    if 'duration_hours' in paper_data:
                        paper.duration_hours = paper_data.get('duration_hours', 2)
                    if 'duration_minutes' in paper_data:
                        paper.duration_minutes = paper_data.get('duration_minutes', 0)
                    if 'total_marks' in paper_data:
                        paper.total_marks = paper_data.get('total_marks', 80)
                    if 'time_allocation' in paper_data:
                        paper.time_allocation = paper_data.get('time_allocation', 120)
                    paper.save()
                    
                    # Get existing topics and sections
                    existing_topics = {topic.name: topic for topic in paper.topics.all()}
                    existing_sections = {section.name: section for section in paper.sections.all()}
                    
                    # Update/Add Topics
                    provided_topic_names = set()
                    new_topics_count = 0
                    for topic_item in topics_data:
                        # Handle both string and object formats: 'topic_name' or {id: 'uuid', name: 'topic_name'}
                        if isinstance(topic_item, dict):
                            topic_name_clean = topic_item.get('name', '').strip()
                        else:
                            topic_name_clean = topic_item.strip() if topic_item else ''
                        
                        if topic_name_clean:
                            provided_topic_names.add(topic_name_clean)
                            if topic_name_clean not in existing_topics:
                                # Create new topic
                                Topic.objects.create(
                                    paper=paper,
                                    name=topic_name_clean,
                                    created_by=user
                                )
                                new_topics_count += 1
                    
                    if new_topics_count > 0:
                        logger.info(f"[SUBJECT UPDATE] Added {new_topics_count} new topic(s) to '{paper_name}'")
                    
                    # Remove topics that are not in the new list
                    topics_to_remove = set(existing_topics.keys()) - provided_topic_names
                    if topics_to_remove:
                        logger.info(f"[SUBJECT UPDATE] Removing {len(topics_to_remove)} topic(s) from '{paper_name}'")
                    for topic_name in topics_to_remove:
                        existing_topics[topic_name].delete()
                    
                    # Update/Add Sections
                    provided_section_names = set()
                    new_sections_count = 0
                    for i, section_item in enumerate(sections_data):
                        # Handle both string and object formats: 'section_name' or {id: 'uuid', name: 'section_name'}
                        if isinstance(section_item, dict):
                            section_name_clean = section_item.get('name', '').strip()
                        else:
                            section_name_clean = section_item.strip() if section_item else ''
                        
                        if section_name_clean:
                            provided_section_names.add(section_name_clean)
                            if section_name_clean not in existing_sections:
                                # Create new section
                                Section.objects.create(
                                    paper=paper,
                                    name=section_name_clean,
                                    order=i,
                                    created_by=user
                                )
                                new_sections_count += 1
                            else:
                                # Update order if section exists
                                section = existing_sections[section_name_clean]
                                section.order = i
                                section.save()
                    
                    if new_sections_count > 0:
                        logger.info(f"[SUBJECT UPDATE] Added {new_sections_count} new section(s) to '{paper_name}'")
                    
                    # Remove sections that are not in the new list
                    sections_to_remove = set(existing_sections.keys()) - provided_section_names
                    if sections_to_remove:
                        logger.info(f"[SUBJECT UPDATE] Removing {len(sections_to_remove)} section(s) from '{paper_name}'")
                    for section_name in sections_to_remove:
                        existing_sections[section_name].delete()
                
                else:
                    # CREATE new paper
                    logger.info(f"[SUBJECT UPDATE] Creating new paper: '{paper_name}' with {len(topics_data)} topic(s) and {len(sections_data)} section(s)")
                    updated_paper_names.add(paper_name)
                    
                    # Extract duration and other paper fields
                    duration_hours = paper_data.get('duration_hours', 2)
                    duration_minutes = paper_data.get('duration_minutes', 0)
                    total_marks = paper_data.get('total_marks', 80)
                    time_allocation = paper_data.get('time_allocation', 120)
                    
                    paper = Paper.objects.create(
                        subject=instance,
                        created_by=user,
                        name=paper_name,
                        description=paper_data.get('description', ''),
                        duration_hours=duration_hours,
                        duration_minutes=duration_minutes,
                        total_marks=total_marks,
                        time_allocation=time_allocation
                    )
                    
                    # Create sections
                    for i, section_item in enumerate(sections_data):
                        # Handle both string and object formats
                        if isinstance(section_item, dict):
                            section_name = section_item.get('name', '').strip()
                        else:
                            section_name = section_item.strip() if section_item else ''
                        
                        if section_name:
                            Section.objects.create(
                                paper=paper,
                                name=section_name,
                                order=i,
                                created_by=user
                            )
                    
                    # Create topics
                    for topic_item in topics_data:
                        # Handle both string and object formats
                        if isinstance(topic_item, dict):
                            topic_name = topic_item.get('name', '').strip()
                        else:
                            topic_name = topic_item.strip() if topic_item else ''
                        
                        if topic_name:
                            Topic.objects.create(
                                paper=paper,
                                name=topic_name,
                                created_by=user
                            )
            
            # Remove papers that are not in the updated list
            papers_to_remove = set(existing_papers.keys()) - updated_paper_names
            if papers_to_remove:
                logger.info(f"[SUBJECT UPDATE] Removing {len(papers_to_remove)} paper(s): {papers_to_remove}")
            for paper_name in papers_to_remove:
                existing_papers[paper_name].delete()
        else:
            logger.info(f"[SUBJECT UPDATE] No papers data provided - keeping existing papers")
        
        logger.info(f"[SUBJECT UPDATE] Update complete for subject ID={instance.id}")
        return instance


# ==================== QUESTION SERIALIZERS ====================

class QuestionListSerializer(serializers.ModelSerializer):
    """Optimized serializer for listing questions - uses direct field access for 10x performance boost"""
    
    subject_name = serializers.CharField(source='subject.name', read_only=True)
    subject_curriculum = serializers.CharField(source='subject.curriculum', read_only=True)
    paper_name = serializers.CharField(source='paper.name', read_only=True)
    topic_name = serializers.CharField(source='topic.name', read_only=True)
    section_name = serializers.CharField(source='section.name', read_only=True, allow_null=True)
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True, allow_null=True)
    
    class Meta:
        model = Question
        fields = ['id', 'subject', 'subject_name', 'subject_curriculum', 'paper', 'paper_name', 
                  'topic', 'topic_name', 'section', 'section_name',
                  'question_text', 'question_inline_images',
                  'answer_text', 'answer_inline_images',
                  'question_image_positions', 'answer_image_positions',
                  'question_answer_lines', 'answer_answer_lines',
                  'marks', 'question_type', 'kcse_question_type', 'paper2_category',
                  'difficulty', 'is_nested', 'is_active', 'times_used',
                  'is_graph', 'is_essay', 'is_map', 'is_mcq',
                  'created_by', 'created_by_name', 'created_at']
        read_only_fields = ['id', 'created_at', 'times_used']


class QuestionListLightweightSerializer(serializers.ModelSerializer):
    """
    Lightweight serializer for list pagination - excludes heavy fields like question/answer text and images
    Used for progressive loading when scrolling. Frontend can fetch full details for specific question as needed.
    """
    
    subject_name = serializers.CharField(source='subject.name', read_only=True)
    subject_curriculum = serializers.CharField(source='subject.curriculum', read_only=True)
    paper_name = serializers.CharField(source='paper.name', read_only=True)
    topic_name = serializers.CharField(source='topic.name', read_only=True)
    section_name = serializers.CharField(source='section.name', read_only=True, allow_null=True)
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True, allow_null=True)
    
    class Meta:
        model = Question
        fields = ['id', 'subject', 'subject_name', 'subject_curriculum', 'paper', 'paper_name', 
                  'topic', 'topic_name', 'section', 'section_name',
                  'marks', 'question_type', 'kcse_question_type', 'paper2_category',
                  'difficulty', 'is_nested', 'is_active', 'times_used',
                  'is_graph', 'is_essay', 'is_map', 'is_mcq',
                  'created_by', 'created_by_name', 'created_at']
        read_only_fields = ['id', 'created_at', 'times_used']


class QuestionDetailSerializer(serializers.ModelSerializer):
    """Serializer for question detail view"""
    subject_name = serializers.SerializerMethodField()
    subject_curriculum = serializers.SerializerMethodField()
    paper_name = serializers.SerializerMethodField()
    topic_name = serializers.SerializerMethodField()
    section_name = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    
    def get_subject_name(self, obj):
        return obj.subject.name if obj.subject else None

    def get_subject_curriculum(self, obj):
        return obj.subject.curriculum if obj.subject else None
    
    def get_paper_name(self, obj):
        return obj.paper.name if obj.paper else None
    
    def get_topic_name(self, obj):
        return obj.topic.name if obj.topic else None
    
    def get_section_name(self, obj):
        return obj.section.name if obj.section else None
    
    def get_created_by_name(self, obj):
        return obj.created_by.full_name if obj.created_by else None
    
    class Meta:
        model = Question
        fields = ['id', 'subject', 'subject_name', 'subject_curriculum', 'paper', 'paper_name',
                  'topic', 'topic_name', 'section', 'section_name',
                  'question_text', 'question_inline_images', 
                  'answer_text', 'answer_inline_images',
                  'question_image_positions', 'answer_image_positions',
                  'question_answer_lines', 'answer_answer_lines',
                  'question_type', 'kcse_question_type', 'paper2_category', 'difficulty', 'marks',
                  'options', 'correct_answer', 'answer_explanation',
                  'is_nested', 'is_active', 'times_used', 'last_used',
                  'is_graph', 'is_essay', 'is_map', 'is_mcq',
                  'created_by', 'created_by_name', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at', 'times_used', 'last_used']


class QuestionCreateSerializer(serializers.ModelSerializer):
    """Serializer for creating/updating questions"""
    
    is_graph = serializers.BooleanField(required=False, allow_null=True, default=False)
    is_essay = serializers.BooleanField(required=False, allow_null=True, default=False)
    is_map = serializers.BooleanField(required=False, allow_null=True, default=False)
    is_mcq = serializers.BooleanField(required=False, allow_null=True, default=False)

    class Meta:
        model = Question
        fields = ['subject', 'paper', 'topic', 'section',
                  'question_text', 'question_inline_images',
                  'answer_text', 'answer_inline_images',
                  'question_image_positions', 'answer_image_positions',
                  'question_answer_lines', 'answer_answer_lines',
                  'question_type', 'kcse_question_type', 'paper2_category', 'difficulty', 'marks',
                  'options', 'correct_answer', 'answer_explanation',
                  'is_nested', 'is_active', 'is_graph', 'is_essay', 'is_map', 'is_mcq']
    
    def validate(self, data):
        """Validate relationships between subject, paper, topic, section"""
        import logging
        logger = logging.getLogger(__name__)
        
        subject = data.get('subject')
        paper = data.get('paper')
        topic = data.get('topic')
        section = data.get('section')
        
        logger.info(f"Validating question data:")
        logger.info(f"  - subject: {subject}")
        logger.info(f"  - paper: {paper}")
        logger.info(f"  - topic: {topic}")
        logger.info(f"  - section: {section}")
        
        # Verify paper belongs to subject
        if paper and paper.subject != subject:
            raise serializers.ValidationError({
                'paper': 'Paper does not belong to the selected subject'
            })
        
        # Verify topic belongs to paper
        if topic and topic.paper != paper:
            raise serializers.ValidationError({
                'topic': 'Topic does not belong to the selected paper'
            })
        
        # Verify section belongs to paper (if provided)
        if section and section.paper != paper:
            logger.error(f"Section validation failed: section.paper={section.paper}, paper={paper}")
            raise serializers.ValidationError({
                'section': 'Section does not belong to the selected paper'
            })
        
        logger.info(f"Validation passed - section will be: {section}")
        return data
    
    def create(self, validated_data):
        user = self.context['request'].user
        
        # DEBUG: Log image data being saved
        import logging
        logger = logging.getLogger(__name__)
        logger.info(f"Creating question with images: question_images={len(validated_data.get('question_inline_images', []))}, answer_images={len(validated_data.get('answer_inline_images', []))}")
        
        if validated_data.get('question_inline_images'):
            logger.info(f"Question images sample: {validated_data['question_inline_images'][0] if validated_data['question_inline_images'] else 'None'}")
        
        question = Question.objects.create(created_by=user, **validated_data)
        
        # DEBUG: Verify what was saved
        logger.info(f"Question created with ID: {question.id}, question_images_in_db={len(question.question_inline_images or [])}, answer_images_in_db={len(question.answer_inline_images or [])}")
        
        return question
    
    def update(self, instance, validated_data):
        """Update question with proper section handling"""
        import logging
        logger = logging.getLogger(__name__)
        
        logger.info(f"Updating question {instance.id}")
        logger.info(f"Current section: {instance.section_id}")
        logger.info(f"New section from validated_data: {validated_data.get('section')}")
        
        # Update all fields from validated_data
        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        
        instance.save()
        
        logger.info(f"After save - section_id: {instance.section_id}")
        
        return instance


class QuestionBulkCreateSerializer(serializers.Serializer):
    """Serializer for bulk creating questions"""
    questions = QuestionCreateSerializer(many=True)
    
    def create(self, validated_data):
        user = self.context['request'].user
        questions_data = validated_data['questions']
        
        questions = [
            Question(created_by=user, **question_data)
            for question_data in questions_data
        ]
        
        return Question.objects.bulk_create(questions)
