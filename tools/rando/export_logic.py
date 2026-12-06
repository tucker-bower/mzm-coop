"""Exports the Archipelago Metroid: Zero Mission world's logic (MIT, lilDavid and NoiseCrush,
itself based on Biospark's MZM Randomizer) as data for our randomizer (web/src/rando/, D66).

The AP world's rules are Python: `Requirement` objects built with all()/any(). This never
runs that code. It parses the files (ast) and evaluates only the rule language they're
written in: all/any, the Requirement constructors, the named rules and the small functions
that return them. Our fixed settings are folded in, and the result is JSON trees:
  {"t":"true"} {"t":"false"} {"t":"item","name":..,"n":..} {"t":"loc","name":..}
  {"t":"ent","name":..} {"t":"and","of":[..]} {"t":"or","of":[..]}
  {"t":"sum","terms":[[item,weight],..],"n":..}   (the sum of weight x count is at least n)
Anything else in a rule stops the export, naming it.

usage: python3 -I tools/rando/export_logic.py <ap-world-dir> > web/src/rando/logic.json
The AP world is github.com/lilDavid/Archipelago-Metroid-Zero-Mission at COMMIT.
"""
import ast
import json
import sys
from pathlib import Path

COMMIT = "22ddd9ad71db8808f81b2345c981699bbbe6bcf9"

# Our settings (D66): the game's own rooms and rules, on either difficulty, AP's Normal logic.
SETTINGS = {
    "logic_difficulty": 1,          # normal: AP's normal tricks are in logic
    "combat_logic_difficulty": 1,   # normal
    "ibj_in_logic": 1,              # vertical bomb jumps, as the game itself asks (Crateria)
    "hazard_runs": 0,               # no heat or acid runs
    "tricky_shinesparks": 0,
    "walljumps": 3,                 # enabled, as in the game
    "game_difficulty": "either",    # logic that holds on Normal and on Hard
    "layout_patches": 0,            # the game's rooms, unchanged
    "selected_patches": [],
    "spring_ball": False,           # part of Hi-Jump, as in the game
    "goal": "mecha_ridley",         # the game's own ending
    "chozodia_access": 1,           # closed: after Mother Brain, as in the game
    "metroid_dna_required": 0,
}
STARTING = {"Wall Jump"}            # the game has wall jumps from the start
NEVER = {"SEQUENCE BREAKS"}

# AP's counts are closures over the difficulty; these are its Hard formulas, which hold on
# Normal too (tanks give more there).
COUNTS = {
    "MissileCount": lambda n: summed([["Missile Tank", 2], ["Super Missile Tank", 1]], n),
    "SuperMissileCount": lambda n: summed([["Super Missile Tank", 1]], n),
    "PowerBombCount": lambda n: summed([["Power Bomb Tank", 1]], n),
    "Energy": lambda n: summed([["Energy Tank", 50]], n - 99),
}

TRUE, FALSE = {"t": "true"}, {"t": "false"}


def const(v):
    return TRUE if v else FALSE


def summed(terms, n):
    return {"t": "sum", "terms": terms, "n": n} if n > 0 else TRUE


def join(kind, args):
    of = []
    for n in args:
        if n["t"] == ("false" if kind == "and" else "true"):
            return n
        if n["t"] == ("true" if kind == "and" else "false"):
            continue
        of.extend(n["of"] if n["t"] == kind else [n])
    if not of:
        return const(kind == "and")
    return of[0] if len(of) == 1 else {"t": kind, "of": of}


class Unknown(Exception):
    pass


