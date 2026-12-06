import hashlib
import json
from datetime import date, time, timedelta
from functools import wraps
from typing import TypedDict
from uuid import UUID

from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.http import require_GET, require_http_methods

from .interactions import check_label_pair, schedule_interaction_warnings
from .models import (
    Medication,
    MedicationDose,
    NotificationSettings,
    RefillReminder,
    SavedMedication,
)
from .provider import ProviderError, get_label, search_labels, source_url
from .services import get_or_create_schedule, serialize_account_schedule, serialize_dose

FRESH_FOR = timedelta(hours=24)


class DoseValues(TypedDict):
    medication_name: str
    day_of_week: int
    time: time
    icon: str
    color: str
    recurrence_interval: int
    recurrence_unit: str


def _error(code, message, status):
    return JsonResponse({"error": {"code": code, "message": message}}, status=status)


def _provider_error(error):
    if error.code == "invalid":
        return _error("INVALID_PROVIDER_RESPONSE", "Drug information is unavailable.", 502)
    return _error("PROVIDER_UNAVAILABLE", "Drug information is temporarily unavailable.", 503)


def _page(request):
    try:
        page = int(request.GET.get("page", "1"))
        size = int(request.GET.get("pageSize", "20"))
    except ValueError:
        return None
    if page < 1 or not 1 <= size <= 20 or (page - 1) * size > 25000:
        return None
    return page, size


def _pagination(page, size, total):
    return {
        "page": page,
        "pageSize": size,
        "hasNextPage": page * size < total and page * size <= 25000,
    }


def _summary(medication):
    return {
        "provider": medication.provider,
        "externalId": str(medication.external_id),
        "displayName": medication.display_name,
        "genericName": medication.generic_name,
        "brandNames": medication.brand_names,
        "activeIngredients": medication.active_ingredients,
        "dosageForms": medication.dosage_forms,
        "routes": medication.routes,
        "rxcui": medication.rxcui,
    }


def _details(medication, is_saved):
    return {
        **_summary(medication),
        "sections": medication.label_sections,
        "labelEffectiveDate": medication.label_effective_date.isoformat()
        if medication.label_effective_date
        else None,
        "datasetUpdatedAt": medication.dataset_updated_at.isoformat()
        if medication.dataset_updated_at
        else None,
        "fetchedAt": medication.fetched_at.isoformat(),
        "isStale": timezone.now() - medication.fetched_at >= FRESH_FOR,
        "sourceUrl": source_url(str(medication.external_id)),
        "disclaimer": (
            "This is product-label information, not personal medical advice. Labels may differ "
            "from products currently distributed or approved. Ask a healthcare professional "
            "about your medication."
        ),
        "isSaved": is_saved,
    }


def _save_label(label):
    fields = {
        "display_name": label["displayName"],
        "generic_name": label["genericName"],
        "brand_names": label["brandNames"],
        "active_ingredients": label["activeIngredients"],
        "dosage_forms": label["dosageForms"],
        "routes": label["routes"],
        "rxcui": label["rxcui"],
        "label_sections": label["sections"],
        "label_effective_date": date.fromisoformat(label["labelEffectiveDate"])
        if label["labelEffectiveDate"]
        else None,
        "dataset_updated_at": date.fromisoformat(label["datasetUpdatedAt"])
        if label["datasetUpdatedAt"]
        else None,
        "fetched_at": timezone.now(),
    }
    medication, _ = Medication.objects.update_or_create(
        provider="openfda", external_id=label["externalId"], defaults=fields
    )
    return medication


def _medication(external_id):
    existing = Medication.objects.filter(provider="openfda", external_id=external_id).first()
    if existing and timezone.now() - existing.fetched_at < FRESH_FOR:
        return existing
    try:
        label = get_label(str(external_id))
    except ProviderError:
        if existing:
            return existing
        raise
    return existing if label is None else _save_label(label)


