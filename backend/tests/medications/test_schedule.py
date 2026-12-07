import json
from typing import Any

import pytest
from django.contrib.auth import get_user_model
from django.test import Client
from django.utils import timezone

from medications.models import Medication, MedicationDose, MedicationSchedule, SavedMedication

pytestmark = pytest.mark.django_db


def login_client(email: str) -> Any:
    user = get_user_model().objects.create_user(
        username=email,
        email=email,
        password="a-strong-password",
    )
    client = Client()
    assert client.login(username=email, password="a-strong-password")
    return client, user


def save_medication(user: Any, name: str, external_id: str) -> None:
    medication = Medication.objects.create(
        provider="openfda",
        external_id=external_id,
        display_name=name,
        fetched_at=timezone.now(),
    )
    SavedMedication.objects.create(user=user, medication=medication)


def test_schedule_requires_authentication():
    client: Any = Client()
    response = client.get("/api/medications/schedule/")

    assert response.status_code == 401
    assert MedicationSchedule.objects.count() == 0  # pyright: ignore[reportAttributeAccessIssue]


def test_schedule_only_returns_doses_for_the_account_saved_medications():
    client, user = login_client("member@example.com")
    save_medication(user, "Vitamin D", "00653b7c-7099-487e-9a01-e89781c21323")
    save_medication(user, "Atorvastatin", "10653b7c-7099-487e-9a01-e89781c21323")

    first_response = client.get("/api/medications/schedule/")
    second_response = client.get("/api/medications/schedule/")

    assert first_response.status_code == 200
    assert first_response.json() == second_response.json()
    assert (
        MedicationSchedule.objects.filter(  # pyright: ignore[reportAttributeAccessIssue]
            user=user
        ).count()
        == 1
    )
    assert (
        MedicationDose.objects.filter(  # pyright: ignore[reportAttributeAccessIssue]
            schedule__user=user
        ).count()
        == 12
    )
    assert first_response.json()["schedule"]["Wednesday"][1]["name"] == "Atorvastatin"
    visible_names = {
        dose["name"] for doses in first_response.json()["schedule"].values() for dose in doses
    }
    assert visible_names == {"Vitamin D", "Atorvastatin"}


def test_schedules_are_isolated_between_users():
    first_client, first_user = login_client("first@example.com")
    second_client, second_user = login_client("second@example.com")
    save_medication(first_user, "Vitamin D", "20653b7c-7099-487e-9a01-e89781c21323")
    save_medication(second_user, "Lisinopril", "30653b7c-7099-487e-9a01-e89781c21323")

    first_client.get("/api/medications/schedule/")
    second_client.get("/api/medications/schedule/")

    assert MedicationSchedule.objects.filter(  # pyright: ignore[reportAttributeAccessIssue]
        user=first_user
    ).exists()
    assert MedicationSchedule.objects.filter(  # pyright: ignore[reportAttributeAccessIssue]
        user=second_user
    ).exists()
    first_names = {
        dose["name"]
        for doses in first_client.get("/api/medications/schedule/").json()["schedule"].values()
        for dose in doses
    }
    second_names = {
        dose["name"]
        for doses in second_client.get("/api/medications/schedule/").json()["schedule"].values()
        for dose in doses
    }
    assert first_names == {"Vitamin D"}
    assert second_names == {"Lisinopril"}


def test_schedule_endpoint_rejects_non_get_requests():
    client, _ = login_client("member@example.com")

    response = client.post(
        "/api/medications/schedule/",
        data=json.dumps({}),
        content_type="application/json",
    )

    assert response.status_code == 405


