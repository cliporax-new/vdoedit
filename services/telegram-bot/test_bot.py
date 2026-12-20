import asyncio
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from fastapi.testclient import TestClient

import app as bot
import video
from protocol import format_texts, parse_replacements


class ProtocolTests(unittest.TestCase):
    entries = [{"id": "T0001", "text": "India"}, {"id": "T0002", "text": "India"}]

    def test_only_selected_india_row_changes_to_us(self):
        text = 'VIDEO: job-a\nT0001 | "US"\nT0002 | "India"'
        self.assertEqual(parse_replacements(text, "job-a", self.entries), {"T0001": "US"})

    def test_row_order_does_not_change_identity(self):
        text = 'VIDEO: job-a\nT0002 | "India"\nT0001 | "US"'
        self.assertEqual(parse_replacements(text, "job-a", self.entries), {"T0001": "US"})

    def test_different_video_is_rejected(self):
        with self.assertRaises(ValueError):
            parse_replacements(format_texts("other-video", self.entries), "job-a", self.entries)

    def test_missing_duplicate_and_unknown_rows_are_rejected(self):
        for rows in ['T0001 | "US"', 'T0001 | "US"\nT0001 | "India"', 'T0001 | "US"\nT9999 | "India"']:
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                parse_replacements("VIDEO: job-a\n" + rows, "job-a", self.entries)

    def test_unmodified_list_has_no_render_changes(self):
        self.assertEqual(parse_replacements(format_texts("job-a", self.entries), "job-a", self.entries), {})


class BotFlowTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root_patch = patch.object(bot, "ROOT", Path(self.temp.name))
        self.root_patch.start()
        self.env_patch = patch.dict(os.environ, {"BOT_ALLOWED_USER_IDS": "101,202"})
        self.env_patch.start()
        with bot.db() as con:
            con.execute("INSERT INTO jobs (id,owner,file_id,state,entries,created) VALUES (?,?,?,?,?,?)", ("job-a", 101, "video-id", "ready", json.dumps(ProtocolTests.entries), 100))

    def tearDown(self):
        self.root_patch.stop()
        self.env_patch.stop()
        self.temp.cleanup()

    def update(self, owner, text, update_id=1):
        return bot.Update.model_validate({"update_id": update_id, "message": {"chat": {"id": owner, "type": "private"}, "from": {"id": owner}, "text": text}})

    def test_pasting_edits_automatically_queues_render(self):
        with patch.object(bot, "tell", AsyncMock()):
            asyncio.run(bot.receive(self.update(101, 'VIDEO: job-a\nT0001 | "US"\nT0002 | "India"')))
        job = bot.latest(101)
        self.assertEqual(job["state"], "render_queued")
        self.assertEqual(json.loads(job["replacements"]), {"T0001": "US"})

    def test_other_user_cannot_edit_job(self):
        with patch.object(bot, "tell", AsyncMock()):
            asyncio.run(bot.receive(self.update(202, 'VIDEO: job-a\nT0001 | "US"\nT0002 | "India"')))
        self.assertEqual(bot.latest(101)["state"], "ready")

    def test_repeated_update_does_not_repeat_action(self):
        with patch.object(bot, "tell", AsyncMock()) as tell:
            update = self.update(101, 'VIDEO: job-a\nT0001 | "US"\nT0002 | "India"')
            asyncio.run(bot.receive(update))
            asyncio.run(bot.receive(update))
            self.assertEqual(tell.await_count, 1)

    def test_cancel_changes_only_own_job(self):
        with patch.object(bot, "tell", AsyncMock()):
            asyncio.run(bot.receive(self.update(202, "/cancel")))
            self.assertEqual(bot.latest(101)["state"], "ready")
            asyncio.run(bot.receive(self.update(101, "/cancel", 2)))
            self.assertIsNone(bot.latest(101))

    def test_unsigned_webhook_is_denied(self):
        with patch.object(bot, "webhook_secret", return_value="test-only-header"), patch.object(bot, "credentials"):
            with TestClient(bot.app) as client:
                response = client.post("/telegram/webhook", json={"update_id": 1})
            self.assertEqual(response.status_code, 401)


