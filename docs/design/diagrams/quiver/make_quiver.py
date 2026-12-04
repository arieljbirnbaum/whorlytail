#!/usr/bin/env python3
"""Build q.uiver.app links for the panels of the Whorlytail diagrams.

Format (varkor/quiver, src/quiver.mjs, QuiverImportExport.base64):
  base64(utf8(JSON [0, n_vertices, *vertices, *edges]))
  vertex = [x, y, label];  edge = [source, target, label, alignment, options, label_colour]
  alignment 0/1/2/3 = left/centre/right/over (of the arrow's direction); options is the delta
  from quiver's defaults.  Edges between edges (2-cells) index into the combined cell list.
Each panel is validated with a re-implementation of quiver's own import checks before the URL is kept.
"""
import base64, json, sys

RED = [358, 76, 36, 1]
I, U_ = r"\mathsf{D.Instant}", r"\mathsf{D.Uid}"
II = I + r"\times " + I
K, KK = "K", r"K\times K"

def tail_hook(): return {"tail": {"name": "hook", "side": "top"}}

class Panel:
    def __init__(self, key, title):
        self.key, self.title, self.v, self.e, self.names = key, title, [], [], {}
    def vert(self, name, x, y, label):
        self.names[name] = len(self.v) + 0  # vertices first; fixed up in build()
        self.v.append((name, x, y, label))
    def edge(self, name, src, tgt, label="", align=0, hook=False, dashed=False, head=None,
             curve=0, offset=0, law=False, corner=False, adjunction=False, shorten=None):
        o = {}
        style = {}
        if corner: style["name"] = "corner"
        if adjunction: style["name"] = "adjunction"
        if hook: style["tail"] = {"name": "hook", "side": "top"}
        if dashed: style["body"] = {"name": "dashed"}
        if head == "epi": style["head"] = {"name": "epi"}
        if head == "harpoon": style["head"] = {"name": "harpoon", "side": "top"}
        if style: o["style"] = style
        if curve: o["curve"] = curve
        if offset: o["offset"] = offset
        if shorten: o["shorten"] = {"source": shorten, "target": shorten}
        if law: o["colour"] = RED
        self.e.append(dict(name=name, src=src, tgt=tgt, label=label, align=align, opts=o, law=law))
    def build(self):
        n = len(self.v)
        idx = {name: i for i, (name, *_r) in enumerate(self.v)}
        for j, e in enumerate(self.e): idx[e["name"]] = n + j
        cells = [[x, y, label] if label else [x, y] for (_n, x, y, label) in self.v]
        for e in self.e:
            c = [idx[e["src"]], idx[e["tgt"]]]
            tail = []
            if e["label"] and e["law"]: tail.append(RED)
            if e["opts"] or tail: tail.append(e["opts"])
            if tail or e["align"] or e["label"]:
                tail.append(e["align"]); tail.append(e["label"])
            c += list(reversed(tail))
            cells.append(c)
        return [0, n] + cells
    def url(self):
        data = json.dumps(self.build(), separators=(",", ":"), ensure_ascii=False)
        return "https://q.uiver.app/#q=" + base64.b64encode(data.encode("utf-8")).decode()

def validate(p):
    arr = p.build(); version, nv, *cells = arr
    assert version == 0 and nv <= len(cells)
    seen = set()
    for i, c in enumerate(cells):
        if i < nv:
            assert 2 <= len(c) <= 4 and all(isinstance(t, int) and t >= 0 for t in c[:2])
            assert (c[0], c[1]) not in seen, "position occupied"; seen.add((c[0], c[1]))
        else:
            assert 2 <= len(c) <= 6
            s, t = c[:2]; assert 0 <= s < i and 0 <= t < i
            if len(c) > 2: assert isinstance(c[2], str)
            if len(c) > 3: assert c[3] in (0, 1, 2, 3)
            if len(c) > 4: assert isinstance(c[4], dict)
            if len(c) > 5: assert len(c[5]) in (3, 4)
    # round trip
    assert json.loads(base64.b64decode(p.url().split("q=")[1]).decode()) == arr

P = []
def panel(key, title):
    p = Panel(key, title); P.append(p); return p

# ------------------------------------------------------------------ diagram 1
p = panel("01a", "01-instant-order (a): the order as a subobject of the product")
p.vert("L", 1, 0, r"(\le)"); p.vert("P", 1, 1, II); p.vert("A", 0, 1, I); p.vert("B", 2, 1, I)
p.edge("i", "L", "P", r"\iota", hook=True)
p.edge("p1", "L", "A", "p_1", dashed=True, align=2); p.edge("p2", "L", "B", "p_2", dashed=True)
p.edge("pi1", "P", "A", r"\pi_1", align=2); p.edge("pi2", "P", "B", r"\pi_2", align=2)

