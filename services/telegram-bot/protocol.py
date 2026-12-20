"""Stable copy/paste protocol: users edit values, never coordinates or row IDs."""
import json
import re


def format_texts(job_id, entries):
    lines = [f"VIDEO: {job_id}"]
    lines += [f'{e["id"]} | {json.dumps(e["text"], ensure_ascii=False)}' for e in entries]
    return "\n".join(lines)


def parse_replacements(text, job_id, entries):
    lines = text.strip().splitlines()
    if not lines or lines[0].strip() != f"VIDEO: {job_id}":
        raise ValueError("Keep the VIDEO line of this video; do not send an old list.")
    expected = {e["id"]: e["text"] for e in entries}
    values = {}
    for line in lines[1:]:
        match = re.fullmatch(r'(T\d{4})\s*\|\s*(.*)', line.strip())
        if not match or match[1] not in expected or match[1] in values:
            raise ValueError("Numbers were changed or duplicated; get the full list with /texts.")
        try:
            value = json.loads(match[2])
        except json.JSONDecodeError as exc:
            raise ValueError('Keep double quotes around the text, like T0001 | "US".') from exc
        if not isinstance(value, str) or len(value) > 500:
            raise ValueError("Keep each text under 500 characters.")
        values[match[1]] = value
    if set(values) != set(expected):
        raise ValueError("Send the full list; do not remove any numbered line.")
    return {key: value for key, value in values.items() if value != expected[key]}