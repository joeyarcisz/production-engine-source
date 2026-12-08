"""Generate the original, fillable Marketplace PDFs (requires reportlab).

Run: python3 scripts/generate-marketplace-templates.py [output-directory]
Check: python3 scripts/generate-marketplace-templates.py --check [output-directory]
Upload the reviewed PDFs to the private keys in lib/marketplace/downloads.ts.
Do not commit the generated files or put them in public/.
"""

import sys
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter, landscape
from reportlab.pdfgen.canvas import Canvas


INK = colors.HexColor("#171717")
MUTED = colors.HexColor("#535353")
RULE = colors.HexColor("#C7C7C7")
WHITE = colors.white
CHECK = "--check" in sys.argv
ARGS = [arg for arg in sys.argv[1:] if arg != "--check"]
OUT = Path(ARGS[0]) if ARGS else Path("output/pdf")
OUT.mkdir(parents=True, exist_ok=True)


def pdf(slug, title, size=letter):
    c = Canvas(str(OUT / f"{slug}.pdf"), pagesize=size, invariant=1)
    c.setTitle(f"{title} | Production Engine")
    c.setAuthor("Production Engine")
    c.setSubject("Free fillable and printable production template")
    return c


def text(c, x, y, value, size=9, bold=False, color=INK):
    c.setFillColor(color)
    c.setFont("Helvetica-Bold" if bold else "Helvetica", size)
    c.drawString(x, y, value)


def line(c, x, y, end):
    c.setStrokeColor(RULE)
    c.setLineWidth(0.45)
    c.line(x, y, end, y)


def header(c, title, subtitle, page, pages, size=letter):
    w, h = size
    text(c, 36, h - 34, "PRODUCTION ENGINE", 9, True)
    c.setFont("Helvetica", 8)
    c.drawRightString(w - 36, h - 34, "PRODUCTION-ENGINE.COM")
    line(c, 36, h - 44, w - 36)
    text(c, 36, h - 78, title, 28, True)
    text(c, 36, h - 96, subtitle, 9, color=MUTED)
    line(c, 36, 32, w - 36)
    text(c, 36, 19, "FREE TEMPLATE  /  V1.0  /  Fill in a PDF reader or print and write.", 7, color=MUTED)
    c.setFont("Helvetica", 7)
    c.drawRightString(w - 36, 19, f"{page} / {pages}")


def field(c, name, x, y, width, height=20, multiline=False, size=9):
    """A real AcroForm field; y is its lower edge, in PDF points."""
    assert x >= 36 and y >= 40 and width > 0 and height >= 12, name
    assert x + width <= c._pagesize[0] - 36, name
    c.acroForm.textfield(
        name=name, tooltip=name.replace("_", " "), x=x, y=y,
        width=width, height=height, fontName="Helvetica", fontSize=size,
        borderWidth=0, fillColor=WHITE, textColor=INK,
        forceBorder=False, fieldFlags="multiline" if multiline else "",
        maxlen=2000 if multiline else 200,
    )


def labeled(c, name, label, x, top, width, height=20):
    text(c, x, top, label.upper(), 7, True, MUTED)
    field(c, name, x, top - height - 6, width, height)
    line(c, x, top - height - 8, x + width)


def section(c, y, label):
    text(c, 36, y, label.upper(), 9, True)
    line(c, 36, y - 8, c._pagesize[0] - 36)


def table(c, name, y, widths, labels, rows, rowheight=27):
    assert sum(widths) == c._pagesize[0] - 72, name
    x = 36
    c.setFillColor(colors.HexColor("#F0F0F0"))
    c.rect(36, y - 20, sum(widths), 20, fill=1, stroke=0)
    for width, label in zip(widths, labels):
        text(c, x + 5, y - 13, label, 7, True)
        x += width
    for row in range(rows):
        bottom = y - 20 - (row + 1) * rowheight
        x = 36
        for col, width in enumerate(widths):
            field(c, f"{name}_{row + 1}_{col + 1}", x + 3, bottom + 3,
                  width - 6, rowheight - 6, multiline=True, size=8)
            if col:
                c.setStrokeColor(RULE)
                c.setLineWidth(0.35)
                c.line(x, bottom, x, bottom + rowheight)
            x += width
        line(c, 36, bottom, 36 + sum(widths))
    return y - 20 - rows * rowheight