p = panel("01b1", "01-instant-order (b): antisymmetry/reflexivity pullback")
p.vert("I", 0, 0, I); p.vert("L", 1, 0, r"(\le)"); p.vert("L2", 0, 1, r"(\le)"); p.vert("P", 1, 1, II)
p.edge("r1", "I", "L", "r", law=True); p.edge("r2", "I", "L2", "r", law=True, align=2)
p.edge("i", "L", "P", r"\iota", hook=True); p.edge("si", "L2", "P", r"\sigma\iota", hook=True, align=2)
p.edge("c", "I", "P", corner=True)

p = panel("01b2", "01-instant-order (b): totality")
p.vert("S", 0, 0, r"(\le)+(\le)"); p.vert("P", 1, 0, II)
p.edge("e", "S", "P", r"[\iota,\sigma\iota]", head="epi", law=True)

p = panel("01b3", "01-instant-order (b): transitivity")
p.vert("Q", 0, 0, r"(\le)\times_{" + I + r"}(\le)"); p.vert("L", 1, 0, r"(\le)"); p.vert("P", 1, 1, II)
p.edge("c", "Q", "L", "c", dashed=True, law=True)
p.edge("pq", "Q", "P", r"\langle p_1q_1,p_2q_2\rangle", align=2)
p.edge("i", "L", "P", r"\iota", hook=True)

# ------------------------------------------------------------------ diagram 3
p = panel("03a", "03-backlog-relations (a): keys and a goal's stored status")
p.vert("Ui", 0, 0, U_); p.vert("K", 1, 0, K); p.vert("G", 2, 0, r"\mathsf{D.Goal}"); p.vert("S", 3, 0, r"\mathsf{Status}")
p.edge("val", "K", "Ui", r"\mathrm{val}", hook=True, align=2)
p.edge("get", "K", "G", r"\mathsf{get}")
p.edge("st", "G", "S", r"\mathsf{status}")

p = panel("03b", "03-backlog-relations (b): Requires and its transpose")
p.vert("R", 0, 0, r"\mathsf{Requires}"); p.vert("A", 1, 0, KK); p.vert("sR", 0, 1, r"\sigma\mathsf{Requires}"); p.vert("A2", 1, 1, KK)
p.edge("adj", "R", "A", r"\mathrm{dependency.Adj}", hook=True)
p.edge("iso", "R", "sR", r"\cong", dashed=True, align=2); p.edge("s", "A", "A2", r"\sigma")
p.edge("h", "sR", "A2", hook=True, dashed=True, align=2); p.edge("c", "R", "A2", corner=True)

p = panel("03c", "03-backlog-relations (c): parentKey? as a partial map, graph IsChildOf")
p.vert("K1", 0, 0, K); p.vert("C", 1, 0, r"\mathsf{IsChildOf}"); p.vert("K2", 2, 0, K)
p.edge("p1", "C", "K1", r"p_1=\mathit{child}", hook=True, dashed=True, align=2)
p.edge("p2", "C", "K2", r"p_2=\mathit{parent}", align=2)
p.edge("pk", "K1", "K2", r"\mathsf{parentKey?}", dashed=True, head="harpoon", curve=3)

p = panel("03d", "03-backlog-relations (d): Comprises ⊆ Requires")
p.vert("C", 0, 0, r"\mathsf{IsChildOf}"); p.vert("Cm", 1, 0, r"\mathsf{Comprises}"); p.vert("R", 2, 0, r"\mathsf{Requires}")
p.vert("A", 0, 1, KK); p.vert("A2", 1, 1, KK)
p.edge("iso", "C", "Cm", r"\cong", dashed=True); p.edge("a", "C", "A", hook=True, dashed=True, align=2)
p.edge("b", "Cm", "A2", hook=True, dashed=True, align=2)
p.edge("sub", "Cm", "R", r"\subseteq", hook=True, dashed=True, law=True)
p.edge("adj", "R", "A2", r"\mathrm{dependency.Adj}", hook=True)
p.edge("s", "A", "A2", r"\sigma", align=2); p.edge("k", "C", "A2", corner=True)

if __name__ == "__main__":
    out = ["# q.uiver.app links, one per panel\n",
           "Generated by `make_quiver.py` from the documented base64 format of quiver "
           "(`[0, n_vertices, ...vertices, ...edges]`). Open a link, then use *Export → tikz-cd* "
           "to get the code quiver would write.\n"]
    for p in P:
        validate(p)
        out.append(f"- **{p.title}**  \n  <{p.url()}>\n")
    open("links.md", "w").write("\n".join(out))
    json.dump({p.key: {"title": p.title, "url": p.url(), "cells": p.build()} for p in P},
              open("links.json", "w"), indent=1, ensure_ascii=False)
    print(len(P), "panels validated;", "max URL length", max(len(p.url()) for p in P))
