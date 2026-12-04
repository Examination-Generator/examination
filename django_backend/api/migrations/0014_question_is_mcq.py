from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0013_subject_curriculum'),
    ]

    operations = [
        migrations.AddField(
            model_name='question',
            name='is_mcq',
            field=models.BooleanField(
                default=False,
                help_text='True if this question is a multiple-choice question (answer is chosen from options).',
            ),
        ),
    ]