def test_account_can_create_update_and_remove_a_scheduled_dose():
    client, user = login_client("member@example.com")
    save_medication(user, "Ibuprofen", "40653b7c-7099-487e-9a01-e89781c21323")

    create_response = client.post(
        "/api/medications/schedule/doses/",
        data=json.dumps(
            {
                "name": "Ibuprofen",
                "dayOfWeek": 4,
                "time": "09:30",
                "icon": "liquid",
                "color": "rainbow",
                "recurrenceInterval": 2,
                "recurrenceUnit": "days",
            }
        ),
        content_type="application/json",
    )

    assert create_response.status_code == 201
    dose = create_response.json()["dose"]
    assert dose["name"] == "Ibuprofen"
    assert dose["timeValue"] == "09:30"
    assert dose["icon"] == "liquid"
    assert dose["color"] == "rainbow"
    assert dose["recurrenceInterval"] == 2
    assert dose["recurrenceUnit"] == "days"

    update_response = client.patch(
        f"/api/medications/schedule/doses/{dose['id']}/",
        data=json.dumps(
            {
                "dayOfWeek": 6,
                "time": "21:00",
                "icon": "injection",
                "color": "indigo",
                "recurrenceInterval": 1,
                "recurrenceUnit": "weeks",
            }
        ),
        content_type="application/json",
    )

    assert update_response.status_code == 200
    assert update_response.json()["dose"]["timeValue"] == "21:00"
    assert update_response.json()["dose"]["icon"] == "injection"
    assert update_response.json()["dose"]["color"] == "indigo"
    assert update_response.json()["dose"]["recurrenceUnit"] == "weeks"

    delete_response = client.delete(f"/api/medications/schedule/doses/{dose['id']}/")

    assert delete_response.status_code == 204
    assert not MedicationDose.objects.filter(pk=dose["id"]).exists()


def test_schedule_dose_rejects_medications_not_saved_to_the_account():
    client, _ = login_client("member@example.com")

    response = client.post(
        "/api/medications/schedule/doses/",
        data=json.dumps(
            {
                "name": "Not saved",
                "dayOfWeek": 0,
                "time": "08:00",
                "icon": "pill",
                "color": "green",
                "recurrenceInterval": 1,
                "recurrenceUnit": "weeks",
            }
        ),
        content_type="application/json",
    )

    assert response.status_code == 400


def test_schedule_expands_daily_recurrence_from_the_anchor_day():
    client, user = login_client("member@example.com")
    save_medication(user, "Prometrium", "50653b7c-7099-487e-9a01-e89781c21323")

    create_response = client.post(
        "/api/medications/schedule/doses/",
        data=json.dumps(
            {
                "name": "Prometrium",
                "dayOfWeek": 0,
                "time": "20:00",
                "icon": "pill",
                "color": "green",
                "recurrenceInterval": 1,
                "recurrenceUnit": "days",
            }
        ),
        content_type="application/json",
    )

    assert create_response.status_code == 201
    schedule = client.get("/api/medications/schedule/").json()["schedule"]
    daily_days = {
        day
        for day, doses in schedule.items()
        if any(dose["name"] == "Prometrium" for dose in doses)
    }
    assert daily_days == {
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
    }

    dose_id = create_response.json()["dose"]["id"]
    update_response = client.patch(
        f"/api/medications/schedule/doses/{dose_id}/",
        data=json.dumps(
            {
                "recurrenceInterval": 2,
                "recurrenceUnit": "days",
            }
        ),
        content_type="application/json",
    )

    assert update_response.status_code == 200
    schedule = client.get("/api/medications/schedule/").json()["schedule"]
    every_other_day = {
        day
        for day, doses in schedule.items()
        if any(dose["name"] == "Prometrium" for dose in doses)
    }
    assert every_other_day == {"Monday", "Wednesday", "Friday", "Sunday"}


def test_schedule_includes_interaction_warnings_for_saved_medicines():
    client, user = login_client("interaction@example.com")
    save_medication(user, "Vitamin D", "40653b7c-7099-487e-9a01-e89781c21323")
    save_medication(user, "Lisinopril", "50653b7c-7099-487e-9a01-e89781c21323")
    Medication.objects.filter(display_name="Vitamin D").update(
        label_sections=[
            {
                "key": "drug_interactions",
                "title": "Drug interactions",
                "text": "Use with lisinopril only with professional guidance.",
            }
        ]
    )
    Medication.objects.filter(display_name="Lisinopril").update(generic_name="LISINOPRIL")

    response = client.get("/api/medications/schedule/")

    assert response.status_code == 200
    warnings = response.json()["interactionWarnings"]
    assert warnings
    assert {warning["medicationName"] for warning in warnings} == {
        "Vitamin D",
        "Lisinopril",
    }