class Evaluator:
    """Evaluates the rule language over parsed modules; never executes them."""

    def __init__(self):
        self.defs = {}        # name -> ast node (an expression, a lambda or a function def)
        self.values = {}      # evaluated names
        self.allowed = set()

    def add_module(self, tree):
        for node in tree.body:
            if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
                self.defs[node.targets[0].id] = node.value
            elif isinstance(node, ast.FunctionDef):
                self.defs[node.name] = node

    def name(self, n, env):
        if n in env:
            return env[n]
        if n in COUNTS:
            return COUNTS[n]
        if n in self.values:
            return self.values[n]
        if n not in self.defs:
            raise Unknown(f"name {n}")
        d = self.defs[n]
        if isinstance(d, (ast.Lambda, ast.FunctionDef)):
            v = Function(self, d)
        else:
            v = self.eval(d, {})
        self.values[n] = v
        return v

    def eval(self, e, env):
        if isinstance(e, ast.Constant):
            return e.value
        if isinstance(e, ast.Name):
            return self.name(e.id, env)
        if isinstance(e, ast.Dict):
            out = {}
            for k, v in zip(e.keys, e.values):
                if k is None:
                    out.update(self.eval(v, env))
                else:
                    out[self.eval(k, env)] = None if isinstance(v, ast.Constant) and v.value is None else self.eval(v, env)
            return out
        if isinstance(e, ast.BinOp) and isinstance(e.op, (ast.Add, ast.Sub, ast.Mult)):
            a, b = self.eval(e.left, env), self.eval(e.right, env)
            return a + b if isinstance(e.op, ast.Add) else a - b if isinstance(e.op, ast.Sub) else a * b
        if isinstance(e, ast.Call):
            return self.call(e, env)
        raise Unknown(ast.dump(e)[:120])

    def call(self, e, env):
        f = e.func
        if isinstance(f, ast.Attribute) and f.attr == "create_rule":
            return self.eval(f.value, env)
        args = [self.eval(a, env) for a in e.args]
        if isinstance(f, ast.Name) and f.id in ("all", "any"):
            return join("and" if f.id == "all" else "or", args)
        if isinstance(f, ast.Attribute) and isinstance(f.value, ast.Name) and f.value.id == "Requirement":
            return self.requirement(f.attr, args)
        fn = self.eval(f, env)
        if callable(fn):
            return fn(*args)
        raise Unknown(ast.dump(e)[:120])

    def requirement(self, kind, a):
        if kind == "item":
            name, n = a[0], (a[1] if len(a) > 1 else 1)
            if name in STARTING:
                return TRUE
            if name in NEVER:
                return FALSE
            return {"t": "item", "name": name, "n": n}
        if kind == "location":
            return {"t": "loc", "name": a[0]}
        if kind == "entrance":
            return {"t": "ent", "name": a[0]}
        if kind == "setting_enabled":
            return const(bool(SETTINGS[a[0]]))
        if kind == "setting_is":
            return const(SETTINGS[a[0]] == a[1])
        if kind == "setting_contains":
            return const(a[1] in SETTINGS[a[0]])
        if kind == "difficulty_option":
            return const(SETTINGS[a[0]] >= a[1])
        if kind == "has_metroid_dna":
            return FALSE
        if kind == "trick_enabled":
            return const(a[0] in self.allowed)
        if kind == "trick_rule":
            return self.name("all_tricks", {})[a[0]]
        raise Unknown(f"Requirement.{kind}")


class Function:
    def __init__(self, ev, node):
        self.ev, self.node = ev, node

    def __call__(self, *args):
        params = [p.arg for p in self.node.args.args]
        env = dict(zip(params, args))
        if isinstance(self.node, ast.Lambda):
            return self.ev.eval(self.node.body, env)
        # A def: its local assignments in order, then what it returns.
        for st in self.node.body:
            if isinstance(st, ast.Expr) and isinstance(st.value, ast.Constant):
                continue  # a docstring
            if isinstance(st, ast.Assign) and len(st.targets) == 1 and isinstance(st.targets[0], ast.Name):
                env[st.targets[0].id] = self.ev.eval(st.value, env)
            elif isinstance(st, ast.Return):
                return self.ev.eval(st.value, env)
            else:
                break
        raise Unknown(f"function {self.node.name}")