def notes(c, name, label, y, height, width=540):
    text(c, 36, y, label.upper(), 7, True, MUTED)
    field(c, name, 36, y - height - 7, width, height, multiline=True)
    line(c, 36, y - height - 9, 36 + width)


def call_sheet():
    c = pdf("call-sheet", "Call sheet")
    header(c, "CALL SHEET", "Daily plan and essential contacts. Confirm every time and address before distribution.", 1, 2)
    labeled(c, "project", "Production / project", 36, 670, 300)
    labeled(c, "date", "Shoot date", 354, 670, 108)
    labeled(c, "day", "Day / of", 480, 670, 96)
    labeled(c, "general_call", "General crew call", 36, 622, 165)
    labeled(c, "first_shot", "First shot", 219, 622, 165)
    labeled(c, "target_wrap", "Target wrap", 402, 622, 174)
    labeled(c, "producer", "Producer / phone", 36, 574, 261)
    labeled(c, "director", "Director / phone", 315, 574, 261)
    section(c, 520, "Locations and emergency")
    labeled(c, "location", "Shoot location / full address", 36, 494, 540)
    labeled(c, "parking", "Parking / basecamp / access", 36, 450, 540)
    labeled(c, "hospital", "Nearest emergency department / address", 36, 406, 354)
    labeled(c, "emergency_phone", "Emergency number", 408, 406, 168)
    labeled(c, "weather", "Weather / temperature / rain", 36, 362, 261)
    labeled(c, "sun", "Sunrise / sunset (local)", 315, 362, 261)
    section(c, 309, "Day schedule")
    table(c, "schedule", 290, [60, 275, 125, 80],
          ["TIME", "SCENE / ACTIVITY", "LOCATION", "NOTES"], 5, 27)
    notes(c, "safety", "Safety / weather / access instructions", 118, 45)
    text(c, 36, 45, "Verify hospital access, emergency numbers and local conditions. Page 2 carries individual calls and contacts.", 7, color=MUTED)
    c.showPage()
    header(c, "CALLS & CONTACTS", "Use individual call times where they differ from the general crew call.", 2, 2)
    labeled(c, "project_contacts", "Production / project", 36, 670, 354)
    labeled(c, "date_contacts", "Shoot date", 408, 670, 168)
    section(c, 615, "Cast / talent")
    table(c, "cast", 596, [150, 130, 70, 70, 120],
          ["NAME", "ROLE", "REPORT", "READY", "PHONE / NOTES"], 5, 28)
    section(c, 409, "Crew")
    table(c, "crew", 390, [155, 145, 70, 170],
          ["NAME", "DEPARTMENT / ROLE", "CALL", "PHONE / NOTES"], 7, 27)
    notes(c, "special_calls", "Wardrobe / HMU / transport / special instructions", 158, 65)
    text(c, 36, 58, "Review with the production team before sending. Share only with people who need these contact details.", 7, color=MUTED)
    c.save()


def budget():
    c = pdf("budget-top-sheet", "Budget top sheet")
    header(c, "BUDGET TOP SHEET", "Manual summary. Enter totals from your detailed budget; this PDF does not calculate.", 1, 1)
    labeled(c, "project", "Production / project", 36, 670, 330)
    labeled(c, "revision", "Date / revision", 384, 670, 192)
    labeled(c, "prepared", "Prepared by", 36, 624, 261)
    labeled(c, "currency", "Currency", 315, 624, 92)
    labeled(c, "shoot_days", "Shoot days", 425, 624, 151)
    text(c, 36, 570, "Variance = actual minus estimate. Positive variance means over budget.", 8, color=MUTED)
    widths = [255, 95, 95, 95]
    top = 551
    c.setFillColor(colors.HexColor("#F0F0F0"))
    c.rect(36, top - 23, 540, 23, fill=1, stroke=0)
    x = 36
    for w, name in zip(widths, ["COST CATEGORY", "ESTIMATE", "ACTUAL", "VARIANCE"]):
        text(c, x + 5, top - 15, name, 7, True)
        x += w
    categories = ["Development / pre-production", "Producer / director", "Production crew", "Cast / talent", "Payroll / fringes", "Camera / lighting / grip", "Art / wardrobe / HMU", "Locations / permits", "Travel / transport", "Meals / craft service", "Media / data / storage", "Editing / post-production", "Music / licensing", "Insurance / other"]
    bottom = top - 23
    for row, label in enumerate(categories):
        bottom -= 23
        text(c, 41, bottom + 8, label, 8)
        for col in range(3):
            field(c, f"cost_{row + 1}_{col + 1}", 294 + 95 * col, bottom + 3, 89, 17, size=8)
        line(c, 36, bottom, 576)
    for row, label in enumerate(["Production subtotal", "Contingency (amount)", "Production fee (amount)", "Applicable tax (amount)", "TOTAL"]):
        bottom -= 23
        text(c, 41, bottom + 8, label, 8, bold=True)
        for col in range(3):
            field(c, f"summary_{row + 1}_{col + 1}", 294 + 95 * col, bottom + 3, 89, 17, size=8)
        line(c, 36, bottom, 576)
    notes(c, "assumptions", "Assumptions / exclusions / fee and tax basis", 78, 20)
    c.save()


