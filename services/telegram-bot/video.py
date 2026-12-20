"""Native video processing, exclusively for the separately hosted Docker service."""
import json
import subprocess
from pathlib import Path

import cv2
import numpy as np
import pytesseract
from PIL import Image, ImageDraw, ImageFont

MAX_SECONDS = 60
MAX_PIXELS = 1920 * 1080
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"


def probe(path):
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)],
        check=True, capture_output=True, timeout=30,
    )
    data = json.loads(result.stdout)
    video = next((s for s in data["streams"] if s["codec_type"] == "video"), None)
    if not video:
        raise ValueError("No video found in this file.")
    duration = float(data["format"].get("duration", 0))
    if duration <= 0 or duration > MAX_SECONDS:
        raise ValueError("Send videos up to 60 seconds for now.")
    if video["width"] * video["height"] > MAX_PIXELS:
        raise ValueError("Keep videos up to 1080p.")
    return data


def line_boxes(frame):
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    # Enlarging small labels improves OCR; coordinates are mapped back to the source.
    factor = 1.5
    image = cv2.resize(rgb, None, fx=factor, fy=factor)
    data = pytesseract.image_to_data(image, lang="eng+hin", config="--psm 11", output_type=pytesseract.Output.DICT)
    groups = {}
    for i, text in enumerate(data["text"]):
        if not text.strip() or float(data["conf"][i]) < 35:
            continue
        key = (data["block_num"][i], data["par_num"][i], data["line_num"][i])
        groups.setdefault(key, []).append(i)
    for indices in groups.values():
        x = int(min(data["left"][i] for i in indices) / factor)
        y = int(min(data["top"][i] for i in indices) / factor)
        right = int(max(data["left"][i] + data["width"][i] for i in indices) / factor)
        bottom = int(max(data["top"][i] + data["height"][i] for i in indices) / factor)
        yield {"text": " ".join(data["text"][i] for i in indices), "x": x, "y": y, "w": right - x, "h": bottom - y}


def similarity(a, b):
    if a.shape != b.shape:
        return 1.0
    return float(np.mean(np.abs(a.astype(float) - b.astype(float))) / 255)


def analyze(path, folder, cancelled=lambda: False):
    probe(path)
    cap = cv2.VideoCapture(str(path))
    entries = []
    try:
        fps = cap.get(cv2.CAP_PROP_FPS) or 30
        stride = max(1, round(fps / 4))
        index = 0
        while True:
            if cancelled():
                raise InterruptedError()
            ok, frame = cap.read()
            if not ok:
                break
            if index % stride == 0:
                gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
                H, W = gray.shape
                for box in line_boxes(frame):
                    if box["w"] < 2 or box["h"] < 2:
                        continue
                    padx, pady = max(12, box["h"] * 2), max(6, box["h"])
                    left, top = max(0, box["x"] - padx), max(0, box["y"] - pady)
                    right = min(W, box["x"] + box["w"] + padx)
                    bottom = min(H, box["y"] + box["h"] + pady)
                    template = gray[top:bottom, left:right]
                    # Same words in a different column/context get DIFFERENT IDs.
                    existing = next((e for e in entries if e["text"] == box["text"]
                                     and abs(e["x"] - box["x"]) <= 5
                                     and similarity(cv2.imread(str(folder / e["template"]), 0), template) < .035), None)
                    if existing:
                        continue
                    if len(entries) >= 500:
                        raise ValueError("Too much text found; send the video in smaller parts.")
                    row_id = f"T{len(entries) + 1:04d}"
                    name = f"{row_id}.png"
                    if not cv2.imwrite(str(folder / name), template):
                        raise ValueError("The video could not be stored securely.")
                    entries.append({**box, "id": row_id, "template": name, "left": left, "top": top,
                                    "dx": box["x"] - left, "dy": box["y"] - top, "time": index / fps})
            index += 1
    finally:
        cap.release()
    return entries


