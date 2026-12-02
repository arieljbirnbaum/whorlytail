#!/usr/bin/env python3
"""Build q.uiver.app links for the panels of the three Whorlytail diagrams.

Format (varkor/quiver, src/quiver.mjs, QuiverImportExport.base64):
  base64(utf8(JSON [0, n_vertices, *vertices, *edges]))
  vertex = [x, y, label];  edge = [source, target, label, alignment, options, label_colour]
  alignment 0/1/2/3 = left/centre/right/over (of the arrow's direction); options is the delta
  from quiver's defaults.  Edges between edges (2-cells) index into the combined cell list.
Each panel is validated with a re-implementation of quiver's own import checks before the URL is kept.
"""
import base64, json, sys

RED = [358, 76, 36, 1]
I, D, U_ = r"\mathsf{D.Instant}", r"\mathsf{D.Duration}", r"\mathsf{D.Uid}"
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

p = panel("01c", "01-instant-order (c): after is monotone")
p.vert("A", 0, 0, r"(\le)_{" + D + r"}\times(\le)_{" + I + "}"); p.vert("B", 1, 0, "(" + D + r"\times " + I + ")^2")
p.vert("C", 0, 1, r"(\le)"); p.vert("Dd", 1, 1, II)
p.edge("a", "A", "B", r"\iota\times\iota", hook=True)
p.edge("m", "A", "C", r"\overline{\mathsf{after}}", dashed=True, law=True, align=2)
p.edge("f", "B", "Dd", r"\mathsf{after}\times\mathsf{after}")
p.edge("i", "C", "Dd", r"\iota", hook=True, align=2)

p = panel("01d1", "01-instant-order (d): Z, the fibre of ≈ over ⊥")
p.vert("Z", 0, 0, "Z"); p.vert("E", 1, 0, r"(\approx)"); p.vert("O", 0, 1, "1"); p.vert("Dd", 1, 1, D)
p.edge("a", "Z", "E"); p.edge("b", "Z", "O", align=2); p.edge("c", "E", "Dd", r"\pi_2")
p.edge("d", "O", "Dd", r"\bot", align=2); p.edge("k", "Z", "Dd", corner=True)

p = panel("01d2", "01-instant-order (d): Z×Instant is the equalizer of after and π₂")
p.vert("ZI", 0, 0, r"Z\times " + I); p.vert("DI", 1, 0, D + r"\times " + I); p.vert("I", 2, 0, I)
p.edge("j", "ZI", "DI", r"j\times\mathrm{id}", hook=True, dashed=True, law=True)
p.edge("af", "DI", "I", r"\mathsf{after}", offset=3); p.edge("pr", "DI", "I", r"\pi_2", offset=-3, align=2)

# ------------------------------------------------------------------ diagram 2
p = panel("02a1", "02-time-galois-connection (a): the adjunction L_d ⊣ R_d (quiver's adjunction arrow)")
p.vert("A", 0, 0, I); p.vert("B", 1, 0, I)
p.edge("adj", "A", "B", r"L_d \dashv R_d", adjunction=True)

p = panel("02a2", "02-time-galois-connection (a): unit η : id ⇒ R_d L_d")
p.vert("A", 0, 0, I); p.vert("B", 1, 0, I)
p.edge("t", "A", "B", r"\mathrm{id}", curve=2); p.edge("b", "A", "B", r"R_dL_d", curve=-2, align=2)
p.edge("eta", "t", "b", r"\eta", law=True, align=1)

p = panel("02a3", "02-time-galois-connection (a): counit ε : L_d R_d ⇒ id")
p.vert("A", 0, 0, I); p.vert("B", 1, 0, I)
p.edge("t", "A", "B", r"L_dR_d", curve=2); p.edge("b", "A", "B", r"\mathrm{id}", curve=-2, align=2)
p.edge("eps", "t", "b", r"\varepsilon", law=True, align=1)

p = panel("02b", "02-time-galois-connection (b): the two preimages of ≤ coincide")
p.vert("L1", 0, 0, r"(\le)"); p.vert("G", 1, 0, r"\Gamma_d"); p.vert("L2", 2, 0, r"(\le)")
p.vert("P1", 0, 1, II); p.vert("P2", 1, 1, II); p.vert("P3", 2, 1, II)
p.edge("i1", "L1", "P1", r"\iota", hook=True, align=2); p.edge("i2", "L2", "P3", r"\iota", hook=True)
p.edge("g1", "G", "L1"); p.edge("g2", "G", "L2"); p.edge("g", "G", "P2", hook=True, dashed=True)
p.edge("l", "P2", "P1", r"L_d\times\mathrm{id}"); p.edge("r", "P2", "P3", r"\mathrm{id}\times R_d", align=2)
p.edge("c1", "G", "P1", corner=True); p.edge("c2", "G", "P3", corner=True)

p = panel("02c1", "02-time-galois-connection (c): L_d is the slice of after at d")
p.vert("I", 0, 0, I); p.vert("DI", 1, 0, D + r"\times " + I); p.vert("I2", 1, 1, I)
p.edge("s", "I", "DI", r"(d,\mathrm{id})"); p.edge("a", "DI", "I2", r"\mathsf{after}"); p.edge("l", "I", "I2", "L_d", align=2)

p = panel("02c2", "02-time-galois-connection (c): R_d is the slice of residual at d (dual of d)")
p.vert("I", 0, 0, I); p.vert("DI", 1, 0, D + r"^{\mathrm{op}}\times " + I); p.vert("I2", 1, 1, I)
p.edge("s", "I", "DI", r"(d^{\mathrm{op}},\mathrm{id})"); p.edge("a", "DI", "I2", r"\mathsf{residual}"); p.edge("l", "I", "I2", "R_d", align=2)