@require_GET
def search(request):
    parsed = _page(request)
    query = " ".join(request.GET.get("q", "").split())
    if parsed is None or not 1 <= len(query) <= 100:
        return _error("INVALID_QUERY", "Enter a medication name and valid page.", 400)
    page, size = parsed
    identity = (
        request.user.pk if request.user.is_authenticated else request.META.get("REMOTE_ADDR", "")
    )
    throttle_key = "medication-throttle:" + hashlib.sha256(str(identity).encode()).hexdigest()
    cache.add(throttle_key, 0, 60)
    if cache.incr(throttle_key) > 60:
        return _error("RATE_LIMITED", "Too many searches. Please try again shortly.", 429)
    cache_key = (
        "medication-search:"
        + hashlib.sha256(f"{query.casefold()}:{page}:{size}".encode()).hexdigest()
    )
    cached = cache.get(cache_key)
    if cached is None:
        try:
            labels, total = search_labels(query, page=page, page_size=size)
        except ValueError:
            return _error("INVALID_QUERY", "Search contains unsupported characters.", 400)
        except ProviderError as error:
            return _provider_error(error)
        cache.set(cache_key, (labels, total), 300)
    else:
        labels, total = cached
    saved_ids = set()
    if request.user.is_authenticated and labels:
        saved_ids = set(
            SavedMedication.objects.filter(
                user=request.user, medication__external_id__in=[x["externalId"] for x in labels]
            ).values_list("medication__external_id", flat=True)
        )
    fields = (
        "provider",
        "externalId",
        "displayName",
        "genericName",
        "brandNames",
        "activeIngredients",
        "dosageForms",
        "routes",
        "rxcui",
    )
    data = [
        {**{key: label[key] for key in fields}, "isSaved": UUID(label["externalId"]) in saved_ids}
        for label in labels
    ]
    return JsonResponse({"data": data, "pagination": _pagination(page, size, total)})


@require_GET
def detail(request, provider, external_id):
    if provider != "openfda":
        return _error("NOT_FOUND", "Medication label not found.", 404)
    try:
        medication = _medication(external_id)
    except ProviderError as error:
        return _provider_error(error)
    if medication is None:
        return _error("NOT_FOUND", "Medication label not found.", 404)
    saved = (
        request.user.is_authenticated
        and SavedMedication.objects.filter(user=request.user, medication=medication).exists()
    )
    return JsonResponse(_details(medication, saved))


@require_http_methods(["POST"])
def interaction_check(request):
    content_length = int(request.META.get("CONTENT_LENGTH", 0) or 0)
    if content_length > 8192:
        return _error("INVALID_INPUT", "Enter two valid medication labels.", 400)
    try:
        body = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return _error("INVALID_INPUT", "Enter two valid medication labels.", 400)
    medications = body.get("medications") if isinstance(body, dict) else None
    if not isinstance(medications, list) or len(medications) != 2:
        return _error("INVALID_INPUT", "Choose exactly two medication labels.", 400)
    parsed = []
    for item in medications:
        if not isinstance(item, dict) or item.get("provider") != "openfda":
            return _error("INVALID_INPUT", "Choose two valid openFDA labels.", 400)
        try:
            parsed.append(UUID(item.get("externalId")))
        except (TypeError, ValueError, AttributeError):
            return _error("INVALID_INPUT", "Choose two valid openFDA labels.", 400)
    if parsed[0] == parsed[1]:
        return _error("INVALID_INPUT", "Choose two different medication labels.", 400)
    try:
        labels = [_medication(external_id) for external_id in parsed]
    except ProviderError as error:
        return _provider_error(error)
    if any(label is None for label in labels):
        return _error("NOT_FOUND", "One or more medication labels were not found.", 404)
    return JsonResponse(check_label_pair(*[_details(label, False) for label in labels]))


@require_http_methods(["GET", "POST"])
def saved_collection(request):
    if not request.user.is_authenticated:
        return _error("AUTH_REQUIRED", "Sign in to view saved medications.", 401)
    if request.method == "GET":
        parsed = _page(request)
        if parsed is None:
            return _error("INVALID_PAGE", "Enter a valid page.", 400)
        page, size = parsed
        records = (
            SavedMedication.objects.filter(user=request.user)
            .select_related("medication")
            .order_by("-saved_at", "-pk")
        )
        total = records.count()
        data = [
            {
                **_summary(item.medication),
                "savedId": item.pk,
                "savedAt": item.saved_at.isoformat(),
                "labelEffectiveDate": item.medication.label_effective_date.isoformat()
                if item.medication.label_effective_date
                else None,
                "fetchedAt": item.medication.fetched_at.isoformat(),
                "isStale": timezone.now() - item.medication.fetched_at >= FRESH_FOR,
            }
            for item in records[(page - 1) * size : page * size]
        ]
        return JsonResponse({"data": data, "pagination": _pagination(page, size, total)})
    try:
        body = json.loads(request.body)
        external_id = (
            UUID(body.get("externalId"))
            if isinstance(body, dict) and body.get("provider") == "openfda"
            else None
        )
    except (json.JSONDecodeError, UnicodeDecodeError, TypeError, ValueError, AttributeError):
        external_id = None
    if external_id is None:
        return _error("INVALID_INPUT", "Enter a valid medication label.", 400)
    try:
        medication = _medication(external_id)
    except ProviderError as error:
        return _provider_error(error)
    if medication is None:
        return _error("NOT_FOUND", "Medication label not found.", 404)
    saved, created = SavedMedication.objects.get_or_create(user=request.user, medication=medication)
    return JsonResponse({"savedId": saved.pk, "created": created}, status=201 if created else 200)


