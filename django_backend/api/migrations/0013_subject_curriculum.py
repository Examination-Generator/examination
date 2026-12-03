from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0012_rollout_visibility'),
    ]

    operations = [
        # The default also back-fills every existing subject with 8-4-4.
        migrations.AddField(
            model_name='subject',
            name='curriculum',
            field=models.CharField(
                choices=[('844', '8-4-4'), ('CBE', 'CBE')],
                default='844',
                help_text='Curriculum this subject belongs to (8-4-4 or CBE)',
                max_length=10,
            ),
        ),
    ]
