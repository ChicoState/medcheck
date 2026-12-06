"""Conservative interaction screening against normalized product-label text."""

import re

DISCLAIMER = (
    "This checks only the interaction text in the two retrieved product labels. "
    "An empty result does not prove that the products are safe to combine. "
    "Ask a pharmacist or healthcare professional before using them together."
)


def schedule_interaction_warnings(schedule, labels_by_name):
    """Return symmetric, occurrence-level warnings for same-day dose pairs.

    The schedule already contains only the account's saved medications. A
    24-hour same-day window means every pair in one organizer compartment is
    screened, while the returned occurrence keys keep the UI warning attached
    to the correct expanded dose.
    """
    warnings = []
    checked_pairs = {}
    for day_index, (day_name, doses) in enumerate(schedule.items()):
        for left_index, left in enumerate(doses):
            left_label = labels_by_name.get(left["name"].casefold())
            if left_label is None:
                continue
            for right in doses[left_index + 1 :]:
                right_label = labels_by_name.get(right["name"].casefold())
                if right_label is None:
                    continue
                pair_key = tuple(sorted((left["name"].casefold(), right["name"].casefold())))
                if pair_key not in checked_pairs:
                    checked_pairs[pair_key] = check_label_pair(left_label, right_label)
                result = checked_pairs[pair_key]
                if not result["findings"]:
                    continue
                finding = result["findings"][0]
                common = {
                    "day": day_name,
                    "findings": result["findings"],
                    "disclaimer": result["disclaimer"],
                }
                warnings.extend(
                    [
                        {
                            **common,
                            "occurrenceKey": f"{left['id']}:{day_index}",
                            "medicationName": left["name"],
                            "otherMedicationName": right["name"],
                            "otherTime": right["time"],
                            "matchedTerm": finding["matchedTerm"],
                        },
                        {
                            **common,
                            "occurrenceKey": f"{right['id']}:{day_index}",
                            "medicationName": right["name"],
                            "otherMedicationName": left["name"],
                            "otherTime": left["time"],
                            "matchedTerm": finding["matchedTerm"],
                        },
                    ]
                )
    return warnings


def _clean_term(value):
    value = re.sub(r"\s+", " ", value.casefold()).strip(" .,;:-")
    value = re.sub(r"\s+(?:usp|hcl|hydrochloride|sodium|calcium)\b.*$", "", value)
    value = re.sub(r"\s+\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|%)\b.*$", "", value)
    return value.strip(" .,;:-")


def interaction_terms(label):
    values = [label.get("genericName"), *label.get("brandNames", [])]
    values.extend(label.get("activeIngredients", []))
    return {
        term
        for value in values
        if isinstance(value, str)
        for term in [_clean_term(value)]
        if len(term) >= 3
    }


def _interaction_text(label):
    return "\n\n".join(
        section["text"]
        for section in label.get("sections", [])
        if section.get("key") == "drug_interactions" and isinstance(section.get("text"), str)
    )


def _findings(source, target):
    text = _interaction_text(source)
    folded = text.casefold()
    findings = []
    for term in sorted(interaction_terms(target), key=lambda value: (-len(value), value)):
        if re.search(rf"(?<!\w){re.escape(term)}(?!\w)", folded):
            findings.append(
                {
                    "sourceMedication": source["displayName"],
                    "targetMedication": target["displayName"],
                    "matchedTerm": term,
                    "text": text,
                    "sourceUrl": source["sourceUrl"],
                    "labelEffectiveDate": source.get("labelEffectiveDate"),
                    "datasetUpdatedAt": source.get("datasetUpdatedAt"),
                }
            )
            break
    return findings


def check_label_pair(first, second):
    findings = _findings(first, second) + _findings(second, first)
    return {
        "status": "label_match" if findings else "no_label_match",
        "medications": [
            {
                "displayName": label["displayName"],
                "genericName": label.get("genericName"),
                "brandNames": label.get("brandNames", []),
                "activeIngredients": label.get("activeIngredients", []),
                "sourceUrl": label["sourceUrl"],
                "labelEffectiveDate": label.get("labelEffectiveDate"),
                "datasetUpdatedAt": label.get("datasetUpdatedAt"),
            }
            for label in (first, second)
        ],
        "findings": findings,
        "disclaimer": DISCLAIMER,
    }