p = panel("02d1", "02-time-galois-connection (d): d ≤ d' gives L_d ⇒ L_d'")
p.vert("A", 0, 0, I); p.vert("B", 1, 0, I)
p.edge("t", "A", "B", "L_d", curve=2); p.edge("b", "A", "B", "L_{d'}", curve=-2, align=2)
p.edge("c", "t", "b", r"\le", law=True, align=1)

p = panel("02d2", "02-time-galois-connection (d): its mate R_d' ⇒ R_d")
p.vert("A", 0, 0, I); p.vert("B", 1, 0, I)
p.edge("t", "A", "B", "R_{d'}", curve=2); p.edge("b", "A", "B", "R_d", curve=-2, align=2)
p.edge("c", "t", "b", r"\le", law=True, align=1)

# ------------------------------------------------------------------ diagram 3
p = panel("03a", "03-backlog-relations (a): keys and IsUnfinished as a pullback of the status")
p.vert("U", 1, 0, "U"); p.vert("Pe", 3, 0, r"\mathsf{Pending}")
p.vert("Ui", 0, 1, U_); p.vert("K", 1, 1, K); p.vert("G", 2, 1, r"\mathsf{D.Goal}"); p.vert("S", 3, 1, r"\mathsf{Status}")
p.edge("u", "U", "K", hook=True, dashed=True, align=2); p.edge("up", "U", "Pe", dashed=True)
p.edge("pe", "Pe", "S", hook=True); p.edge("val", "K", "Ui", r"\mathrm{val}", hook=True)
p.edge("get", "K", "G", r"\mathsf{get}"); p.edge("st", "G", "S", r"\mathsf{status}")
p.edge("sg", "K", "S", r"\mathsf{status}\circ\mathsf{get}", curve=-3, align=2)
p.edge("c", "U", "S", corner=True)

p = panel("03b1", "03-backlog-relations (b): Requires and its transpose")
p.vert("R", 0, 0, r"\mathsf{Requires}"); p.vert("A", 1, 0, KK); p.vert("sR", 0, 1, r"\sigma\mathsf{Requires}"); p.vert("A2", 1, 1, KK)
p.edge("adj", "R", "A", r"\mathrm{dependency.Adj}", hook=True)
p.edge("iso", "R", "sR", r"\cong", dashed=True, align=2); p.edge("s", "A", "A2", r"\sigma")
p.edge("h", "sR", "A2", hook=True, dashed=True, align=2); p.edge("c", "R", "A2", corner=True)

p = panel("03b2", "03-backlog-relations (b): ImmediatelyBlocks = (U×K) ∩ σ Requires")
p.vert("Im", 0, 0, r"\mathsf{ImmBlocks}"); p.vert("sR", 1, 0, r"\sigma\mathsf{Requires}")
p.vert("UK", 0, 1, r"U\times K"); p.vert("A", 1, 1, KK)
p.edge("a", "Im", "sR", hook=True, dashed=True); p.edge("b", "Im", "UK", hook=True, dashed=True, align=2)
p.edge("c", "sR", "A", hook=True, dashed=True); p.edge("d", "UK", "A", r"u\times\mathrm{id}", hook=True, dashed=True, align=2)
p.edge("k", "Im", "A", corner=True)

p = panel("03c1", "03-backlog-relations (c): ImmediatelyBlocks ⊆ Blocks ⊆ K×K")
p.vert("Im", 0, 0, r"\mathsf{ImmBlocks}"); p.vert("Bl", 1, 0, r"\mathsf{Blocks}"); p.vert("A", 2, 0, KK)
p.edge("s", "Im", "Bl", r"\mathrm{single}", hook=True, dashed=True)
p.edge("i", "Bl", "A", r"\iota_B", hook=True, dashed=True)

p = panel("03c2", "03-backlog-relations (c): irreflexive (not_blocks_self)")
p.vert("O", 0, 0, r"\varnothing"); p.vert("K", 1, 0, K); p.vert("Bl", 0, 1, r"\mathsf{Blocks}"); p.vert("A", 1, 1, KK)
p.edge("a", "O", "K", "!", law=True); p.edge("b", "O", "Bl", "!", law=True, align=2)
p.edge("d", "K", "A", r"\Delta"); p.edge("i", "Bl", "A", r"\iota_B", hook=True, dashed=True, align=2)
p.edge("k", "O", "A", corner=True)

p = panel("03c3", "03-backlog-relations (c): transitive (blocks_trans)")
p.vert("Q", 0, 0, r"\mathsf{Blocks}\times_K\mathsf{Blocks}"); p.vert("Bl", 1, 0, r"\mathsf{Blocks}"); p.vert("A", 1, 1, KK)
p.edge("c", "Q", "Bl", "c", dashed=True, law=True)
p.edge("pq", "Q", "A", r"\langle p_1q_1,p_2q_2\rangle", align=2)
p.edge("i", "Bl", "A", r"\iota_B", hook=True, dashed=True)

p = panel("03d", "03-backlog-relations (d): parentKey? as a partial map, graph IsChildOf")
p.vert("K1", 0, 0, K); p.vert("C", 1, 0, r"\mathsf{IsChildOf}"); p.vert("K2", 2, 0, K)
p.edge("p1", "C", "K1", r"p_1=\mathit{child}", hook=True, dashed=True, align=2)
p.edge("p2", "C", "K2", r"p_2=\mathit{parent}", align=2)
p.edge("pk", "K1", "K2", r"\mathsf{parentKey?}", dashed=True, head="harpoon", curve=3)

p = panel("03e", "03-backlog-relations (e): Comprises ⊆ Requires")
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
