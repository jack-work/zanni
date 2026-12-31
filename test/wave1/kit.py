import json
import os
import sys
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

from figchat_kit import Endpoint, draft, read_aloud, still, until, voice_on  # noqa: E402

FIXTURES = os.path.join(HERE, "fixtures")
BOX_DRAWING = "│├└─┌┐┘┬┴┼╰╭"


def fixture(name):
    with open(os.path.join(FIXTURES, name)) as fh:
        return json.load(fh)


class Report:
    def __init__(self, name):
        self.name = name
        self.failures = []
        self.notes = []

    def check(self, ok, what):
        if not ok:
            self.failures.append(what)
        return ok

    def note(self, what):
        self.notes.append(what)
        print("  " + what)

    def run(self, label, fn):
        print("- " + label)
        try:
            fn()
        except Exception as e:
            self.failures.append("%s: %s" % (label, "".join(traceback.format_exception_only(type(e), e)).strip()))

    def finish(self):
        for n in self.failures:
            print("FAIL " + n)
        print("%s: %s (%d failures)" % (self.name, "ok" if not self.failures else "FAILED", len(self.failures)))
        sys.exit(1 if self.failures else 0)


def bundle_arg():
    if len(sys.argv) < 2:
        sys.exit("usage: %s <figchat-shell bundle>" % sys.argv[0])
    return os.path.abspath(sys.argv[1])


LIST = ":is(.zr-pit, .fw-beside) .fw-days"


def open_list(pg):
    """The list of chats: a column that stands on a wide screen, elsewhere the drawer, which a tap on its knob opens whole."""
    if not pg.locator(".fw-beside, .zr-pit[role=dialog]").count():
        pg.locator(".zr-pit-knob").focus()
        pg.keyboard.press("Enter")
        pg.wait_for_selector(".zr-pit[data-snap='full']")
    elif not pg.locator(LIST).count():
        pg.locator(".fw-pit-back").first.click()
    pg.wait_for_selector(LIST)


def open_tree(pg):
    if not pg.locator(".fw-topology").count():
        open_list(pg)
        pg.locator(".fw-places [data-action='tree']").click(timeout=5000)
    pg.wait_for_selector(".fw-topology [role=treeitem]", timeout=10000)


def open_menu(pg):
    """What belongs to one chat is in the menu at its name."""
    if not pg.locator(".fw-menu").count():
        pg.locator(".fw-status-name").click()
    pg.wait_for_selector(".fw-menu")


def pull_to_half(pg):
    """Only a pull stops at half."""
    box = pg.locator(".zr-pit-knob").bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    half = pg.evaluate("innerHeight") / 2
    pg.mouse.move(x, y)
    pg.mouse.down()
    pg.mouse.move(x, (y + half) / 2, steps=5)
    pg.mouse.move(x, half, steps=5)
    pg.wait_for_timeout(250)
    pg.mouse.up()
    pg.wait_for_selector(".zr-pit[data-snap='half']")
    still(pg)
