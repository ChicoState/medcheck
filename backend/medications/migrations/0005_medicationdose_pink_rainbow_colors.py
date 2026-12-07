from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("medications", "0004_medicationdose_schedule_options"),
    ]

    operations = [
        migrations.AlterField(
            model_name="medicationdose",
            name="color",
            field=models.CharField(
                choices=[
                    ("red", "Red"),
                    ("orange", "Orange"),
                    ("yellow", "Yellow"),
                    ("green", "Green"),
                    ("blue", "Blue"),
                    ("indigo", "Indigo"),
                    ("violet", "Violet"),
                    ("black", "Black"),
                    ("silver", "Silver"),
                    ("gold", "Gold"),
                    ("pink", "Pink"),
                    ("rainbow", "Rainbow"),
                ],
                default="green",
                max_length=16,
            ),
        ),
    ]
