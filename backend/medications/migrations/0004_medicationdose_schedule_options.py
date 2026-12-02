from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("medications", "0003_medicationdose_category_notificationdelivery_and_more"),
    ]

    operations = [
        migrations.AddField(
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
                ],
                default="green",
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name="medicationdose",
            name="icon",
            field=models.CharField(
                choices=[("pill", "Pill"), ("injection", "Injection"), ("liquid", "Liquid")],
                default="pill",
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name="medicationdose",
            name="recurrence_interval",
            field=models.PositiveSmallIntegerField(default=1),  # pyright: ignore[reportArgumentType]
        ),
        migrations.AddField(
            model_name="medicationdose",
            name="recurrence_unit",
            field=models.CharField(
                choices=[("days", "Days"), ("weeks", "Weeks")],
                default="weeks",
                max_length=8,
            ),
        ),
    ]