def locate(gray, template, left):
    """Search the source column, requiring a unique, high-confidence visual match."""
    h, w = template.shape
    H, W = gray.shape
    x0, x1 = max(0, left - 10), min(W, left + w + 10)
    if h > H or x1 - x0 < w or np.std(template) < 5:
        return None
    scores = cv2.matchTemplate(gray[:, x0:x1], template, cv2.TM_SQDIFF_NORMED)
    best, _, at, _ = cv2.minMaxLoc(scores)
    if best > .025:
        return None
    # Don't pick an arbitrary occurrence when two identical contexts exist.
    other = scores.copy()
    x, y = at
    other[max(0, y - h // 2): y + h // 2 + 1, :] = 1
    if float(other.min()) < best + .004:
        return None
    return x + x0, y


def replace(frame, original, entry, position, value):
    H, W = frame.shape[:2]
    x, y = position[0] + entry["dx"], position[1] + entry["dy"]
    w, h = entry["w"], entry["h"]
    pad = 2
    x0, y0, x1, y1 = max(0, x - pad), max(0, y - pad), min(W, x + w + pad), min(H, y + h + pad)
    region = original[y0:y1, x0:x1]
    if region.size == 0:
        return
    edge = np.concatenate([region[0], region[-1], region[:, 0], region[:, -1]])
    bg = np.median(edge, axis=0)
    diffs = np.linalg.norm(region.astype(float) - bg, axis=2)
    fg = region.reshape(-1, 3)[int(diffs.argmax())]
    mask = np.zeros((H, W), np.uint8)
    mask[y0:y1, x0:x1] = 255
    healed = cv2.inpaint(original, mask, 3, cv2.INPAINT_TELEA)
    frame[y0:y1, x0:x1] = healed[y0:y1, x0:x1]
    if not value:
        return
    from text_size import replacement_font, source_baseline
    source = entry.get("text", value)
    font = replacement_font(FONT, source, value, h, max(1, W - x - 2))
    image = Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
    draw = ImageDraw.Draw(image)
    draw.text((x, source_baseline(FONT, source, font, y, h)), value, anchor="ls",
              font=font, fill=tuple(int(c) for c in fg[::-1]))
    frame[:] = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR)


def render(path, folder, entries, replacements, cancelled=lambda: False):
    cap = cv2.VideoCapture(str(path))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    if fps > 60 or W < 2 or H < 2:
        cap.release()
        raise ValueError("Keep videos up to 60 fps.")
    silent, output = folder / "silent.mp4", folder / "edited.mp4"
    writer = cv2.VideoWriter(str(silent), cv2.VideoWriter_fourcc(*"mp4v"), fps, (W, H))
    if not writer.isOpened():
        cap.release()
        raise ValueError("The video could not be created.")
    items = [(e, cv2.imread(str(folder / e["template"]), 0)) for e in entries if e["id"] in replacements]
    hits = {e["id"]: 0 for e, _ in items}
    try:
        while True:
            if cancelled():
                raise InterruptedError()
            ok, original = cap.read()
            if not ok:
                break
            frame = original.copy()
            gray = cv2.cvtColor(original, cv2.COLOR_BGR2GRAY)
            for entry, template in items:
                position = locate(gray, template, entry["left"])
                if position is not None:
                    replace(frame, original, entry, position, replacements[entry["id"]])
                    hits[entry["id"]] += 1
            writer.write(frame)
    finally:
        cap.release()
        writer.release()
    if any(count == 0 for count in hits.values()):
        raise ValueError("The right spot for some changed text was not found; no edit was applied in the wrong place.")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(silent), "-i", str(path),
                    "-map", "0:v:0", "-map", "1:a?", "-c:v", "libx264", "-preset", "fast",
                    "-crf", "18", "-pix_fmt", "yuv420p", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                    "-c:a", "aac", "-movflags", "+faststart", str(output)],
                   check=True, capture_output=True, timeout=300)
    silent.unlink(missing_ok=True)
    return output