class RenderTests(unittest.TestCase):
    def test_real_ocr_finds_india_and_rendered_frame_reads_us(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / "source.mp4"
            writer = cv2.VideoWriter(str(source), cv2.VideoWriter_fourcc(*"mp4v"), 10, (640, 480))
            font = ImageFont.truetype(video.FONT, 36)
            image = Image.new("RGB", (640, 480), (245, 245, 245))
            draw = ImageDraw.Draw(image)
            draw.text((100, 60), "Country", font=font, fill=(20, 20, 20))
            draw.text((100, 130), "India", font=font, fill=(20, 20, 20))
            frame = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR)
            for _ in range(10):
                writer.write(frame)
            writer.release()
            entries = video.analyze(source, root)
            selected = next(e for e in entries if e["text"] == "India")
            output = video.render(source, root, entries, {selected["id"]: "US"})
            cap = cv2.VideoCapture(str(output))
            ok, edited = cap.read()
            cap.release()
            self.assertTrue(ok)
            lines = [b["text"] for b in video.line_boxes(edited)]
            # Tesseract reads the visibly uppercase US glyphs as "us" on this fixture.
            self.assertIn("us", [line.casefold() for line in lines])
            self.assertNotIn("India", lines)
            self.assertIn("Country", lines)

    def test_scrolling_us_stays_at_selected_india_and_audio_is_retained(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            silent, source = root / "input.mp4", root / "source.mp4"
            writer = cv2.VideoWriter(str(silent), cv2.VideoWriter_fourcc(*"mp4v"), 10, (640, 480))
            font_path = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
            font = ImageFont.truetype(font_path, 28)
            boxes = []
            for i in range(30):
                image = Image.new("RGB", (640, 480), (25, 32, 40))
                draw = ImageDraw.Draw(image)
                y = 100 + (i % 10) * 6
                draw.text((110, y - 40), "Country", font=font, fill=(235, 240, 245))
                draw.text((120, y), "India", font=font, fill=(235, 240, 245))
                draw.text((110, 340), "Office", font=font, fill=(235, 240, 245))
                draw.text((120, 380), "India", font=font, fill=(235, 240, 245))
                frame = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR)
                writer.write(frame)
                bbox = draw.textbbox((120, y), "India", font=font)
                boxes.append({"text": "India", "x": bbox[0], "y": bbox[1], "w": bbox[2]-bbox[0], "h": bbox[3]-bbox[1]})
            writer.release()
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(silent), "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-c:v", "copy", "-c:a", "aac", str(source)], check=True, capture_output=True)
            cap = cv2.VideoCapture(str(source))
            ok, frame = cap.read()
            cap.release()
            self.assertTrue(ok)
            box = boxes[0]
            left, top = box["x"]-40, box["y"]-30
            template = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)[top:box["y"]+box["h"]+20, left:box["x"]+box["w"]+40]
            cv2.imwrite(str(root / "T0001.png"), template)
            entry = {**box, "id": "T0001", "template": "T0001.png", "left": left, "top": top, "dx": 40, "dy": 30}
            with patch.object(video, "FONT", font_path):
                output = video.render(source, root, [entry], {"T0001": "US"})
            metadata = video.probe(output)
            self.assertTrue(any(s["codec_type"] == "audio" for s in metadata["streams"]))
            self.assertAlmostEqual(float(metadata["format"]["duration"]), 3, delta=.15)
            before, after = cv2.VideoCapture(str(source)), cv2.VideoCapture(str(output))
            changes = []
            for i in range(30):
                _, old = before.read()
                _, new = after.read()
                y = boxes[i]["y"]
                selected_diff = float(np.mean(np.abs(old[y:y+22, 120:190].astype(float)-new[y:y+22,120:190].astype(float))))
                other_diff = float(np.mean(np.abs(old[380:415, 120:190].astype(float)-new[380:415,120:190].astype(float))))
                changes.append(selected_diff)
                self.assertLess(other_diff, 5, "Another India occurrence must not change")
            before.release()
            after.release()
            self.assertGreater(min(changes), 10, "US must replace India before and after scrolling")

    def test_ambiguous_identical_visual_context_is_not_replaced(self):
        rng = np.random.default_rng(3)
        template = rng.integers(0, 255, (20, 80), dtype=np.uint8)
        frame = np.zeros((200, 200), dtype=np.uint8)
        frame[20:40, 50:130] = template
        frame[120:140, 50:130] = template
        self.assertIsNone(video.locate(frame, template, 50))


if __name__ == "__main__":
    unittest.main()

class HostingModeTests(unittest.TestCase):
    def test_public_mode_allows_any_user(self):
        with patch.dict(os.environ, {"BOT_PUBLIC": "1", "BOT_ALLOWED_USER_IDS": ""}):
            self.assertTrue(bot.is_allowed(999))

    def test_private_mode_denies_unlisted_user(self):
        with patch.dict(os.environ, {"BOT_PUBLIC": "", "BOT_ALLOWED_USER_IDS": "101"}):
            self.assertFalse(bot.is_allowed(999))
            self.assertTrue(bot.is_allowed(101))

    def test_direct_token_uses_telegram_api(self):
        with patch.dict(os.environ, {"TELEGRAM_BOT_TOKEN": "123:abc"}):
            self.assertEqual(bot.endpoint("api", "getMe"), ("https://api.telegram.org/bot123:abc/getMe", {}))
            self.assertEqual(bot.endpoint("file", "v/a.mp4")[0], "https://api.telegram.org/file/bot123:abc/v/a.mp4")
