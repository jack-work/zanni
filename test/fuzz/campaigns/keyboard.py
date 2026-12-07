from engine import Campaign, Failure

COMMANDS = ["ls", "help", "set mantra fuzz", "unset mantra", "fork :1", "nonsense verb", "", "l", "se"]
COMPOSER_KEYS = ["Enter", "Shift+Enter", "Escape", "Tab", "Shift+Tab", "Backspace", "ArrowUp", "ArrowDown", "Control+a", "Home", "End"]
TREE_KEYS = ["j", "k", "d", "u", "e", "Control+e", "Control+y", "Control+n", "Control+p", "g", "G", "Home", "End", "l", "h", "ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "PageDown", "PageUp", "/", "?", "Enter", "c", "Escape", "Tab"]
FIND_KEYS = ["ArrowDown", "ArrowUp", "Control+n", "Control+p", "Tab", "Enter", "Escape", "Backspace"]
WORDS = ["jkG/", "ma", "c0ffee", "x", ":", "help"]

FACTS = """() => {
  const a = document.activeElement;
  const modal = [...document.querySelectorAll('[aria-modal="true"]')].filter((d) => d.getClientRects().length);
  const trees = [...document.querySelectorAll('.zr-tree')].filter((t) => t.getClientRects().length);
  const bad = [];
  for (const t of trees) {
    const id = t.getAttribute('aria-activedescendant');
    if (id && !document.getElementById(id)) bad.push(id);
  }
  const i = document.querySelector('.zr-input');
  const pit = document.querySelector('.zr-pit');
  return { hash: location.hash, modal: modal.length, inModal: modal.some((d) => d.contains(a)), body: !a || a === document.body,
           command: !!document.querySelector('.zr-composer[data-mode="command"]'), find: !!document.querySelector('.zr-tree-find input'),
           snap: pit ? pit.dataset.snap : null, docked: !!(pit && pit.hasAttribute('data-docked')),
           value: i ? i.value : null, sel: i ? [i.selectionStart, i.selectionEnd] : null, inInput: a === i, trees: trees.length, staleCursor: bad,
           tag: a ? a.tagName : null, cls: a && typeof a.className === 'string' ? a.className.slice(0, 50) : '' };
}"""


class Keyboard(Campaign):
    """Every key binding through every modal layer: the composer, command mode and its chips,
    the drawer's knob and focus trap, the trees in the drawer and their find box, the help sheet.

    Checks after every step: one modal at most, focus inside the open modal, a tree cursor that
    names a row that exists, letters typed in the composer land there and nowhere else, and
    Escape pressed enough times closes every layer."""

    name = "keyboard"
    profiles = ("desktop", "phone")
    tracks_composer = False
    strict_sends = False

    def gen(self, rng, i):
        r = rng.random()
        if r < 0.14:
            return {"k": "command", "line": rng.choice(COMMANDS), "run": rng.random() < 0.7}
        if r < 0.28:
            return {"k": "composer-key", "key": rng.choice(COMPOSER_KEYS)}
        if r < 0.36:
            return {"k": "type", "text": rng.choice(WORDS)}
        if r < 0.56:
            return {"k": "tree-key", "key": rng.choice(TREE_KEYS), "n": rng.choice([1, 1, 2, 5])}
        if r < 0.62:
            return {"k": "find", "query": rng.choice(["ma", "c0", "zz", "role", ""]), "key": rng.choice(FIND_KEYS)}
        if r < 0.72:
            return {"k": "knob-key", "key": rng.choice(["ArrowUp", "ArrowDown", "Enter", " ", "Escape"])}
        if r < 0.82:
            return {"k": "tab", "n": rng.choice([1, 3, 9]), "shift": rng.random() < 0.3}
        if r < 0.90:
            return {"k": "escape-all"}
        if r < 0.95:
            return {"k": "body-key", "key": rng.choice(["Escape", "j", "k", "End", "Home", "PageUp", "/", ":"])}
        return {"k": "wait", "ms": rng.choice([100, 400])}

    def facts(self, run):
        return run.page.evaluate(FACTS)

    def focus_input(self, run):
        loc = run.page.locator(".zr-input:visible")
        if loc.count():
            loc.first.focus()
            return True
        return False

    def apply(self, run, a):
        page = run.page
        k = a["k"]
        if k == "command":
            f = self.facts(run)
            if not self.focus_input(run):
                return
            if not f["command"]:
                if f["value"]:
                    page.keyboard.press("Control+a")
                    page.keyboard.press("Delete")
                page.keyboard.type(":")
            page.keyboard.type(a["line"])
            if a["run"]:
                page.keyboard.press("Enter")
            page.wait_for_timeout(350)
        elif k == "composer-key":
            if self.focus_input(run):
                page.keyboard.press(a["key"])
        elif k == "type":
            f = self.facts(run)
            if not self.focus_input(run):
                return
            before = self.facts(run)
            page.keyboard.type(a["text"])
            page.wait_for_timeout(120)
            after = self.facts(run)
            if after["hash"] != before["hash"]:
                raise Failure("key-leak", "typing %r in the composer moved the page from %s to %s" % (a["text"], before["hash"], after["hash"]))
            if not after["inInput"]:
                raise Failure("key-leak", "typing %r in the composer took focus to %s.%s" % (a["text"], after["tag"], after["cls"]))
            want = None
            if before["value"] is not None and before["sel"] and before["command"] == after["command"]:
                s, e = before["sel"]
                want = before["value"][:s] + a["text"] + before["value"][e:]
            if after["value"] is not None and want is not None and after["value"] != want and not (before["value"] == "" and a["text"].startswith(":") and after["command"]):
                raise Failure("key-leak", "typed %r at %s, the composer holds %r, not %r" % (a["text"], before["sel"], (after["value"] or "")[-40:], want[-40:]))
        elif k == "tree-key":
            tree = page.locator(".zr-tree:visible")
            if not tree.count():
                return
            tree.first.focus()
            for _ in range(a["n"]):
                page.keyboard.press(a["key"])
                page.wait_for_timeout(40)
        elif k == "find":
            tree = page.locator(".zr-tree:visible")
            if not tree.count():
                return
            tree.first.focus()
            page.keyboard.press("/")
            box = page.locator(".zr-tree-find input")
            if box.count():
                page.keyboard.type(a["query"])
                page.keyboard.press(a["key"])
        elif k == "knob-key":
            knob = page.locator(".zr-pit-knob")
            if knob.count():
                knob.first.focus()
                page.keyboard.press(a["key"])
                page.wait_for_timeout(300)
        elif k == "tab":
            for _ in range(a["n"]):
                page.keyboard.press("Shift+Tab" if a["shift"] else "Tab")
            f = self.facts(run)
            if f["modal"] and not f["inModal"] and not f["body"]:
                raise Failure("focus-trap", "Tab left an open modal: focus on %s.%s" % (f["tag"], f["cls"]))
        elif k == "escape-all":
            for _ in range(6):
                page.keyboard.press("Escape")
                page.wait_for_timeout(120)
            page.wait_for_timeout(500)
            f = self.facts(run)
            left = [n for n, on in (("modal", f["modal"]), ("command mode", f["command"] and f["inInput"]), ("find", f["find"]), ("drawer " + str(f["snap"]), f["snap"] not in (None, "closed") and not f["docked"])) if on]
            if left:
                raise Failure("escape-ladder", "six Escapes left open: %s (focus on %s.%s)" % (", ".join(left), f["tag"], f["cls"]))
        elif k == "body-key":
            page.evaluate("document.activeElement && document.activeElement.blur()")
            before = self.facts(run)
            page.keyboard.press(a["key"])
            page.wait_for_timeout(200)
            after = self.facts(run)
            if a["key"] not in ("Escape", ":", "/") and after["hash"] != before["hash"]:
                raise Failure("key-leak", "%s on the page moved it from %s to %s" % (a["key"], before["hash"], after["hash"]))
        elif k == "wait":
            page.wait_for_timeout(a["ms"])
        else:
            raise ValueError(k)
        page.wait_for_timeout(60)

    def extra_quiescent(self, run):
        pass

    def extra_always(self, run):
        f = self.facts(run)
        if f["modal"] > 1:
            raise Failure("modal-stack", "%d modal dialogs open at once" % f["modal"])
        if f["staleCursor"]:
            raise Failure("tree-cursor", "a tree names a row that is not drawn: %s" % f["staleCursor"][:2])
