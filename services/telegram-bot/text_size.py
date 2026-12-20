from PIL import ImageFont


def replacement_font(path, original, value, ink_height, available_width):
    """Keep source letter size; cap only height above the baseline, shrink only at the frame edge."""
    reference = ImageFont.truetype(path, 100)
    bounds = reference.getbbox(original or value)
    size = max(1, round(100 * ink_height / max(1, bounds[3] - bounds[1])))
    font = ImageFont.truetype(path, size)
    source_ascent = -font.getbbox(original or value, anchor="ls")[1]
    while size > 1:
        font = ImageFont.truetype(path, size)
        ascent = -font.getbbox(value, anchor="ls")[1]
        # Descenders (g, p, y) may hang below the baseline like in the recording.
        if ascent <= source_ascent + 1 and font.getlength(value) <= available_width:
            return font
        size -= 1
    return font


def source_baseline(path, original, font, top, ink_height):
    """Baseline of the original word inside its ink box at the replacement font size."""
    left, t, right, b = font.getbbox(original, anchor="ls")
    total = max(1, b - t)
    return top + ink_height * (-t) / total