@transaction.atomic
def _delete_saved_medication(saved):
    MedicationDose.objects.filter(
        schedule__user=saved.user,
        medication_name__iexact=saved.medication.display_name,
    ).delete()
    saved.delete()


@require_http_methods(["DELETE"])
def saved_item(request, saved_id):
    if not request.user.is_authenticated:
        return _error("AUTH_REQUIRED", "Sign in to update saved medications.", 401)
    saved = (
        SavedMedication.objects.filter(pk=saved_id, user=request.user)
        .select_related("medication")
        .first()
    )
    if saved is None:
        return _error("NOT_FOUND", "Saved medication not found.", 404)
    _delete_saved_medication(saved)
    return HttpResponse(status=204)


def authenticated_api(view):
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        if not request.user.is_authenticated:
            return JsonResponse(
                {"detail": "Authentication credentials were not provided."}, status=401
            )
        return view(request, *args, **kwargs)

    return wrapped


@require_GET
@authenticated_api
def schedule(request):
    schedule_data = serialize_account_schedule(request.user)
    saved_medications = SavedMedication.objects.filter(user=request.user).select_related(
        "medication"
    )
    labels_by_name = {
        item.medication.display_name.casefold(): _details(item.medication, True)
        for item in saved_medications
    }
    return JsonResponse(
        {
            "schedule": schedule_data,
            "interactionWarnings": schedule_interaction_warnings(schedule_data, labels_by_name),
        }
    )


def _dose_input(request, body, existing=None) -> tuple[DoseValues | None, str | None]:
    if not isinstance(body, dict):
        return None, "Enter schedule details as JSON."

    name = body.get("name", existing.medication_name if existing else "")
    if not isinstance(name, str):
        return None, "Choose a saved medication."
    name = name.strip()
    if not name or len(name) > 200:
        return None, "Choose a saved medication."
    if not SavedMedication.objects.filter(
        user=request.user, medication__display_name__iexact=name
    ).exists():
        return None, "Choose a medication from My Medication."

    day_of_week = body.get("dayOfWeek", existing.day_of_week if existing else None)
    if (
        isinstance(day_of_week, bool)
        or not isinstance(day_of_week, int)
        or not 0 <= day_of_week <= 6
    ):
        return None, "Choose a valid day."

    time_value = body.get(
        "time",
        existing.time.strftime("%H:%M") if existing else "",
    )
    try:
        parsed_time = time.fromisoformat(time_value)
    except (TypeError, ValueError):
        return None, "Enter a valid time."

    icon = body.get("icon", existing.icon if existing else MedicationDose.Icon.PILL)
    color = body.get("color", existing.color if existing else MedicationDose.Color.GREEN)
    if not isinstance(icon, str) or icon not in MedicationDose.Icon.values:
        return None, "Choose a valid medication icon."
    if not isinstance(color, str) or color not in MedicationDose.Color.values:
        return None, "Choose a valid medication color."

    recurrence_interval = body.get(
        "recurrenceInterval",
        existing.recurrence_interval if existing else 1,
    )
    if (
        isinstance(recurrence_interval, bool)
        or not isinstance(recurrence_interval, int)
        or not 1 <= recurrence_interval <= 365
    ):
        return None, "Recurrence must be between 1 and 365."
    recurrence_unit = body.get(
        "recurrenceUnit",
        existing.recurrence_unit if existing else MedicationDose.RecurrenceUnit.WEEKS,
    )
    if (
        not isinstance(recurrence_unit, str)
        or recurrence_unit not in MedicationDose.RecurrenceUnit.values
    ):
        return None, "Choose days or weeks for recurrence."

    values: DoseValues = {
        "medication_name": name,
        "day_of_week": day_of_week,
        "time": parsed_time,
        "icon": icon,
        "color": color,
        "recurrence_interval": recurrence_interval,
        "recurrence_unit": recurrence_unit,
    }
    return values, None