def body_of(tree, fname):
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name == fname:
            return node
    raise Unknown(f"no {fname}")


def main():
    ap = Path(sys.argv[1])
    parse = lambda f: ast.parse((ap / f).read_text(), f)
    logic, tricks, rules, regions, locations = (parse(f) for f in
        ["logic.py", "tricks.py", "rules.py", "regions.py", "locations.py"])
    ev = Evaluator()
    for t in (logic, tricks, rules):
        ev.add_module(t)
    # AP's Normal logic with hazard runs off allows its normal tricks (MZMWorld.generate_early).
    ev.allowed = set(ev.eval(ev.defs["tricks_normal"], {}).keys())

    # Locations: each table in locations.py, in order: name -> (region, id).
    locs = []
    for node in locations.body:
        if (isinstance(node, ast.Assign) and isinstance(node.value, ast.Dict) and
                node.targets[0].id.endswith("_location_table") and node.targets[0].id != "full_location_table"):
            for k, v in zip(node.value.keys, node.value.values):
                region = v.args[0].value
                lid = v.args[1].value if len(v.args) > 1 else None
                locs.append({"name": k.value, "region": region, "id": lid})

    # Location rules: set_location_rules's dicts, joined as access_rules.
    f = body_of(rules, "set_location_rules")
    access = Function(ev, ast.FunctionDef(name="set_location_rules", args=f.args, body=[
        *[s for s in f.body if isinstance(s, ast.Assign)],
        ast.Return(value=ast.Name(id="access_rules")),
    ], decorator_list=[]))({}, [])
    for loc in locs:
        rule = access.get(loc["name"])
        loc["rule"] = rule if rule is not None else TRUE

    # Regions and connections: create_regions_and_connections's calls, read, not run.
    out_regions, out_connections = [], []
    for st in body_of(regions, "create_regions_and_connections").body:
        if not (isinstance(st, ast.Expr) and isinstance(st.value, ast.Call) and isinstance(st.value.func, ast.Name)):
            continue
        call = st.value
        if call.func.id == "create_region":
            out_regions.append(call.args[2].value)
        elif call.func.id == "connect":
            rule = ev.eval(call.args[5], {}) if len(call.args) > 5 else TRUE
            out_connections.append({"name": call.args[2].value, "from": call.args[3].value,
                                    "to": call.args[4].value, "rule": rule})
    # The game's own way into Chozodia: after Mother Brain, the crash and the Zero Suit
    # section lead to the Ruins Test. AP's world skips that section (its ROM can), so it
    # leaves this connection commented out; our ROM keeps it. Its rule is AP's own.
    out_connections.append({"name": "Tourian Escape -> Chozodia", "from": "Tourian", "to": "Chozodia Ruins Test Area",
                            "rule": ev.name("tourian_to_chozodia", {})()})

    json.dump({
        "source": f"github.com/lilDavid/Archipelago-Metroid-Zero-Mission@{COMMIT} (MIT)",
        "settings": SETTINGS,
        "tricks": sorted(ev.allowed),
        "regions": out_regions,
        "connections": out_connections,
        "locations": locs,
        # Events: what reaching these locations gives (MZMWorld.create_regions).
        "events": {
            "Kraid Zipline Activator": "Ziplines Activated", "Kraid": "Kraid Defeated", "Ridley": "Ridley Defeated",
            "Mother Brain": "Mother Brain Defeated", "Chozo Ghost": "Chozo Ghost Defeated",
            "Mecha Ridley": "Mecha Ridley Defeated", "Chozodia Space Pirate's Ship": "Mission Accomplished!",
            "Chozodia Ruins Test Reward": "Fully Powered Suit",
        },
        "goal": "Mission Accomplished!",
    }, sys.stdout, separators=(",", ":"))
    sys.stdout.write("\n")


if __name__ == "__main__":
    try:
        main()
    except Unknown as e:
        sys.exit(f"export_logic: a rule uses something this doesn't know: {e}")
