import unittest
from pathlib import Path
from text_size import replacement_font


class TextSizeTests(unittest.TestCase):
    def test_long_word_keeps_source_height_and_capitals_cannot_enlarge_it(self):
        path = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
        if not Path(path).exists():
            self.fail("Required test font is missing")
        font = replacement_font(path, "India", "Indonesia", 20, 500)
        bounds = font.getbbox("Indonesia")
        self.assertGreaterEqual(bounds[3] - bounds[1], 19)
        self.assertLessEqual(bounds[3] - bounds[1], 20)
        font = replacement_font(path, "usa", "USA", 20, 500)
        bounds = font.getbbox("USA")
        self.assertLessEqual(bounds[3] - bounds[1], 20)

    def test_descenders_do_not_shrink_the_replacement(self):
        path = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
        if not Path(path).exists():
            self.fail("Required test font is missing")
        same = replacement_font(path, "United States", "United", 20, 500)
        font = replacement_font(path, "United States", "testing demo", 20, 500)
        self.assertEqual(font.size, same.size)


if __name__ == "__main__":
    unittest.main()