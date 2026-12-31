"""Render print files for catalog.py. Usage: python3 make_designs.py FONT_DIR [slug ...]
FONT_DIR holds unpacked @fontsource/anton, shrikhand, playfair-display and graduate (SIL OFL)."""
import base64, html, pathlib, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from catalog import designs

F = pathlib.Path(sys.argv[1])
def face(name, pkg, file, style="normal"):
    data = base64.b64encode(next(F.glob(f"*{pkg}*/package/files/{file}")).read_bytes()).decode()
    return f"@font-face{{font-family:{name};font-style:{style};src:url(data:font/woff2;base64,{data})}}"
CSS = "".join([face("Anton", "anton", "anton-latin-400-normal.woff2"),
    face("Groovy", "shrikhand", "shrikhand-latin-400-normal.woff2"),
    face("Editorial", "playfair-display", "playfair-display-latin-700-normal.woff2"),
    face("Editorial", "playfair-display", "playfair-display-latin-700-italic.woff2", "italic"),
    face("Varsity", "graduate", "graduate-latin-400-normal.woff2")])

def L(text, font, size, extra=""):
    return f'<div class="l" style="font-family:{font};font-size:{size}px;{extra}">{html.escape(text)}</div>'

def art(d):
    p, a, i, style = d["parts"], d["accent"], d["ink"], d["style"]
    if style == "brutal":
        size = 330 if len(p) < 4 else 290
        return "".join(L(t, "Anton", size, f"color:{a}" if k == len(p) - 1 else "") for k, t in enumerate(p))
    if style == "editorial":
        return (L(p[0], "Editorial", 290, "font-style:italic") + L(p[1], "Editorial", 110, f"letter-spacing:18px;margin-top:60px;margin-bottom:60px;color:{a}")
                + L(p[2], "Editorial", 300, "letter-spacing:6px"))
    if style == "groovy":
        return "".join(L(t, "Groovy", 340 - k * 60, f"transform:rotate(-5deg);margin-top:25px;margin-bottom:25px;color:{a if k % 2 else i}") for k, t in enumerate(p))
    if style == "varsity":
        return (L(p[0], "Varsity", 150) + f'<div class="rule" style="background:{a}"></div>' + L(p[1], "Varsity", 520, f"color:{a}")
                + f'<div class="rule" style="background:{a}"></div>' + L(p[2], "Varsity", 140))
    if style == "badge":
        def ring(text, path, size, dy):
            size = min(size, int(1650 / max(len(text), 1) * 1.15))
            return f'<text font-family="Varsity" font-size="{size}" fill="{i}" letter-spacing="6" dy="{dy}"><textPath href="#{path}" startOffset="50%" text-anchor="middle">{html.escape(text)}</textPath></text>'
        fs = min(280, int(640 / max(len(p[1]), 1) * 1.5))
        return (f'<svg width="1400" height="1400" viewBox="0 0 1000 1000"><path id="t" fill="none" d="M110 500A390 390 0 0 1 890 500"/>'
                f'<path id="b" fill="none" d="M80 500A420 420 0 0 0 920 500"/><circle cx="500" cy="500" r="480" fill="none" stroke="{a}" stroke-width="14"/>'
                f'<circle cx="500" cy="500" r="300" fill="none" stroke="{a}" stroke-width="8"/>{ring(p[0], "t", 84, 0)}{ring(p[2], "b", 76, 0)}'
                f'<text x="500" y="500" dominant-baseline="central" text-anchor="middle" font-family="Anton" font-size="{fs}" fill="{a}">{html.escape(p[1])}</text></svg>')
    if style == "checklist":
        rows = "".join(f'<div class="item"><span class="box" style="border-color:{a}">{"✓" if k < 2 else ""}</span>{html.escape(t)}</div>' for k, t in enumerate(p[1:]))
        return L(p[0], "Anton", 250, f"color:{a};letter-spacing:8px") + f'<div class="list" style="font-family:Varsity">{rows}</div>'
    if style == "dictionary":
        return (f'<div class="dict">' + L(p[0], "Editorial", 230) + L(p[1], "Editorial", 100, f"font-style:italic;color:{a};margin:20px 0")
                + f'<div style="height:12px;background:{a};margin:30px 0 50px"></div><div class="def">{html.escape(p[2])}</div></div>')
    if style == "sun":
        sun = (f'<svg width="900" height="500" viewBox="0 0 900 500"><defs><mask id="m"><rect width="900" height="500" fill="#fff"/>'
               + "".join(f'<rect y="{y}" width="900" height="{h}" fill="#000"/>' for y, h in ((270, 14), (330, 22), (400, 30)))
               + f'</mask></defs><path d="M20 470A430 430 0 0 1 880 470Z" fill="{a}" mask="url(#m)"/></svg>')
        return sun + L(p[0], "Groovy", 230, "margin-top:40px") + L(p[1], "Varsity", 120, f"margin-top:30px;color:{a}")
    if style == "status":
        return (f'<div class="card" style="border-color:{a}"><div style="background:{a};color:{d["shirt_hex"]};padding:50px 0">' + L("HELLO", "Anton", 330, "letter-spacing:16px")
                + L("MY STATUS IS", "Varsity", 100) + f'</div><div style="padding:110px 40px">' + L(p[0], "Groovy", 190) + "</div></div>")
    # echo
    ghost = L(p[0], "Anton", 320, f"color:transparent;-webkit-text-stroke:5px {i}")
    return ghost * 2 + L(p[0], "Anton", 320, f"color:{a}") + ghost * 2 + L(p[1], "Varsity", 125, "margin-top:60px")