@require_http_methods(["POST"])
@authenticated_api
def create_schedule_dose(request):
    try:
        body = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return _error("INVALID_INPUT", "Enter schedule details as JSON.", 400)
    values, error = _dose_input(request, body)
    if error or values is None:
        return _error("INVALID_INPUT", error, 400)
    schedule = get_or_create_schedule(request.user)
    try:
        dose = MedicationDose.objects.create(
            schedule=schedule,
            with_food=False,
            category=(
                MedicationDose.Category.VITAMIN
                if values["medication_name"].casefold().startswith("vitamin")
                else MedicationDose.Category.MEDICATION
            ),
            **values,
        )
    except IntegrityError:
        return _error("DUPLICATE_DOSE", "That medication is already scheduled at that time.", 409)
    return JsonResponse({"dose": serialize_dose(dose)}, status=201)


@require_http_methods(["PATCH", "DELETE"])
@authenticated_api
def schedule_dose(request, dose_id):
    dose = get_object_or_404(MedicationDose, pk=dose_id, schedule__user=request.user)
    if request.method == "DELETE":
        dose.delete()
        return HttpResponse(status=204)
    try:
        body = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return _error("INVALID_INPUT", "Enter schedule details as JSON.", 400)
    values, error = _dose_input(request, body, dose)
    if error or values is None:
        return _error("INVALID_INPUT", error, 400)
    for field, value in values.items():
        setattr(dose, field, value)
    dose.category = (
        MedicationDose.Category.VITAMIN
        if dose.medication_name.casefold().startswith("vitamin")
        else MedicationDose.Category.MEDICATION
    )
    try:
        dose.save()
    except IntegrityError:
        return _error("DUPLICATE_DOSE", "That medication is already scheduled at that time.", 409)
    return JsonResponse({"dose": serialize_dose(dose)})


def _notification_settings_data(settings):
    return {
        "doseReminders": settings.dose_reminders,
        "vitaminReminders": settings.vitamin_reminders,
        "refillReminders": settings.refill_reminders,
    }


@require_http_methods(["GET", "PATCH"])
@authenticated_api
def notification_settings(request):
    notification_settings, _ = NotificationSettings.objects.get_or_create(user=request.user)
    if request.method == "GET":
        return JsonResponse(_notification_settings_data(notification_settings))
    try:
        body = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return _error("INVALID_INPUT", "Enter notification settings as JSON.", 400)
    if not isinstance(body, dict):
        return _error("INVALID_INPUT", "Enter notification settings as JSON.", 400)
    fields = {
        "doseReminders": "dose_reminders",
        "vitaminReminders": "vitamin_reminders",
        "refillReminders": "refill_reminders",
    }
    for key, field in fields.items():
        if key in body and not isinstance(body[key], bool):
            return _error("INVALID_INPUT", f"{key} must be a boolean.", 400)
        if key in body:
            setattr(notification_settings, field, body[key])
    notification_settings.save(update_fields=list(fields.values()))
    return JsonResponse(_notification_settings_data(notification_settings))


@require_http_methods(["GET", "POST"])
@authenticated_api
def refills(request):
    if request.method == "GET":
        return JsonResponse(
            {
                "data": [
                    {"id": item.pk, "name": item.name, "dueDate": item.due_date.isoformat()}
                    for item in RefillReminder.objects.filter(user=request.user)
                ]
            }
        )
    try:
        body = json.loads(request.body)
        name = body.get("name", "").strip() if isinstance(body, dict) else ""
        due_date = date.fromisoformat(body.get("dueDate", "")) if isinstance(body, dict) else None
    except (json.JSONDecodeError, UnicodeDecodeError, TypeError, ValueError, AttributeError):
        name, due_date = "", None
    if not name or len(name) > 200 or due_date is None:
        return _error("INVALID_INPUT", "Enter a medication name and valid refill date.", 400)
    item, created = RefillReminder.objects.get_or_create(
        user=request.user, name=name, due_date=due_date
    )
    return JsonResponse(
        {
            "id": item.pk,
            "name": item.name,
            "dueDate": item.due_date.isoformat(),
            "created": created,
        },
        status=201 if created else 200,
    )


@require_http_methods(["DELETE"])
@authenticated_api
def refill_item(request, refill_id):
    deleted, _ = RefillReminder.objects.filter(pk=refill_id, user=request.user).delete()
    return HttpResponse(status=204) if deleted else _error("NOT_FOUND", "Refill not found.", 404)
