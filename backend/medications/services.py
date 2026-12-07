from datetime import time

from django.db import transaction

from .models import MedicationDose, MedicationSchedule, SavedMedication

DAY_NAMES = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")

DEFAULT_DOSES = (
    (0, "Vitamin D", time(8, 0), True),
    (0, "Lisinopril", time(8, 30), False),
    (1, "Vitamin D", time(8, 0), True),
    (1, "Lisinopril", time(8, 30), False),
    (2, "Vitamin D", time(8, 0), True),
    (2, "Lisinopril", time(8, 30), False),
    (2, "Atorvastatin", time(21, 0), False),
    (3, "Vitamin D", time(8, 0), True),
    (3, "Lisinopril", time(8, 30), False),
    (4, "Vitamin D", time(8, 0), True),
    (4, "Lisinopril", time(8, 30), False),
    (5, "Vitamin D", time(8, 0), True),
)


@transaction.atomic
def get_or_create_schedule(user):
    schedule, created = MedicationSchedule.objects.get_or_create(  # pyright: ignore[reportAttributeAccessIssue]
        user=user
    )
    if created:
        MedicationDose.objects.bulk_create(  # pyright: ignore[reportAttributeAccessIssue]
            [
                MedicationDose(
                    schedule=schedule,
                    day_of_week=day,
                    medication_name=name,
                    time=dose_time,
                    with_food=with_food,
                    category=(
                        MedicationDose.Category.VITAMIN
                        if name.casefold().startswith("vitamin")
                        else MedicationDose.Category.MEDICATION
                    ),
                )
                for day, name, dose_time, with_food in DEFAULT_DOSES
            ]
        )
    return schedule


def serialize_schedule(schedule, saved_medication_names):
    schedule_by_day = {day: [] for day in DAY_NAMES}
    saved_names = {name.casefold() for name in saved_medication_names}
    for dose in schedule.doses.all():
        if dose.medication_name.casefold() not in saved_names:
            continue
        serialized = serialize_dose(dose)
        for day_of_week in range(7):
            if dose_occurs_on_day(dose, day_of_week):
                schedule_by_day[DAY_NAMES[day_of_week]].append(serialized)
    for doses in schedule_by_day.values():
        doses.sort(key=lambda dose: dose["timeValue"])
    return schedule_by_day


def dose_occurs_on_day(dose, day_of_week):
    if dose.recurrence_unit == MedicationDose.RecurrenceUnit.DAYS:
        return (day_of_week - dose.day_of_week) % dose.recurrence_interval == 0
    return day_of_week == dose.day_of_week


def serialize_dose(dose):
    return {
        "id": dose.pk,
        "name": dose.medication_name,
        "time": dose.time.strftime("%I:%M %p").lstrip("0"),
        "timeValue": dose.time.strftime("%H:%M"),
        "food": "with food" if dose.with_food else "without food",
        "icon": dose.icon,
        "color": dose.color,
        "recurrenceInterval": dose.recurrence_interval,
        "recurrenceUnit": dose.recurrence_unit,
    }


def serialize_account_schedule(user):
    schedule = get_or_create_schedule(user)
    saved_names = SavedMedication.objects.filter(user=user).values_list(
        "medication__display_name", flat=True
    )
    return serialize_schedule(schedule, saved_names)