out = pathlib.Path(__file__).parent / "designs"
only = set(sys.argv[2:])
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/opt/pw-browsers/chromium')
    pg = b.new_page(viewport={"width": 1500, "height": 1800}, device_scale_factor=3)
    for d in designs():
        if only and d["slug"] not in only:
            continue
        d["shirt_hex"] = {"navy": "#1D2A38", "black": "#1E1E1E", "forest": "#2F4A3C", "maroon": "#8C2F39", "natural": "#F4EDE0"}[d["shirt"]]
        pg.set_content(f"""<style>{CSS}
        html,body{{margin:0;background:transparent;width:1500px;height:1800px}}
        body{{display:flex;flex-direction:column;align-items:center;justify-content:center;color:{d["ink"]};text-align:center}}
        .l{{white-space:nowrap;line-height:1.1;width:max-content;margin-left:auto;margin-right:auto}}
        .rule{{height:18px;width:1100px;margin:45px auto}}
        .list{{font-size:110px;margin-top:70px;text-align:left}}.item{{display:flex;align-items:center;gap:45px;margin:45px 0;white-space:nowrap}}
        .box{{width:120px;height:120px;border:14px solid;display:grid;place-items:center;font:700 110px sans-serif}}
        .dict{{width:1300px;text-align:left}}.dict .l{{margin-left:0}}.def{{font:700 120px/1.4 Editorial}}
        .card{{width:1300px;border:24px solid;border-radius:70px;overflow:hidden}}</style><div id="art">{art(d)}</div>""")
        pg.evaluate("""async()=>{await document.fonts.ready;
          for(const e of document.querySelectorAll('.l')){const max=e.closest('.card')?1180:1340;let s=parseFloat(e.style.fontSize);
            while(e.offsetWidth>max&&s>40){s-=6;e.style.fontSize=s+'px'}}
          const l=document.querySelector('.list');if(l){let s=110;while(l.scrollWidth>1400&&s>60){s-=5;l.style.fontSize=s+'px'}}
          const a=document.getElementById('art'),k=Math.min(1,1700/a.offsetHeight,1440/a.scrollWidth);a.style.transform=`scale(${k})`}""")
        pg.screenshot(path=str(out / f"{d['slug']}.png"), omit_background=True)
    b.close()