def shots():
    size = landscape(letter)
    c = pdf("shot-list", "Shot list", size)
    header(c, "SHOT LIST", "One setup per row. Duplicate this sheet for additional setups or scenes.", 1, 1, size)
    labeled(c, "project", "Production / project", 36, 490, 330)
    labeled(c, "date", "Shoot date", 384, 490, 174)
    labeled(c, "page", "Sheet / of", 576, 490, 180)
    labeled(c, "director", "Director", 36, 445, 225)
    labeled(c, "dp", "Director of photography", 279, 445, 225)
    labeled(c, "scene_location", "Scene / location", 522, 445, 234)
    table(c, "shot", 391, [34, 40, 227, 48, 44, 65, 36, 192, 34],
          ["SHOT", "SCENE", "ACTION / FRAMING", "SIZE", "LENS", "MOVEMENT", "FPS", "LIGHT / AUDIO / NOTES", "DONE"], 8, 32)
    notes(c, "priorities", "Must-have shots / continuity / production notes", 93, 34, 720)
    c.save()


def check_templates():
    """Check canonical fields, printable widgets, page bounds and a save cycle."""
    from io import BytesIO
    from pypdf import PdfReader, PdfWriter

    for slug, pages in [("call-sheet", 2), ("budget-top-sheet", 1), ("shot-list", 1)]:
        reader = PdfReader(OUT / f"{slug}.pdf")
        fields = reader.get_fields()
        assert len(reader.pages) == pages and fields, slug
        widgets = []
        for page in reader.pages:
            w, h = float(page.mediabox.width), float(page.mediabox.height)
            for ref in page["/Annots"]:
                widget = ref.get_object()
                rect = list(map(float, widget["/Rect"]))
                assert 36 <= rect[0] < rect[2] <= w - 36, (slug, rect)
                assert 40 <= rect[1] < rect[3] <= h - 36, (slug, rect)
                assert int(widget["/F"]) & 4, (slug, "field does not print")
                assert not widget.get("/V"), (slug, "template is not blank")
                widgets.append(str(widget["/T"]))
        assert len(widgets) == len(set(widgets)), (slug, "duplicate field name")
        assert set(widgets) == set(fields), (slug, "field tree does not match widgets")
        writer = PdfWriter()
        writer.clone_document_from_reader(reader)
        values = {name: "TEST" for name in fields}
        writer.update_page_form_field_values(None, values, auto_regenerate=False)
        stream = BytesIO()
        writer.write(stream)
        result = PdfReader(stream)
        assert all(result.get_fields()[name]["/V"] == value for name, value in values.items()), slug
        for page in result.pages:
            for ref in page["/Annots"]:
                widget = ref.get_object()
                assert widget["/V"] == "TEST" and widget["/AP"]["/N"].get_data(), slug
        print(f"{slug}: {pages} pages, {len(fields)} fields, bounds/print/fill/save checks passed")


if __name__ == "__main__":
    if CHECK:
        check_templates()
    else:
        call_sheet()
        budget()
        shots()
        for slug in ["call-sheet", "budget-top-sheet", "shot-list"]:
            print(OUT / f"{slug}.pdf")
