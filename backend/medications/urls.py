from django.urls import path

from . import views

medication_patterns = [
    path("", views.search, name="medication-search"),
    path("interactions/check/", views.interaction_check, name="medication-interaction-check"),
    path("<str:provider>/<uuid:external_id>/", views.detail, name="medication-detail"),
    path("schedule/", views.schedule, name="medication-schedule"),
    path("schedule/doses/", views.create_schedule_dose, name="medication-schedule-dose-create"),
    path("schedule/doses/<int:dose_id>/", views.schedule_dose, name="medication-schedule-dose"),
]

notification_patterns = [
    path("settings/", views.notification_settings, name="notification-settings"),
    path("refills/", views.refills, name="notification-refills"),
    path("refills/<int:refill_id>/", views.refill_item, name="notification-refill-item"),
]

saved_patterns = [
    path("", views.saved_collection, name="saved-medication-collection"),
    path("<int:saved_id>/", views.saved_item, name="saved-medication-item"),
]
